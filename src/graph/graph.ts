// The workflow as a LangGraph state graph. It stops at humanApproval (interrupt) until a person answers.
import { Annotation, END, interrupt, MemorySaver, START, StateGraph } from "@langchain/langgraph";
import { z } from "zod";
import { type Analysis, analyze } from "../domain/analyze.js";
import { type Duplicate, findExactDuplicates } from "../domain/rules/duplicates.js";
import { FIELD_LABELS } from "../domain/rules/missing.js";
import type { PowerRequirement } from "../domain/rules/power.js";
import type { Decision, Doc, ExtractionError, FxRate, Quote } from "../domain/types.js";
import type { Extractor, Usage } from "../extraction/extractor.js";
import { verifyAndParse } from "../extraction/verify.js";
import { ingestQuotes } from "../infra/ingest.js";
import type { Trace } from "../infra/trace.js";
import { buildInquiries, type Inquiry } from "../report/inquiry.js";

export type DocUsage = { docId: string; inputTokens: number; outputTokens: number };

export type Review = { docId: string; errors: ExtractionError[] };

export const ApprovalAnswer = z.object({
  action: z.enum(["approve", "reject"]),
  actor: z.string().min(1),
});
export type ApprovalAnswer = z.infer<typeof ApprovalAnswer>;
export type Approval = { status: "pending" } | { status: "approved" | "rejected"; actor: string };

const append = <T>() => ({ reducer: (a: T[], b: T[]) => a.concat(b), default: (): T[] => [] });

export const State = Annotation.Root({
  docs: Annotation<Doc[]>(),
  duplicates: Annotation<Duplicate[]>(),
  quotes: Annotation<Quote[]>(),
  needsReview: Annotation<Review[]>(),
  analysis: Annotation<Analysis>(),
  inquiries: Annotation<Inquiry[]>(),
  approval: Annotation<Approval>(),
  decisions: Annotation<Decision[]>(append<Decision>()),
  /** Tokens per quote sent to the model (empty in mock mode). */
  usage: Annotation<DocUsage[]>(),
});
export type RunState = typeof State.State;

export type Deps = {
  quotesDir: string;
  extractor: Extractor;
  requirement: PowerRequirement;
  rates: FxRate[];
  trace: Trace;
  /** Optional live progress for a screen; it never changes the result. */
  progress?: ExtractProgress;
};

/** What the progress screen shows while quotes are with the model. */
export type ExtractProgress = {
  extracting(docIds: string[], duplicates: Duplicate[]): void;
  answered(docId: string, ok: boolean): void;
};

