import type { Result } from "../domain/result.js";
import type { Doc, ExtractionError } from "../domain/types.js";
import type { ProviderId } from "./providers/registry.js";
import { RawExtraction } from "./schema.js";

export type Usage = { inputTokens: number; outputTokens: number; model: string };

export type ExtractionOutput = { raw: RawExtraction; usage: Usage | null };

export type ExtractorMode = "mock" | ProviderId;

/** Port: every adapter's answer goes through the same Zod validation. */
export interface Extractor {
  readonly mode: ExtractorMode;
  extract(doc: Doc): Promise<Result<ExtractionOutput, ExtractionError>>;
}

export function parseRaw(json: unknown): Result<RawExtraction, ExtractionError> {
  const parsed = RawExtraction.safeParse(json);
  if (parsed.success) return { ok: true, value: parsed.data };
  const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  return { ok: false, error: { kind: "schema_invalid", issues } };
}
