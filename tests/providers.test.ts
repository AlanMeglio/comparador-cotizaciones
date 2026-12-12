import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RATES, REQUIREMENT } from "../src/case.js";
import type { Extractor } from "../src/extraction/extractor.js";
import { AnthropicExtractor } from "../src/extraction/providers/anthropic.js";
import { OpenAIExtractor } from "../src/extraction/providers/openai.js";
import { buildGraph, type RunState } from "../src/graph/graph.js";
import { Trace } from "../src/infra/trace.js";
import { type FakeLlm, startFakeLlm } from "./fake-llm.js";

const quotesDir = join(import.meta.dirname, "..", "data", "quotes");

async function run(extractor: Extractor) {
  const trace = new Trace(extractor.mode, { inputPerMTok: 1, outputPerMTok: 4 });
  const graph = buildGraph({ quotesDir, extractor, requirement: REQUIREMENT, rates: RATES, trace });
  const thread = { configurable: { thread_id: crypto.randomUUID() } };
  await graph.invoke({}, thread);
  return { state: (await graph.getState(thread)).values as RunState, trace };
}

describe("proveedores reales contra una API falsa local", () => {
  let fake: FakeLlm;
  beforeEach(async () => {
    fake = await startFakeLlm();
  });
  afterEach(() => fake.close());

  it("OpenAI: manda la clave, el schema y el documento, y llega al mismo resultado que el mock", async () => {
    const { state, trace } = await run(new OpenAIExtractor("test-key", "test-model", fake.baseUrl));
    expect(fake.calls).toHaveLength(3); // A2 is a duplicate: never sent to the model
    const call = fake.calls[0];
    expect(call?.path).toBe("/chat/completions");
    expect(call?.headers.authorization).toBe("Bearer test-key");
    expect(call?.body).toMatchObject({ model: "test-model", response_format: { type: "json_schema" } });
    expect(state.analysis.ranking.map((r) => r.docId)).toEqual(["A", "C"]);
    expect(state.needsReview).toEqual([]);
    const extract = trace.steps.find((s) => s.node === "extract");
    expect(extract).toMatchObject({ inputTokens: 1200, outputTokens: 900, costUsd: (1200 * 1 + 900 * 4) / 1e6 });
  });

  it("Anthropic: usa x-api-key y una herramienta forzada, y llega al mismo resultado", async () => {
    const { state } = await run(new AnthropicExtractor("test-key", "test-model", fake.baseUrl));
    const call = fake.calls[0];
    expect(call?.path).toBe("/messages");
    expect(call?.headers["x-api-key"]).toBe("test-key");
    expect(call?.body).toMatchObject({ tool_choice: { type: "tool", name: "record_extraction" } });
    expect(state.analysis.items.find((i) => i.quote.docId === "B")?.power.kind).toBe("not_comparable");
  });

  it("un error transitorio (503) se reintenta y la corrida termina bien", async () => {
    fake.failWith = [503];
    const { state } = await run(new OpenAIExtractor("test-key", "test-model", fake.baseUrl));
    expect(state.needsReview).toEqual([]);
    expect(fake.calls).toHaveLength(4);
  });

  it("una clave rechazada (401) no se reintenta y la cotización va a revisión humana", async () => {
    fake.failWith = [401];
    const { state } = await run(new OpenAIExtractor("bad-key", "test-model", fake.baseUrl));
    expect(fake.calls).toHaveLength(3);
    expect(state.needsReview).toEqual([
      { docId: "A", errors: [{ kind: "llm_http", status: 401, message: '{"error":"fake failure"}' }] },
    ]);
    expect(state.analysis.items.map((i) => i.quote.docId)).toEqual(["B", "C"]);
  });
});
