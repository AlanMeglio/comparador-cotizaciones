// One run of the workflow, shared by the CLI and the local web server.
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Command } from "@langchain/langgraph";
import { RATES, REQUIREMENT } from "../case.js";
import { createExtractor } from "../extraction/factory.js";
import { type ApprovalAnswer, buildGraph, type ExtractProgress, type RunState } from "../graph/graph.js";
import { openDb, saveRun } from "../infra/db.js";
import { type Config, isLive } from "../infra/env.js";
import { Trace } from "../infra/trace.js";
import { renderReportHtml, renderReportMarkdown } from "../report/report.js";
import { type CostSummary, costSummary } from "./cost.js";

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

/**
 * Readable and unguessable: UTC time to the millisecond plus 48 random bits.
 * It names the run in the URL, in out/<id>/ and in SQLite, so two runs never overwrite each other.
 */
export function newRunId(): string {
  return `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 23)}-${randomBytes(6).toString("hex")}`;
}

export const RUN_ID = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}-[0-9a-f]{12}$/;

export async function startRun(
  config: Config,
  paths: AppPaths,
  options: { id?: string; progress?: ExtractProgress } = {},
): Promise<RunSession> {
  const id = options.id ?? newRunId();
  const trace = new Trace(modeId(config), isLive(config) ? config.prices : null);
  const graph = buildGraph({
    quotesDir: paths.quotesDir,
    extractor: createExtractor(config, paths.fixturesDir),
    requirement: REQUIREMENT,
    rates: RATES,
    trace,
    progress: options.progress,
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

/** Model, tokens and cost of a run. Never includes the key. */
export const sessionCost = (s: RunSession): CostSummary => costSummary(s.config, s.state.usage ?? []);

/** Folder of one run: out/<run id>/. */
export const runDir = (outDir: string, runId: string): string => join(outDir, runId);

/**
 * Writes the report, Markdown and trace to out/<run id>/ and the run record (report included) to out/runs.sqlite.
 * Returns the run folder. The run screen is served or written by the caller.
 */
export async function saveOutputs(s: RunSession, outDir: string): Promise<string> {
  const dir = runDir(outDir, s.id);
  await mkdir(dir, { recursive: true });
  const meta = { generatedAt: new Date().toLocaleString("es-VE"), requirement: REQUIREMENT, cost: sessionCost(s) };
  const reportHtml = renderReportHtml(s.state, meta);
  await writeFile(join(dir, "informe.html"), reportHtml);
  await writeFile(join(dir, "informe.md"), renderReportMarkdown(s.state, meta));
  await s.trace.save(join(dir, "trace.json"));
  const db = openDb(join(outDir, "runs.sqlite"));
  try {
    saveRun(db, {
      id: s.id,
      startedAt: s.id,
      mode: modeId(s.config),
      approval: s.state.approval?.status ?? "pending",
      decisions: s.state.decisions,
      inquiries: s.state.inquiries,
      reportHtml,
    });
  } finally {
    db.close();
  }
  return dir;
}
