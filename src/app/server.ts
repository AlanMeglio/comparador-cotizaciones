// Local web server: start screen (optional API key), run screen with approval, and the report.
// Listens on 127.0.0.1 only. Each run has its own address (/corrida/<id>, /informe/<id>) and approval token.
// The key lives in memory for its run and is never written or logged.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import { z } from "zod";
import { REQUIREMENT } from "../case.js";
import { resolveKey } from "../extraction/providers/check.js";
import { PROVIDERS, type ProviderId } from "../extraction/providers/registry.js";
import type { ExtractProgress } from "../graph/graph.js";
import { openDb, readReport } from "../infra/db.js";
import { isLive, liveConfig, loadConfig } from "../infra/env.js";
import { renderErrorPage } from "../report/error-page.js";
import { keyCheckNotice, type Notice } from "../report/messages.js";
import { type DocProgress, renderProgressPage } from "../report/progress-page.js";
import { renderReportHtml } from "../report/report.js";
import { renderRunScreen, runDate } from "../report/run-screen.js";
import { type RecentRun, renderStartScreen } from "../report/start-screen.js";
import { modelLabel } from "./cost.js";
import { type AppPaths, newRunId, RUN_ID, type RunSession, saveOutputs, sessionCost, startRun } from "./run.js";

const MAX_BODY_BYTES = 10_000;

const RunForm = z.object({
  apiKey: z.string().max(500).default(""),
  /** Empty: recognize the provider from the key. */
  provider: z.union([z.literal(""), z.enum(Object.keys(PROVIDERS) as [ProviderId, ...ProviderId[]])]).default(""),
});

class BodyTooLarge extends Error {}

const ApprovalForm = z.object({
  action: z.enum(["approve", "reject"]),
  actor: z.string().max(200).default(""),
  approval_token: z.string().max(64),
});

