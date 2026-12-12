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

/** The cited line must be the line of that field: a "Flete: …" line is never evidence for the price. */
const FIELD_LINE: Record<QuoteField, RegExp> = {
  supplier: /proveedor/i,
  power: /potencia/i,
  price: /precio/i,
  deliveryDays: /entrega|plazo/i,
  warrantyMonths: /garant/i,
  paymentTerms: /pago/i,
  validity: /validez|vigencia/i,
  freight: /flete|instalaci/i,
  taxes: /impuesto|iva/i,
  brandModel: /marca|modelo/i,
};

/** Wording a quote must contain to count as "the document says it is not given". */
const STATED_MISSING = /\b(no indicad[oa]s?|no especificad[oa]s?|no incluid[oa]s?|no aplica|a confirmar|sin datos?)\b/i;

/**
 * A quote that starts or ends in the middle of a number would change its value:
 * "USD 1" taken from "USD 185.000" is in the line, but it is not what the line says.
 */
function cutsANumber(line: string, at: number, quote: string): boolean {
  const before = line.slice(0, at);
  const after = line.slice(at + quote.length);
  return (/\d$/.test(quote) && /^[.,]?\d/.test(after)) || (/^[.,\d]/.test(quote) && /\d[.,]?$/.test(before));
}

export function verifyAndParse(doc: Doc, raw: RawExtraction): Result<Quote, ExtractionError[]> {
  const errors: ExtractionError[] = [];

  function field<T>(name: QuoteField, parse: Parser<T>): Field<T> {
    const f: RawField = raw[name];
    if (f.status === "not_mentioned" || f.line === null || f.quote === null) return { status: "not_mentioned" };
    const quote = f.quote.trim();
    const lineText = doc.lines[f.line - 1];
    const at = lineText === undefined ? -1 : lineText.indexOf(quote);
    if (lineText === undefined || at < 0) {
      errors.push({ kind: "quote_not_in_source", field: name, line: f.line, quote });
      return { status: "not_mentioned" };
    }
    if (!FIELD_LINE[name].test(lineText)) {
      errors.push({ kind: "wrong_field_line", field: name, line: f.line, quote });
      return { status: "not_mentioned" };
    }
    if (cutsANumber(lineText, at, quote)) {
      errors.push({ kind: "partial_quote", field: name, line: f.line, quote });
      return { status: "not_mentioned" };
    }
    const source: SourceRef = { docId: doc.id, file: doc.file, line: f.line, quote };
    if (f.status === "stated_missing") {
      if (STATED_MISSING.test(quote)) return { status: "stated_missing", source };
      errors.push({ kind: "missing_not_stated", field: name, line: f.line, quote });
      return { status: "not_mentioned" };
    }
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
