import { join } from "node:path";
import { Command } from "@langchain/langgraph";
import { describe, expect, it } from "vitest";
import { RATES, REQUIREMENT } from "../src/case.js";
import { MockExtractor } from "../src/extraction/mock.js";
import { buildGraph, type RunState } from "../src/graph/graph.js";
import { Trace } from "../src/infra/trace.js";
import { headline } from "../src/report/report.js";

const root = join(import.meta.dirname, "..");

function setup() {
  const graph = buildGraph({
    quotesDir: join(root, "data", "quotes"),
    extractor: new MockExtractor(join(root, "fixtures", "extractions")),
    requirement: REQUIREMENT,
    rates: RATES,
    trace: new Trace("mock", null),
  });
  const thread = { configurable: { thread_id: crypto.randomUUID() } };
  const state = async () => (await graph.getState(thread)).values as RunState;
  return { graph, thread, state };
}

describe("flujo completo con las 4 cotizaciones del caso", () => {
  it("se detiene en la aprobación humana con los borradores sin enviar", async () => {
    const { graph, thread, state } = setup();
    await graph.invoke({}, thread);
    const s = await state();
    expect(s.approval).toEqual({ status: "pending" });
    expect(s.inquiries.every((q) => q.status === "draft")).toBe(true);
    expect((await graph.getState(thread)).next).toEqual(["humanApproval"]);
  });

  it("compara A y C, deja B como no comparable y no cuenta A2", async () => {
    const { graph, thread, state } = setup();
    await graph.invoke({}, thread);
    const s = await state();
    expect(s.duplicates.map((d) => d.duplicate)).toEqual(["A2"]);
    expect(s.analysis.ranking.map((r) => [r.docId, r.usdCents])).toEqual([
      ["A", 18_500_000],
      ["C", 18_700_000],
    ]);
    expect(s.analysis.items.find((i) => i.quote.docId === "B")?.power.kind).toBe("not_comparable");
    expect(headline(s)).toBe("A cumple y es la más barata entre las comparables. B todavía no se puede comparar.");
  });

  it("aprobar deja los borradores como aprobados y no enviados, registrado como decisión humana", async () => {
    const { graph, thread, state } = setup();
    await graph.invoke({}, thread);
    await graph.invoke(new Command({ resume: { action: "approve", actor: "revisor" } }), thread);
    const s = await state();
    expect(s.approval).toEqual({ status: "approved", actor: "revisor" });
    expect(s.inquiries.every((q) => q.status === "approved_not_sent")).toBe(true);
    expect(s.decisions.at(-1)).toMatchObject({ origin: "human", stage: "Aprobación" });
  });
});
