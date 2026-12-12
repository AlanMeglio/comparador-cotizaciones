import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RATES, REQUIREMENT } from "../src/case.js";
import type { Extractor } from "../src/extraction/extractor.js";
import { AnthropicExtractor } from "../src/extraction/providers/anthropic.js";
import { OpenAICompatibleExtractor } from "../src/extraction/providers/openai-compatible.js";
import { PROVIDERS } from "../src/extraction/providers/registry.js";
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
  const compatible = (id: keyof typeof PROVIDERS, key = "test-key") =>
    new OpenAICompatibleExtractor(PROVIDERS[id], key, "test-model", fake.baseUrl);

  beforeEach(async () => {
    fake = await startFakeLlm();
  });
  afterEach(() => fake.close());

  it("OpenAI: manda la clave, el schema y el documento, y llega al mismo resultado que el mock", async () => {
    const { state, trace } = await run(compatible("openai"));
    expect(fake.calls).toHaveLength(3); // A2 is a duplicate: never sent to the model
    const call = fake.calls[0];
    expect(call?.path).toBe("/chat/completions");
    expect(call?.headers.authorization).toBe("Bearer test-key");
    expect(call?.body).toMatchObject({
      model: "test-model",
      max_completion_tokens: 1200,
      response_format: { type: "json_schema" },
    });
    expect(call?.body).not.toHaveProperty("temperature");
    expect(state.analysis.ranking.map((r) => r.docId)).toEqual(["A", "C"]);
    expect(state.needsReview).toEqual([]);
    const extract = trace.steps.find((s) => s.node === "extract");
    expect(extract).toMatchObject({ inputTokens: 1200, outputTokens: 900, costUsd: (1200 * 1 + 900 * 4) / 1e6 });
  });

  it("cada proveedor compatible usa su parámetro de tokens y su modo de salida", async () => {
    await run(compatible("mistral"));
    expect(fake.calls[0]?.body).toMatchObject({ max_tokens: 1200, response_format: { type: "json_schema" } });
    fake.calls = [];
    await run(compatible("groq"));
    expect(fake.calls[0]?.body).toMatchObject({ response_format: { json_schema: { strict: true } } });
    fake.calls = [];
    const { state } = await run(compatible("deepseek"));
    expect(fake.calls[0]?.body).toMatchObject({ max_tokens: 1200, response_format: { type: "json_object" } });
    expect(JSON.stringify(fake.calls[0]?.body)).toContain("JSON Schema");
    expect(state.analysis.ranking.map((r) => r.docId)).toEqual(["A", "C"]);
  });

  it("si un proveedor rechaza json_schema (400), reintenta una vez en modo JSON", async () => {
    fake.failWith = [400];
    const { state } = await run(compatible("xai"));
    const modes = fake.calls.map((c) => (c.body.response_format as { type: string }).type);
    // Three documents in parallel: one is rejected and retried once in JSON mode.
    expect(modes.filter((m) => m === "json_schema")).toHaveLength(3);
    expect(modes.filter((m) => m === "json_object")).toHaveLength(1);
    expect(state.needsReview).toEqual([]);
  });

  it("Anthropic: usa x-api-key, sin temperature, y llega al mismo resultado", async () => {
    const { state } = await run(new AnthropicExtractor("test-key", "test-model", fake.baseUrl));
    const call = fake.calls[0];
    expect(call?.path).toBe("/messages");
    expect(call?.headers["x-api-key"]).toBe("test-key");
    expect(call?.body).toMatchObject({ tool_choice: { type: "auto" }, tools: [{ name: "record_extraction" }] });
    expect(call?.body).not.toHaveProperty("temperature");
    expect(state.analysis.items.find((i) => i.quote.docId === "B")?.power.kind).toBe("not_comparable");
  });

  it("un error transitorio (503) se reintenta y la corrida termina bien", async () => {
    fake.failWith = [503];
    const { state } = await run(compatible("openai"));
    expect(state.needsReview).toEqual([]);
    expect(fake.calls).toHaveLength(4);
  });

  it("una clave rechazada (401) no se reintenta, va a revisión y no guarda el texto del proveedor", async () => {
    fake.failWith = [401];
    const { state } = await run(compatible("openai", "bad-key"));
    expect(fake.calls).toHaveLength(3);
    expect(state.needsReview).toEqual([{ docId: "A", errors: [{ kind: "llm_http", status: 401 }] }]);
    expect(state.analysis.items.map((i) => i.quote.docId)).toEqual(["B", "C"]);
  });

  it("una respuesta con JSON inválido manda solo esa cotización a revisión, sin cortar el resto", async () => {
    fake.brokenJsonFor = ["C"];
    const { state } = await run(compatible("openai"));
    expect(state.needsReview).toEqual([
      { docId: "C", errors: [{ kind: "schema_invalid", issues: ["response is not JSON"] }] },
    ]);
    expect(state.quotes.map((q) => q.docId)).toEqual(["A", "B"]);
    expect(state.analysis.recommendation).toBe("A");
  });
});
