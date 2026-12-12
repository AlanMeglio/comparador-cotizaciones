// Local web server: start screen with the API key, run screen with approval, and the report.
// Listens on 127.0.0.1 only. The key lives in memory for the current run and is never written or logged.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { z } from "zod";
import { REQUIREMENT } from "../case.js";
import { loadConfig, providerForKey } from "../infra/env.js";
import { renderReportHtml } from "../report/report.js";
import { renderRunScreen } from "../report/run-screen.js";
import { renderStartScreen, type StartDefaults } from "../report/start-screen.js";
import { type AppPaths, modeLine, type RunSession, saveOutputs, startRun } from "./run.js";

const MAX_BODY_BYTES = 10_000;

const RunForm = z.object({
  apiKey: z.string().max(500).default(""),
  model: z.string().max(200).default(""),
  baseUrl: z.union([z.literal(""), z.url()]).default(""),
});

const ApprovalForm = z.object({
  action: z.enum(["approve", "reject"]),
  actor: z.string().trim().min(1).max(60),
});

export function createApp(paths: AppPaths, env: NodeJS.ProcessEnv): Server {
  let session: RunSession | null = null;

  const defaults = (error?: string): StartDefaults => {
    const fromEnv = loadConfig(env);
    const envModel =
      fromEnv.ok && fromEnv.value.provider !== "mock" ? `${fromEnv.value.provider} · ${fromEnv.value.model}` : null;
    return { envModel, error };
  };

  const runScreen = (s: RunSession) =>
    renderRunScreen(s.state, { runId: s.id, modeLine: modeLine(s), trace: s.trace.steps, interactive: true });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const route = `${req.method} ${url.pathname}`;

    if (route === "GET /") return send(res, 200, renderStartScreen({ ...defaults(), hasRun: session !== null }));
    if (route === "GET /corrida") return session ? send(res, 200, runScreen(session)) : redirect(res, "/");
    if (route === "GET /informe.html") {
      if (!session) return redirect(res, "/");
      const html = renderReportHtml(session.state, {
        generatedAt: new Date().toLocaleString("es-VE"),
        requirement: REQUIREMENT,
      });
      return send(res, 200, html);
    }

    if (route === "POST /corrida") {
      const form = RunForm.safeParse(await readForm(req));
      if (!form.success) return send(res, 400, renderStartScreen(defaults("Revise los datos del formulario.")));
      const key = form.data.apiKey.trim();
      const model = form.data.model.trim();
      if (key && !model)
        return send(res, 400, renderStartScreen(defaults("Indique el modelo que corresponde a su clave.")));
      // A typed key wins and picks its provider; with no key, whatever .env says (mock when nothing is set).
      const overrides = key
        ? {
            LLM_PROVIDER: providerForKey(key),
            LLM_API_KEY: key,
            LLM_MODEL: model,
            LLM_BASE_URL: form.data.baseUrl || undefined,
          }
        : {};
      const config = loadConfig({ ...env, ...overrides });
      if (!config.ok) return send(res, 400, renderStartScreen(defaults(config.error)));
      session = await startRun(config.value, paths);
      await saveOutputs(session, paths.outDir);
      return redirect(res, "/corrida");
    }

    if (route === "POST /aprobacion") {
      if (session?.state.approval?.status !== "pending") return redirect(res, "/corrida");
      const form = ApprovalForm.safeParse(await readForm(req));
      if (!form.success) return send(res, 400, runScreen(session));
      await session.resume(form.data);
      await saveOutputs(session, paths.outDir);
      return redirect(res, "/corrida");
    }

    send(res, 404, "No encontrado");
  }

  return createServer((req, res) => {
    handle(req, res).catch((e: unknown) => {
      // Error text from a provider never contains the key; the stack trace stays on the server.
      console.error(e);
      if (!res.headersSent) send(res, 500, "Error interno. Revise la terminal del servidor.");
    });
  });
}

function send(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
    "cache-control": "no-store",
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
    if (size > MAX_BODY_BYTES) throw new Error("form too large");
    chunks.push(chunk as Buffer);
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString("utf8")));
}
