// R-POT: compares power without assuming equivalences.
import type { Field, Power } from "../types.js";

export type PowerRequirement = { minValue: number; unit: "kW"; rating: "COP" };

export type NotComparableReason = "unit_not_kW" | "rating_not_COP";

export type PowerAssessment =
  | { kind: "meets" }
  | { kind: "below_minimum"; value: number }
  | { kind: "not_comparable"; reasons: NotComparableReason[]; ask: string[] }
  | { kind: "unknown"; reason: "power_not_stated" };

/**
 * kVA is not kW (kW = kVA × power factor, which the quote does not give) and PRP is not COP
 * (the continuous rating depends on the manufacturer). Without both, the offer is neither
 * accepted nor rejected: the supplier is asked.
 */
export function assessPower(power: Field<Power>, req: PowerRequirement): PowerAssessment {
  if (power.status !== "found") return { kind: "unknown", reason: "power_not_stated" };
  const p = power.value;
  const reasons: NotComparableReason[] = [];
  const ask: string[] = [];
  if (p.unit !== req.unit) {
    reasons.push("unit_not_kW");
    ask.push("Potencia en kW (no en kVA) y factor de potencia de referencia.");
  }
  if (p.rating !== req.rating) {
    reasons.push("rating_not_COP");
    ask.push("Potencia en régimen continuo (COP) según la hoja técnica del fabricante.");
  }
  if (reasons.length > 0) return { kind: "not_comparable", reasons, ask };
  return p.value >= req.minValue ? { kind: "meets" } : { kind: "below_minimum", value: p.value };
}
