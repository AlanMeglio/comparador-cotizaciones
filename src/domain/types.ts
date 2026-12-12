// Domain types. Units, ratings and money are explicit types: a bare number is never a power or a price.

export type DocId = string;

/** Where a value came from: document, 1-based line and the exact text found there. */
export type SourceRef = { docId: DocId; file: string; line: number; quote: string };

export type Field<T> =
  | { status: "found"; value: T; source: SourceRef }
  /** The document says it explicitly, e.g. "Garantía: no indicada". */
  | { status: "stated_missing"; source: SourceRef }
  /** The document does not mention it at all. */
  | { status: "not_mentioned" };

export type PowerUnit = "kW" | "kVA";
/** COP = continuous, PRP = prime, ESP = standby. Ratings are not interchangeable. */
export type PowerRating = "COP" | "PRP" | "ESP" | "unknown";
export type Power = { value: number; unit: PowerUnit; rating: PowerRating };

export type Currency = "USD" | "EUR";
/** Integer cents: no floating point money. */
export type Money = { cents: number; currency: Currency };

export type FxRate = {
  from: Currency;
  to: Currency;
  /** Rate × 10 000 as an integer (1,10 → 11 000). */
  basisPoints: number;
  note: string;
};

export type Quote = {
  docId: DocId;
  file: string;
  supplier: Field<string>;
  power: Field<Power>;
  price: Field<Money>;
  deliveryDays: Field<number>;
  warrantyMonths: Field<number>;
  paymentTerms: Field<string>;
  validity: Field<string>;
  freight: Field<string>;
  taxes: Field<string>;
  brandModel: Field<string>;
};

export type QuoteField = Exclude<keyof Quote, "docId" | "file">;

export type Doc = { id: DocId; file: string; text: string; lines: string[]; sha256: string };

export type DecisionOrigin = "rule" | "ai" | "human";

export type Decision = {
  stage: string;
  subject: DocId;
  decision: string;
  reason: string;
  origin: DecisionOrigin;
  ruleId?: string;
  /** Human decisions: who decided and when (ISO 8601). */
  actor?: string;
  at?: string;
  evidence: SourceRef[];
};

export type ExtractionError =
  | { kind: "llm_http"; status: number }
  | { kind: "llm_timeout" }
  | { kind: "schema_invalid"; issues: string[] }
  | { kind: "quote_not_in_source"; field: QuoteField; line: number; quote: string }
  | { kind: "partial_quote"; field: QuoteField; line: number; quote: string }
  | { kind: "wrong_field_line"; field: QuoteField; line: number; quote: string }
  | { kind: "missing_not_stated"; field: QuoteField; line: number; quote: string }
  | { kind: "unparseable_value"; field: QuoteField; quote: string };
