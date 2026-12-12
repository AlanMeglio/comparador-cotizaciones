// R-FX: currency conversion with integer math. The original amount is always kept.
import type { FxRate, Money } from "../types.js";

export type PriceUsd = { original: Money; usd: Money; fx: FxRate | null };

export function toUsd(money: Money, rates: FxRate[]): PriceUsd | null {
  if (money.currency === "USD") return { original: money, usd: money, fx: null };
  const fx = rates.find((r) => r.from === money.currency && r.to === "USD");
  if (!fx) return null;
  const cents = Math.round((money.cents * fx.basisPoints) / 10_000);
  return { original: money, usd: { cents, currency: "USD" }, fx };
}
