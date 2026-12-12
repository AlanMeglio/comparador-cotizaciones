// One run of the workflow, shared by the CLI and the local web server.
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Command } from "@langchain/langgraph";
import { RATES, REQUIREMENT } from "../case.js";
import { createExtractor } from "../extraction/factory.js";
import { type ApprovalAnswer, buildGraph, type RunState } from "../graph/graph.js";
import { openDb, saveRun } from "../infra/db.js";
import { type Config, isLive } from "../infra/env.js";
import { Trace } from "../infra/trace.js";
import { renderReportHtml, renderReportMarkdown } from "../report/report.js";

export type AppPaths = { quotesDir: string; fixturesDir: string; outDir: string };

export function defaultPaths(root: string): AppPaths {
  return {
    quotesDir: join(root, "data", "quotes"),
    fixturesDir: join(root, "fixtures", "extractions"),
    outDir: join(root, "out"),
  };
}

/** "mock" or the provider id, for the trace and the run record. */
export const modeId = (c: Config): string => (isLive(c) ? c.provider.id : "mock");

export type RunSession = {
  id: string;
  config: Config;
  trace: Trace;
  state: RunState;
  resume(answer: ApprovalAnswer): Promise<RunState>;
};

export async function startRun(config: Config, paths: AppPaths): Promise<RunSession> {
  // Milliseconds plus a random suffix: two runs in the same second never overwrite each other.
  const id = `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 23)}-${randomBytes(2).toString("hex")}`;
  const trace = new Trace(modeId(config), isLive(config) ? config.prices : null);
  const graph = buildGraph({
    quotesDir: paths.quotesDir,
    extractor: createExtractor(config, paths.fixturesDir),
    requirement: REQUIREMENT,
    rates: RATES,
    trace,
  });
  const thread = { configurable: { thread_id: id } };
  await graph.invoke({}, thread);
  const session: RunSession = {
    id,
    config,
    trace,
    state: (await graph.getState(thread)).values as RunState,
    async resume(answer) {
      await graph.invoke(new Command({ resume: answer }), thread);
      session.state = (await graph.getState(thread)).values as RunState;
      return session.state;
    },
  };
  return session;
}

/** Header line: which model ran and what it cost. Never includes the key. */
export function modeLine(s: RunSession): string {
  if (!isLive(s.config)) return "Modo de prueba: sin llamadas a la API · costo USD 0";
  const cost = s.trace.totalCostUsd();
  const costText =
    cost === null ? "costo: sin precio publicado cargado para este modelo" : `costo USD ${cost.toFixed(4)}`;
  return `${s.config.provider.label} · ${s.config.model} · ${costText}`;
}

/** Writes the report, trace and SQLite record. The run screen is served or written by the caller. */
export async function saveOutputs(s: RunSession, outDir: string): Promise<void> {
  await mkdir(outDir, { recursive: true });
  const meta = { generatedAt: new Date().toLocaleString("es-VE"), requirement: REQUIREMENT };
  await writeFile(join(outDir, "informe.html"), renderReportHtml(s.state, meta));
  await writeFile(join(outDir, "informe.md"), renderReportMarkdown(s.state, meta));
  await s.trace.save(join(outDir, "trace.json"));
  const db = openDb(join(outDir, "runs.sqlite"));
  try {
    saveRun(db, {
      id: s.id,
      startedAt: s.id,
      mode: modeId(s.config),
      approval: s.state.approval?.status ?? "pending",
      decisions: s.state.decisions,
      inquiries: s.state.inquiries,
    });
  } finally {
    db.close();
  }
}
