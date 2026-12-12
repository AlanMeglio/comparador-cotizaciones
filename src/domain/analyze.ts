// Applies every rule to the verified quotes and records each decision with its evidence. Pure.

import type { Duplicate } from "./rules/duplicates.js";
import { type PriceUsd, toUsd } from "./rules/fx.js";
import { FIELD_LABELS, findMissing, type Missing } from "./rules/missing.js";
import { assessPower, type PowerAssessment, type PowerRequirement } from "./rules/power.js";
import { type Ranked, rankComparable } from "./rules/rank.js";
import type { Decision, DocId, FxRate, Quote, SourceRef } from "./types.js";

export type QuoteAnalysis = { quote: Quote; power: PowerAssessment; price: PriceUsd | null; missing: Missing[] };

export type Analysis = {
  items: QuoteAnalysis[];
  ranking: Ranked[];
  /** Preliminary: cheapest offer that meets the requirement. A person makes the final call. */
  recommendation: DocId | null;
  decisions: Decision[];
};

export const usd = (cents: number): string =>
  `USD ${(cents / 100).toLocaleString("es-VE", { maximumFractionDigits: 2 })}`;
export const money = (m: { cents: number; currency: string }): string =>
  `${m.currency} ${(m.cents / 100).toLocaleString("es-VE", { maximumFractionDigits: 2 })}`;

const refs = (...r: Array<SourceRef | undefined>): SourceRef[] => r.filter((x): x is SourceRef => x !== undefined);

export function analyze(quotes: Quote[], duplicates: Duplicate[], req: PowerRequirement, rates: FxRate[]): Analysis {
  const decisions: Decision[] = [];
  const dupIds = new Set(duplicates.map((d) => d.duplicate));

  const items = quotes
    .filter((q) => !dupIds.has(q.docId))
    .map((quote): QuoteAnalysis => {
      const powerSrc = quote.power.status === "found" ? quote.power.source : undefined;
      const power = assessPower(quote.power, req);
      decisions.push(powerDecision(quote.docId, power, req, refs(powerSrc)));

      let price: PriceUsd | null = null;
      if (quote.price.status === "found") {
        price = toUsd(quote.price.value, rates);
        if (price?.fx) {
          decisions.push({
            stage: "Normalización",
            subject: quote.docId,
            decision: `${money(price.original)} = ${usd(price.usd.cents)}.`,
            reason: `Cambio 1 ${price.fx.from} = ${(price.fx.basisPoints / 10_000).toFixed(2).replace(".", ",")} ${price.fx.to} (${price.fx.note}). Se guarda también el monto original.`,
            origin: "rule",
            ruleId: "R-FX",
            evidence: [quote.price.source],
          });
        } else if (!price) {
          decisions.push({
            stage: "Normalización",
            subject: quote.docId,
            decision: "Precio sin convertir.",
            reason: `No hay tipo de cambio cargado para ${quote.price.value.currency}.`,
            origin: "rule",
            ruleId: "R-FX",
            evidence: [quote.price.source],
          });
        }
      }

      const missing = findMissing(quote);
      for (const m of missing.filter((x) => x.how === "stated_missing")) {
        const f = quote[m.field];
        decisions.push({
          stage: "Faltantes",
          subject: quote.docId,
          decision: `${FIELD_LABELS[m.field]}: no indicada en la cotización.`,
          reason: "La extracción encontró el texto y se validó contra la fuente. Queda como faltante; no se infiere.",
          origin: "ai",
          evidence: f.status === "stated_missing" ? [f.source] : [],
        });
      }
      const notMentioned = missing
        .filter((x) => x.how === "not_mentioned")
        .map((x) => FIELD_LABELS[x.field].toLowerCase());
      if (notMentioned.length > 0) {
        decisions.push({
          stage: "Faltantes",
          subject: quote.docId,
          decision: `No menciona: ${notMentioned.join(", ")}.`,
          reason: "Se reporta como faltante y se pregunta al proveedor. No se completa con supuestos.",
          origin: "rule",
          ruleId: "R-MISSING",
          evidence: [],
        });
      }
      return { quote, power, price, missing };
    });

  const ranking = rankComparable(
    items
      .filter((i) => i.power.kind === "meets" && i.price !== null)
      .map((i) => ({
        docId: i.quote.docId,
        usdCents: i.price?.usd.cents ?? 0,
        deliveryDays: i.quote.deliveryDays.status === "found" ? i.quote.deliveryDays.value : null,
      })),
  );
  const recommendation = ranking[0]?.docId ?? null;
  if (recommendation) {
    decisions.push({
      stage: "Comparación",
      subject: recommendation,
      decision: `Recomendación preliminar: oferta ${recommendation}.`,
      reason: `Es la más barata entre las ${ranking.length} que cumplen el requisito (${ranking.map((r) => `${r.docId}: ${usd(r.usdCents)}`).join("; ")}). Sujeta a los faltantes.`,
      origin: "rule",
      ruleId: "R-RANK",
      evidence: [],
    });
  }
  return { items, ranking, recommendation, decisions };
}

function powerDecision(subject: DocId, a: PowerAssessment, req: PowerRequirement, evidence: SourceRef[]): Decision {
  const base = { stage: "Comparación", subject, origin: "rule" as const, ruleId: "R-POT", evidence };
  const need = `${req.minValue.toLocaleString("es-VE")} ${req.unit} ${req.rating}`;
  switch (a.kind) {
    case "meets":
      return {
        ...base,
        decision: "Cumple la potencia pedida.",
        reason: `Declara potencia en ${req.unit} ${req.rating}, igual o mayor a ${need}.`,
      };
    case "below_minimum":
      return {
        ...base,
        decision: "No cumple la potencia pedida.",
        reason: `Declara ${a.value} ${req.unit} ${req.rating}, menos que ${need}.`,
      };
    case "unknown":
      return {
        ...base,
        decision: "Potencia no indicada.",
        reason: "No se puede evaluar sin la potencia: se pregunta al proveedor.",
      };
    case "not_comparable":
      return {
        ...base,
        decision: "No comparable: requiere confirmación del proveedor.",
        reason: `kVA no es kW (falta el factor de potencia) y PRP no es COP (depende del fabricante). No se aprueba ni se descarta contra ${need}.`,
      };
  }
}
