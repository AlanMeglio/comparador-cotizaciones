// Local web server: start screen (optional API key), run screen with approval, and the report.
// Listens on 127.0.0.1 only. The key lives in memory for the current run and is never written or logged.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { z } from "zod";
import { REQUIREMENT } from "../case.js";
import { resolveKey } from "../extraction/providers/check.js";
import { PROVIDERS, type ProviderId } from "../extraction/providers/registry.js";
import { isLive, liveConfig, loadConfig } from "../infra/env.js";
import { renderErrorPage } from "../report/error-page.js";
import { keyCheckNotice, type Notice } from "../report/messages.js";
import { renderProgressPage } from "../report/progress-page.js";
import { renderReportHtml } from "../report/report.js";
import { renderRunScreen } from "../report/run-screen.js";
import { renderStartScreen } from "../report/start-screen.js";
import { modelLabel } from "./cost.js";
import { type AppPaths, type RunSession, saveOutputs, sessionCost, startRun } from "./run.js";

const MAX_BODY_BYTES = 10_000;

const RunForm = z.object({
  apiKey: z.string().max(500).default(""),
  /** Empty: recognize the provider from the key. */
  provider: z.union([z.literal(""), z.enum(Object.keys(PROVIDERS) as [ProviderId, ...ProviderId[]])]).default(""),
});

class BodyTooLarge extends Error {}

const ApprovalForm = z.object({
  action: z.enum(["approve", "reject"]),
  actor: z.string().trim().min(1).max(60),
  approval_token: z.string().max(64),
});

export type AppOptions = {
  /** Tests only: send every provider call to this URL (a local fake API). */
  baseUrlOverride?: string;
};

export function createApp(paths: AppPaths, env: NodeJS.ProcessEnv, options: AppOptions = {}): Server {
  let session: RunSession | null = null;
  // One run or approval at a time: a second request waits for nothing and gets a clear 409.
  let busy = false;
  // Per-run secret rendered in the approval form: a request that did not load the page cannot approve.
  let approvalToken = "";
  // A run in progress (shown as a self-refreshing page) and whether the last one crashed.
  let running: { label: string; startedAt: number } | null = null;
  let runFailed = false;

  const envConfig = loadConfig(env);
  const envModel =
    envConfig.ok && isLive(envConfig.value) ? `${envConfig.value.provider.label} · ${envConfig.value.model}` : null;

  const start = (notices: { keyNotice?: Notice; pageNotice?: Notice } = {}) =>
    renderStartScreen({ envModel, ...notices, hasRun: session !== null });

  const runScreen = (s: RunSession, approvalNotice?: string) =>
    renderRunScreen(s.state, {
      runId: s.id,
      cost: sessionCost(s),
      trace: s.trace.steps,
      interactive: true,
      approvalToken,
      approvalNotice,
    });

  const busyPage = () =>
    renderErrorPage("Hay una corrida en curso", "Espere a que termine y vuelva a intentarlo. Nada se perdió.");

  async function exclusive(res: ServerResponse, work: () => Promise<void>): Promise<void> {
    if (busy) return send(res, 409, busyPage());
    busy = true;
    try {
      await work();
    } finally {
      busy = false;
    }
  }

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
    if (route === "GET /corrida") {
      if (running) {
        const seconds = Math.round((Date.now() - running.startedAt) / 1000);
        return send(res, 200, renderProgressPage(running.label, seconds));
      }
      if (runFailed) {
        return send(
          res,
          500,
          renderErrorPage(
            "La corrida se interrumpió",
            "El detalle quedó en la terminal donde corre el sistema. Vuelva al inicio y pruebe de nuevo.",
          ),
        );
      }
      return session ? send(res, 200, runScreen(session)) : redirect(res, "/");
    }
    if (route === "GET /informe.html") {
      if (!session) return redirect(res, "/");
      const meta = {
        generatedAt: new Date().toLocaleString("es-VE"),
        requirement: REQUIREMENT,
        cost: sessionCost(session),
      };
      return send(res, 200, renderReportHtml(session.state, meta));
    }

    if (route === "POST /corrida") {
      if (busy) return send(res, 409, busyPage());
      busy = true;
      let launched = false;
      try {
        launched = await startFromForm(req, res);
      } finally {
        // Errors before launch (bad key, bad form) free the server at once; a launched run frees it when done.
        if (!launched) busy = false;
      }
      return;
    }
    if (route === "POST /aprobacion") return exclusive(res, () => approveFromForm(req, res));

    send(res, 404, renderErrorPage("Esta página no existe", "Vuelva al inicio para correr el flujo."));
  }

  /** Checks the form and the key, then starts the run in the background. True when a run was launched. */
  async function startFromForm(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const form = RunForm.safeParse(await readForm(req));
    if (!form.success) {
      send(
        res,
        400,
        start({
          keyNotice: form.error.issues.some((i) => i.path[0] === "apiKey")
            ? { title: "La clave de API es demasiado larga", detail: "Revise que haya pegado solo la clave." }
            : { title: "No se pudo leer el formulario", detail: "Recargue la página y vuelva a intentarlo." },
        }),
      );
      return false;
    }
    const key = form.data.apiKey.trim();
    let config = envConfig.ok ? envConfig.value : ({ provider: "mock" } as const);
    if (key) {
      // The key alone decides the provider; it is checked before running so a bad key fails here, clearly.
      const chosen = form.data.provider ? PROVIDERS[form.data.provider] : null;
      const resolved = await resolveKey(key, chosen, options.baseUrlOverride);
      if (!resolved.ok) {
        send(res, 400, start({ keyNotice: keyCheckNotice(resolved.error) }));
        return false;
      }
      config = liveConfig(resolved.value.provider, key, resolved.value.model, options.baseUrlOverride);
    } else if (!envConfig.ok) {
      send(
        res,
        400,
        start({ pageNotice: { title: "La configuración de .env tiene un error", detail: envConfig.error } }),
      );
      return false;
    }
    session = null;
    runFailed = false;
    running = {
      label: modelLabel(config),
      startedAt: Date.now(),
    };
    void startRun(config, paths)
      .then(async (s) => {
        await saveOutputs(s, paths.outDir);
        approvalToken = randomBytes(16).toString("hex");
        session = s;
      })
      .catch((err: unknown) => {
        runFailed = true;
        console.error(err instanceof Error ? err.stack : "unknown error");
      })
      .finally(() => {
        running = null;
        busy = false;
      });
    redirect(res, "/corrida");
    return true;
  }

  async function approveFromForm(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Nothing to approve: no run, already decided, or a run where no quote could be read.
    if (session?.state.approval?.status !== "pending" || session.state.quotes.length === 0) {
      return redirect(res, "/corrida");
    }
    const form = ApprovalForm.safeParse(await readForm(req));
    if (!form.success) {
      return send(
        res,
        400,
        runScreen(session, "Escriba su nombre (hasta 60 caracteres) y vuelva a elegir Aprobar o Rechazar."),
      );
    }
    if (!sameSecret(form.data.approval_token, approvalToken)) {
      return send(
        res,
        403,
        renderErrorPage(
          "Aprobación rechazada",
          "El formulario venció o no salió de esta pantalla. Vuelva a la corrida y apruebe desde ahí.",
        ),
      );
    }
    await session.resume({ action: form.data.action, actor: form.data.actor });
    await saveOutputs(session, paths.outDir);
    return redirect(res, "/corrida");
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
