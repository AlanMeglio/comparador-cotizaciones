// Supplier inquiry drafts. Built from a template (predictable, no AI), never sent by this system.
import type { Analysis } from "../domain/analyze.js";
import { FIELD_LABELS } from "../domain/rules/missing.js";
import type { DocId } from "../domain/types.js";

export type InquiryStatus = "draft" | "approved_not_sent" | "rejected";

export type Inquiry = {
  docId: DocId;
  supplier: string;
  subject: string;
  questions: string[];
  body: string;
  status: InquiryStatus;
};

/** Drafts for offers that cannot be compared come first: they block the decision. Then by offer. */
export function buildInquiries(analysis: Analysis): Inquiry[] {
  const critical = (i: Analysis["items"][number]) =>
    i.power.kind === "not_comparable" || i.power.kind === "unknown" ? 0 : 1;
  const ordered = [...analysis.items].sort(
    (a, b) => critical(a) - critical(b) || a.quote.docId.localeCompare(b.quote.docId),
  );
  return ordered.flatMap(({ quote, power, missing }) => {
    const questions = [
      ...(power.kind === "not_comparable" || power.kind === "unknown" ? powerQuestions(power) : []),
      ...missing.filter((m) => m.field !== "power").map((m) => `${FIELD_LABELS[m.field]}.`),
    ];
    if (questions.length === 0) return [];
    const supplier = quote.supplier.status === "found" ? quote.supplier.value : `Proveedor de ${quote.file}`;
    const subject = `Consulta sobre su cotización (${quote.file})`;
    const body = [
      "Estimados:",
      "",
      "Para evaluar su oferta de grupo electrógeno necesitamos que nos confirmen:",
      ...questions.map((q, i) => `${i + 1}. ${q}`),
      "",
      "Quedamos atentos. Saludos cordiales.",
    ].join("\n");
    return [{ docId: quote.docId, supplier, subject, questions, body, status: "draft" as const }];
  });
}

function powerQuestions(power: Analysis["items"][number]["power"]): string[] {
  return power.kind === "not_comparable" ? power.ask : ["Potencia en kW en régimen continuo (COP)."];
}
