// Inputs of the (fictitious) case. Kept apart from the rules so another request only changes this file.
import type { PowerRequirement } from "./domain/rules/power.js";
import type { FxRate } from "./domain/types.js";

export const REQUIREMENT: PowerRequirement = { minValue: 1200, unit: "kW", rating: "COP" };

export const RATES: FxRate[] = [
  { from: "EUR", to: "USD", basisPoints: 11_000, note: "cambio ficticio dado por el caso" },
];
