// R-RANK: orders only the offers that meet the requirement. No invented weighted score.
import type { DocId } from "../types.js";

export type Ranked = { docId: DocId; usdCents: number; deliveryDays: number | null };

/** By USD price, then by delivery time. */
export function rankComparable(items: Ranked[]): Ranked[] {
  const days = (r: Ranked) => r.deliveryDays ?? Number.POSITIVE_INFINITY;
  return [...items].sort((a, b) => a.usdCents - b.usdCents || days(a) - days(b));
}
