// Entry point. Runs the graph, stops at human approval and writes the outputs to out/.
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { Command } from "@langchain/langgraph";
import { RATES, REQUIREMENT } from "./case.js";
import { createExtractor } from "./extraction/factory.js";
import { type ApprovalAnswer, buildGraph, type RunState } from "./graph/graph.js";
import { openDb, saveRun } from "./infra/db.js";
import { loadConfig } from "./infra/env.js";
import { Trace } from "./infra/trace.js";
import { ORIGIN_LABEL } from "./report/html.js";
import { renderReportHtml, renderReportMarkdown } from "./report/report.js";
import { renderRunScreen } from "./report/run-screen.js";

const ROOT = process.cwd();
const OUT = join(ROOT, "out");

async function main(): Promise<number> {
  if (existsSync(join(ROOT, ".env"))) process.loadEnvFile(join(ROOT, ".env"));
  const config = loadConfig(process.env);
  if (!config.ok) {
    console.error(`Error de configuración: ${config.error}`);
    return 1;
  }
  const cfg = config.value;
  const args = process.argv.slice(2);
  const actor = args.find((a) => a.startsWith("--actor="))?.slice("--actor=".length) ?? "operador";

  await mkdir(OUT, { recursive: true });
  const runId = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const trace = new Trace(cfg.provider, cfg.provider === "mock" ? null : cfg.prices);
  const graph = buildGraph({
    quotesDir: join(ROOT, "data", "quotes"),
    extractor: createExtractor(cfg, join(ROOT, "fixtures", "extractions")),
    requirement: REQUIREMENT,
    rates: RATES,
    trace,
  });
  const thread = { configurable: { thread_id: runId } };
  const db = openDb(join(OUT, "runs.sqlite"));

  const write = async (s: RunState) => {
    const cost = trace.totalCostUsd();
    const modeLine =
      cfg.provider === "mock"
        ? "Modo mock: sin llamadas a la API · costo USD 0"
        : `${cfg.provider} · ${cfg.model} · costo ${cost === null ? "desconocido (configure LLM_PRICE_* en .env)" : `USD ${cost.toFixed(4)}`}`;
    const generatedAt = new Date().toLocaleString("es-VE");
    await writeFile(join(OUT, "index.html"), renderRunScreen(s, { runId, modeLine, trace: trace.steps }));
    await writeFile(join(OUT, "informe.html"), renderReportHtml(s, { generatedAt, requirement: REQUIREMENT }));
    await writeFile(join(OUT, "informe.md"), renderReportMarkdown(s, { generatedAt, requirement: REQUIREMENT }));
    await trace.save(join(OUT, "trace.json"));
    saveRun(db, {
      id: runId,
      startedAt: runId,
      mode: cfg.provider,
      approval: s.approval?.status ?? "pending",
      decisions: s.decisions,
      inquiries: s.inquiries,
    });
  };

  console.log(`Corrida ${runId} · modo ${cfg.provider}`);
  await graph.invoke({}, thread);
  const paused = (await graph.getState(thread)).values as RunState;
  await write(paused);
  for (const d of paused.decisions) console.log(`  [${ORIGIN_LABEL[d.origin]}] ${d.subject}: ${d.decision}`);
  console.log(`\nDetenido en aprobación humana. Pantalla: ${join(OUT, "index.html")}`);

  const answer = await askApproval(args, actor, paused);
  if (!answer) {
    console.log("Queda pendiente. Los borradores no se enviaron.");
    return 0;
  }
  await graph.invoke(new Command({ resume: answer }), thread);
  const final = (await graph.getState(thread)).values as RunState;
  await write(final);
  console.log(
    `${answer.action === "approve" ? "Aprobado" : "Rechazado"} por ${answer.actor}. Nada se envió. Informe: ${join(OUT, "informe.html")}`,
  );
  return 0;
}

async function askApproval(args: string[], actor: string, s: RunState): Promise<ApprovalAnswer | null> {
  if (args.includes("--approve")) return { action: "approve", actor };
  if (args.includes("--reject")) return { action: "reject", actor };
  if (!process.stdin.isTTY) return null;
  for (const q of s.inquiries) console.log(`\n--- ${q.supplier} · ${q.subject}\n${q.body}`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const reply = (await rl.question("\n¿Aprueba los borradores? [a] aprobar · [r] rechazar · [Enter] dejar pendiente: "))
    .trim()
    .toLowerCase();
  rl.close();
  if (reply === "a") return { action: "approve", actor };
  if (reply === "r") return { action: "reject", actor };
  return null;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
