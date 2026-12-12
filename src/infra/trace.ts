import { writeFile } from "node:fs/promises";
import type { Usage } from "../extraction/extractor.js";
import type { Prices } from "./env.js";

export type TraceStep = {
  node: string;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  /** null when no prices are configured: the cost is unknown, not zero. */
  costUsd: number | null;
};

/** Local trace: latency, tokens and cost per graph step. */
export class Trace {
  readonly steps: TraceStep[] = [];
  constructor(
    readonly mode: string,
    private readonly prices: Prices | null,
  ) {}

  async step<T>(node: string, fn: () => Promise<{ out: T; usage?: Usage[] }>): Promise<T> {
    const start = performance.now();
    const { out, usage = [] } = await fn();
    const inputTokens = usage.reduce((s, u) => s + u.inputTokens, 0);
    const outputTokens = usage.reduce((s, u) => s + u.outputTokens, 0);
    const costUsd =
      this.mode === "mock"
        ? 0
        : this.prices && (inputTokens * this.prices.inputPerMTok + outputTokens * this.prices.outputPerMTok) / 1e6;
    this.steps.push({ node, ms: Math.round(performance.now() - start), inputTokens, outputTokens, costUsd });
    return out;
  }

  totalCostUsd(): number | null {
    return this.steps.some((s) => s.costUsd === null) ? null : this.steps.reduce((s, x) => s + (x.costUsd ?? 0), 0);
  }

  async save(path: string): Promise<void> {
    await writeFile(
      path,
      `${JSON.stringify({ mode: this.mode, steps: this.steps, totalCostUsd: this.totalCostUsd() }, null, 2)}\n`,
    );
  }
}
