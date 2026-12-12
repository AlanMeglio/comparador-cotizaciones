// Turns the AI answer into typed fields. Every quote must exist in the cited line,
// and every value is parsed here by code, not by the model.
import type { Result } from "../domain/result.js";
import { parseCount, parseMoney, parsePower } from "../domain/rules/parse.js";
import type { Doc, ExtractionError, Field, Quote, QuoteField, SourceRef } from "../domain/types.js";
import type { RawExtraction, RawField } from "./schema.js";

type Parser<T> = (text: string) => Result<T, string>;

/** "Proveedor: Proveedor A" → "Proveedor A". */
const parseText: Parser<string> = (text) => {
  const value = text.includes(":") ? text.slice(text.indexOf(":") + 1).trim() : text.trim();
  return value ? { ok: true, value } : { ok: false, error: "empty text" };
};

export function verifyAndParse(doc: Doc, raw: RawExtraction): Result<Quote, ExtractionError[]> {
  const errors: ExtractionError[] = [];

  function field<T>(name: QuoteField, parse: Parser<T>): Field<T> {
    const f: RawField = raw[name];
    if (f.status === "not_mentioned" || f.line === null || f.quote === null) return { status: "not_mentioned" };
    const lineText = doc.lines[f.line - 1] ?? "";
    if (!lineText.includes(f.quote.trim())) {
      errors.push({ kind: "quote_not_in_source", field: name, line: f.line, quote: f.quote });
      return { status: "not_mentioned" };
    }
    const source: SourceRef = { docId: doc.id, file: doc.file, line: f.line, quote: f.quote.trim() };
    if (f.status === "stated_missing") return { status: "stated_missing", source };
    const parsed = parse(f.quote);
    if (!parsed.ok) {
      errors.push({ kind: "unparseable_value", field: name, quote: f.quote });
      return { status: "not_mentioned" };
    }
    return { status: "found", value: parsed.value, source };
  }

  const quote: Quote = {
    docId: doc.id,
    file: doc.file,
    supplier: field("supplier", parseText),
    power: field("power", parsePower),
    price: field("price", parseMoney),
    deliveryDays: field("deliveryDays", (t) => parseCount(t, /d[ií]as?/)),
    warrantyMonths: field("warrantyMonths", (t) => parseCount(t, /mes(es)?/)),
    paymentTerms: field("paymentTerms", parseText),
    validity: field("validity", parseText),
    freight: field("freight", parseText),
    taxes: field("taxes", parseText),
    brandModel: field("brandModel", parseText),
  };
  return errors.length === 0 ? { ok: true, value: quote } : { ok: false, error: errors };
}
