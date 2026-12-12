// Deterministic parsing of the text the AI located. The AI never produces the numbers.
import { err, ok, type Result } from "../result.js";
import type { Money, Power, PowerRating } from "../types.js";

/** "1.200" → 1200, "1.250,5" → 1250.5 (Spanish thousands and decimal separators). */
export function parseSpanishNumber(raw: string): number | null {
  const normalized = raw.replace(/\./g, "").replace(",", ".");
  const n = Number(normalized);
  return Number.isFinite(n) && normalized.length > 0 ? n : null;
}

/** Reads the unit and rating exactly as written. It never converts kVA to kW. */
export function parsePower(text: string): Result<Power, string> {
  const m = /([\d.,]+)\s*(kVA|kW)\b\s*(COP|PRP|ESP)?/i.exec(text);
  if (!m) return err(`no power value in "${text}"`);
  const value = parseSpanishNumber(m[1] ?? "");
  if (value === null) return err(`bad number in "${text}"`);
  const unit = m[2]?.toLowerCase() === "kva" ? "kVA" : "kW";
  const rating = (m[3]?.toUpperCase() ?? "unknown") as PowerRating;
  return ok({ value, unit, rating });
}

export function parseMoney(text: string): Result<Money, string> {
  const m = /\b(USD|EUR)\s*([\d.,]+)/i.exec(text);
  if (!m) return err(`no amount with currency in "${text}"`);
  const amount = parseSpanishNumber(m[2] ?? "");
  if (amount === null) return err(`bad amount in "${text}"`);
  const currency = m[1]?.toUpperCase() === "EUR" ? "EUR" : "USD";
  return ok({ cents: Math.round(amount * 100), currency });
}

export function parseCount(text: string, unit: RegExp): Result<number, string> {
  const m = new RegExp(`(\\d+)\\s*${unit.source}`, "i").exec(text);
  if (!m?.[1]) return err(`no count in "${text}"`);
  return ok(Number(m[1]));
}