/** Letters (any language), digits, spaces, dots, apostrophes and hyphens: enough for a name, nothing to inject. */
const ActorName = z
  .string()
  .trim()
  .min(1, "Escriba su nombre para registrar la decisión.")
  .max(60, "El nombre puede tener hasta 60 caracteres.")
  .regex(
    /^[\p{L}\p{M}\d .'’-]+$/u,
    "El nombre tiene caracteres no permitidos. Use letras, números, espacios, puntos, apóstrofos o guiones.",
  );

/** Runs that may call a model at the same time: caps the spend if the button is pressed many times. */
const MAX_ACTIVE_RUNS = 3;
/** Runs kept in memory. Older ones are still readable: their report is in SQLite. */
const MAX_KEPT_RUNS = 30;

type RunEntry = {
  id: string;
  label: string;
  mock: boolean;
  startedAt: number;
  status: "running" | "ready" | "failed";
  session: RunSession | null;
  /** Secret rendered in this run's approval form: approving needs the page of this very run. */
  token: string;
  /** An approval of this run is being recorded. */
  deciding: boolean;
  /** Live extraction progress, for the progress screen. */
  docs: DocProgress[] | null;
  duplicates: { duplicate: string; of: string }[];
};

export type AppOptions = {
  /** Tests only: send every provider call to this URL (a local fake API). */
  baseUrlOverride?: string;
};

export function createApp(paths: AppPaths, env: NodeJS.ProcessEnv, options: AppOptions = {}): Server {
  // Every run has its own id, address, approval token and files: two people (or tabs) never overwrite each other.
  const runs = new Map<string, RunEntry>();

  const envConfig = loadConfig(env);
  const envModel =
    envConfig.ok && isLive(envConfig.value) ? `${envConfig.value.provider.label} · ${envConfig.value.model}` : null;

  const start = (notices: { keyNotice?: Notice; pageNotice?: Notice } = {}) =>
    renderStartScreen({ envModel, ...notices, recent: recentRuns() });

  function recentRuns(): RecentRun[] {
    return [...runs.values()]
      .reverse()
      .slice(0, 8)
      .map((r) => ({ id: r.id, when: runDate(r.id), model: r.label, status: statusText(r) }));
  }

  const runScreen = (r: RunEntry, s: RunSession, approvalNotice?: string) =>
    renderRunScreen(s.state, {
      runId: r.id,
      cost: sessionCost(s),
      trace: s.trace.steps,
      interactive: true,
      approvalToken: r.token,
      approvalNotice,
    });

  const notFound = () =>
    renderErrorPage(
      "Esta página no existe",
      "Puede que la corrida sea de antes de reiniciar el servidor sin informe guardado. Vuelva al inicio para correr el flujo.",
    );

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // DNS rebinding: only answer requests addressed to this machine by name or loopback IP.
    if (!isLocalHost(req.headers.host))
      return send(res, 421, renderErrorPage("Pedido rechazado", "Este servidor solo atiende en localhost."));
    // CSRF: a form on another site must not be able to start a run or approve drafts.
    if (req.method === "POST" && !isSameOrigin(req)) {
      return send(res, 403, renderErrorPage("Pedido rechazado", "El formulario no salió de esta aplicación."));
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const route = `${req.method} ${url.pathname}`;

    if (route === "GET /") return send(res, 200, start());
    // The start forms post to "/" so that a refused key leaves the address at the start screen.
    if (route === "POST /") return startFromForm(req, res);

    const [, kind, id] = /^\/(corrida|informe)\/([^/]+)$/.exec(url.pathname) ?? [];
    if (!kind || !id || !RUN_ID.test(id)) return send(res, 404, notFound());
    const entry = runs.get(id);

    if (route === `GET /corrida/${id}`) {
      if (!entry) return storedReport(id) ? redirect(res, `/informe/${id}`) : send(res, 404, notFound());
      return showRun(res, entry);
    }
    if (route === `POST /corrida/${id}`) {
      if (!entry) return send(res, 404, notFound());
      return approveFromForm(req, res, entry);
    }
    if (route === `GET /informe/${id}`) {
      if (entry?.session) return send(res, 200, renderReportHtml(entry.session.state, reportMeta(entry.session)));
      const stored = storedReport(id);
      return stored ? send(res, 200, stored) : send(res, 404, notFound());
    }
    send(res, 404, notFound());
  }

  function showRun(res: ServerResponse, r: RunEntry) {
    if (r.status === "running") {
      return send(
        res,
        200,
        renderProgressPage({
          runId: r.id,
          modelLabel: r.label,
          elapsedSeconds: Math.round((Date.now() - r.startedAt) / 1000),
          mock: r.mock,
          docs: r.docs,
          duplicates: r.duplicates,
        }),
      );
    }
    if (r.status === "failed" || !r.session) {
      return send(
        res,
        500,
        renderErrorPage(
          "La corrida se interrumpió",
          "El detalle quedó en la terminal donde corre el sistema. Vuelva al inicio y pruebe de nuevo.",
        ),
      );
    }
    send(res, 200, runScreen(r, r.session));
  }

  /** Checks the form and the key, then starts the run in the background and sends the browser to its address. */
  async function startFromForm(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const form = RunForm.safeParse(await readForm(req));
    if (!form.success) {
      return send(
        res,
        400,
        start({
          keyNotice: form.error.issues.some((i) => i.path[0] === "apiKey")
            ? { title: "La clave de API es demasiado larga", detail: "Revise que haya pegado solo la clave." }
            : { title: "No se pudo leer el formulario", detail: "Recargue la página y vuelva a intentarlo." },
        }),
      );
    }
    if ([...runs.values()].filter((r) => r.status === "running").length >= MAX_ACTIVE_RUNS) {
      return send(
        res,
        409,
        renderErrorPage(
          `Hay ${MAX_ACTIVE_RUNS} corridas en curso`,
          "Espere a que alguna termine y vuelva a intentarlo. Es un límite para cuidar el costo.",
        ),
      );
    }
    const key = form.data.apiKey.trim();
    let config = envConfig.ok ? envConfig.value : ({ provider: "mock" } as const);
    if (key) {
      // The key alone decides the provider; it is checked before running so a bad key fails here, clearly.
      const chosen = form.data.provider ? PROVIDERS[form.data.provider] : null;
      const resolved = await resolveKey(key, chosen, options.baseUrlOverride);
      if (!resolved.ok) return send(res, 400, start({ keyNotice: keyCheckNotice(resolved.error) }));
      config = liveConfig(resolved.value.provider, key, resolved.value.model, options.baseUrlOverride);
    } else if (!envConfig.ok) {
      return send(
        res,
        400,
        start({ pageNotice: { title: "La configuración de .env tiene un error", detail: envConfig.error } }),
      );
    }

    const entry: RunEntry = {
      id: newRunId(),
      label: modelLabel(config),
      mock: !isLive(config),
      startedAt: Date.now(),
      status: "running",
      session: null,
      token: randomBytes(16).toString("hex"),
      deciding: false,
      docs: null,
      duplicates: [],
    };
    remember(entry);
    const progress: ExtractProgress = {
      extracting(docIds, duplicates) {
        entry.docs = docIds.map((docId) => ({ docId, state: "reading" }));
        entry.duplicates = duplicates.map((d) => ({ duplicate: d.duplicate, of: d.of }));
      },
      answered(docId, ok) {
        const doc = entry.docs?.find((d) => d.docId === docId);
        if (doc) Object.assign(doc, { state: ok ? "answered" : "failed", ms: Date.now() - entry.startedAt });
      },
    };
    void startRun(config, paths, { id: entry.id, progress })
      .then(async (s) => {
        await saveOutputs(s, paths.outDir);
        entry.session = s;
        entry.status = "ready";
      })
      .catch((err: unknown) => {
        entry.status = "failed";
        console.error(err instanceof Error ? err.stack : "unknown error");
      });
    redirect(res, `/corrida/${entry.id}`);
  }

  async function approveFromForm(req: IncomingMessage, res: ServerResponse, r: RunEntry): Promise<void> {
    const s = r.session;
    // Nothing to approve: still running, already decided, or a run where no quote could be read.
    if (!s) return redirect(res, `/corrida/${r.id}`);
    if (s.state.approval?.status !== "pending" || s.state.quotes.length === 0) {
      return redirect(res, `/corrida/${r.id}`);
    }
    const form = ApprovalForm.safeParse(await readForm(req));
    if (!form.success || !sameSecret(form.data.approval_token, r.token)) {
      return send(
        res,
        403,
        renderErrorPage(
          "Aprobación rechazada",
          "El formulario no salió de la pantalla de esta corrida. Vuelva a la corrida y apruebe desde ahí.",
        ),
      );
    }
    const actor = ActorName.safeParse(form.data.actor);
    if (!actor.success) return send(res, 400, runScreen(r, s, actor.error.issues[0]?.message));
    if (r.deciding) return redirect(res, `/corrida/${r.id}`);
    r.deciding = true;
    try {
      await s.resume({ action: form.data.action, actor: actor.data });
      await saveOutputs(s, paths.outDir);
    } finally {
      r.deciding = false;
    }
    redirect(res, `/corrida/${r.id}`);
  }

  function remember(entry: RunEntry): void {
    runs.set(entry.id, entry);
    for (const old of runs.values()) {
      if (runs.size <= MAX_KEPT_RUNS) break;
      if (old.status !== "running") runs.delete(old.id);
    }
  }

  function storedReport(id: string): string | null {
    const file = join(paths.outDir, "runs.sqlite");
    if (!existsSync(file)) return null;
    const db = openDb(file);
    try {
      return readReport(db, id);
    } finally {
      db.close();
    }
  }

  return createServer((req, res) => {
    handle(req, res).catch((e: unknown) => {
      if (e instanceof BodyTooLarge) {
        send(
          res,
          413,
          renderErrorPage("El formulario es demasiado grande", "Vuelva al inicio y pegue solo la clave de API."),
        );
        return;
      }
      // Only the stack trace, in the server terminal. Request data (and so a key) is never logged.
      console.error(e instanceof Error ? e.stack : "unknown error");
      if (!res.headersSent) {
        send(
          res,
          500,
          renderErrorPage(
            "Algo falló en el servidor",
            "El detalle quedó en la terminal donde corre el sistema. Vuelva al inicio y pruebe de nuevo.",
          ),
        );
      }
    });
  });
}

const reportMeta = (s: RunSession) => ({
  generatedAt: new Date().toLocaleString("es-VE"),
  requirement: REQUIREMENT,
  cost: sessionCost(s),
});

function statusText(r: RunEntry): string {
  if (r.status === "running") return "En curso";
  if (r.status === "failed" || !r.session) return "Se interrumpió";
  const s = r.session.state;
  if (s.quotes.length === 0) return "Sin cotizaciones leídas";
  if (s.approval?.status === "approved") return "Aprobada";
  if (s.approval?.status === "rejected") return "Rechazada";
  return "Esperando aprobación";
}

function send(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy":
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    "x-frame-options": "DENY",
  });
  res.end(html);
}

function redirect(res: ServerResponse, to: string): void {
  res.writeHead(303, { location: to });
  res.end();
}

async function readForm(req: IncomingMessage): Promise<Record<string, string>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new BodyTooLarge();
    chunks.push(chunk as Buffer);
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString("utf8")));
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isLocalHost(host: string | undefined): boolean {
  if (!host) return false;
  return LOCAL_HOSTNAMES.has(host.replace(/:\d+$/, "").toLowerCase());
}

/** Browsers send Origin on form posts; it must be this same server. A missing Origin (curl, tests) is allowed. */
function isSameOrigin(req: IncomingMessage): boolean {
  // Browsers send Sec-Fetch-Site: trust it first. Some send Origin: null on their own forms
  // (privacy settings, referrer policy), so Origin alone cannot decide for them.
  const site = req.headers["sec-fetch-site"];
  if (site) return site === "same-origin" || site === "none";
  const origin = req.headers.origin;
  // No browser headers at all: a local tool (curl, tests). The Host check and the approval token still apply.
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false; // "null" without Sec-Fetch-Site: cannot be told apart from a sandboxed foreign page
  }
}

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return expected.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}