export function buildGraph(deps: Deps) {
  const { trace } = deps;

  return new StateGraph(State)
    .addNode("ingest", () => trace.step("ingest", async () => ({ out: { docs: await ingestQuotes(deps.quotesDir) } })))
    .addNode("dedupe", (s: RunState) =>
      trace.step("dedupe", async () => {
        const duplicates = findExactDuplicates(s.docs);
        const decisions: Decision[] = duplicates.map((d) => ({
          stage: "Duplicados",
          subject: d.duplicate,
          decision: `Es copia exacta de ${d.of}: no se cuenta como otra oferta ni se extrae.`,
          reason: "El texto normalizado tiene el mismo hash.",
          origin: "rule",
          ruleId: "R-DUP",
          evidence: [
            { docId: d.duplicate, file: `${d.duplicate}.txt`, line: 1, quote: `sha256 ${d.sha256.slice(0, 16)}…` },
          ],
        }));
        return { out: { duplicates, decisions } };
      }),
    )
    .addNode("extract", (s: RunState) =>
      trace.step("extract", async () => {
        // Duplicates are skipped before calling the model: no cost for a copy.
        const dupIds = new Set(s.duplicates.map((d) => d.duplicate));
        const quotes: Quote[] = [];
        const needsReview: Review[] = [];
        const usage: Usage[] = [];
        const docUsage: DocUsage[] = [];
        const docs = s.docs.filter((d) => !dupIds.has(d.id));
        // All quotes go to the model at once; results are then handled in document order, so the output is stable.
        deps.progress?.extracting(
          docs.map((d) => d.id),
          s.duplicates,
        );
        const results = await Promise.all(
          docs.map(async (doc) => {
            const res = await deps.extractor.extract(doc);
            deps.progress?.answered(doc.id, res.ok);
            return res;
          }),
        );
        for (const [i, doc] of docs.entries()) {
          const res = results[i];
          if (!res) continue;
          if (!res.ok) {
            needsReview.push({ docId: doc.id, errors: [res.error] });
            continue;
          }
          if (res.value.usage) {
            usage.push(res.value.usage);
            docUsage.push({
              docId: doc.id,
              inputTokens: res.value.usage.inputTokens,
              outputTokens: res.value.usage.outputTokens,
            });
          }
          const verified = verifyAndParse(doc, res.value.raw);
          if (verified.ok) quotes.push(verified.value);
          else needsReview.push({ docId: doc.id, errors: verified.error });
        }
        const extracted: Decision[] = quotes.map((q) => {
          const found = (Object.keys(FIELD_LABELS) as Array<keyof typeof FIELD_LABELS>).flatMap((f) => {
            const v = q[f];
            return v.status === "found" ? [{ label: FIELD_LABELS[f], source: v.source }] : [];
          });
          return {
            stage: "Extracción",
            subject: q.docId,
            decision: `Ubicó ${found.map((x) => x.label.toLowerCase()).join(", ")}.`,
            reason: `Cada cita se comprobó contra su línea y los valores los leyó el código, no la IA.`,
            origin: "ai",
            evidence: found.map((x) => x.source),
          };
        });
        const decisions: Decision[] = needsReview.map((r) => ({
          stage: "Validación",
          subject: r.docId,
          decision: "Queda fuera de la comparación hasta que una persona la revise.",
          reason: r.errors.map((e) => e.kind).join(", "),
          origin: "rule",
          ruleId: "R-VALID",
          evidence: [],
        }));
        return { out: { quotes, needsReview, usage: docUsage, decisions: [...extracted, ...decisions] }, usage };
      }),
    )
    .addNode("compare", (s: RunState) =>
      trace.step("compare", async () => {
        const analysis = analyze(s.quotes, s.duplicates, deps.requirement, deps.rates);
        return { out: { analysis, decisions: analysis.decisions } };
      }),
    )
    .addNode("draftInquiry", (s: RunState) =>
      trace.step("draftInquiry", async () => ({
        out: { inquiries: buildInquiries(s.analysis), approval: { status: "pending" } as Approval },
      })),
    )
    .addNode("humanApproval", (s: RunState) => {
      // Nothing after this point runs until a person resumes the graph with an answer.
      const answer = ApprovalAnswer.parse(interrupt({ inquiries: s.inquiries.map((i) => i.docId) }));
      const status = answer.action === "approve" ? "approved_not_sent" : "rejected";
      return {
        approval: { status: answer.action === "approve" ? "approved" : "rejected", actor: answer.actor } as Approval,
        inquiries: s.inquiries.map((i) => ({ ...i, status })),
        decisions: [
          {
            stage: "Aprobación",
            subject: s.inquiries.map((i) => i.docId).join(", "),
            decision: answer.action === "approve" ? "Borradores aprobados. No se envían." : "Borradores rechazados.",
            reason: "Decisión de una persona en el punto de aprobación del flujo.",
            origin: "human",
            actor: answer.actor,
            at: new Date().toISOString(),
            evidence: [],
          } satisfies Decision,
        ],
      };
    })
    .addEdge(START, "ingest")
    .addEdge("ingest", "dedupe")
    .addEdge("dedupe", "extract")
    .addEdge("extract", "compare")
    .addEdge("compare", "draftInquiry")
    .addEdge("draftInquiry", "humanApproval")
    .addEdge("humanApproval", END)
    .compile({ checkpointer: new MemorySaver() });
}
