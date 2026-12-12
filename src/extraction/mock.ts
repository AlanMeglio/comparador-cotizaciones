import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Result } from "../domain/result.js";
import type { Doc, ExtractionError } from "../domain/types.js";
import { type ExtractionOutput, type Extractor, parseRaw } from "./extractor.js";

/**
 * Deterministic stand-in for the LLM: returns a recorded answer per document.
 * The answer still goes through schema validation and source verification.
 */
export class MockExtractor implements Extractor {
  readonly mode = "mock" as const;
  constructor(private readonly fixturesDir: string) {}

  async extract(doc: Doc): Promise<Result<ExtractionOutput, ExtractionError>> {
    const text = await readFile(join(this.fixturesDir, `${doc.id}.json`), "utf8");
    const raw = parseRaw(JSON.parse(text));
    return raw.ok ? { ok: true, value: { raw: raw.value, usage: null } } : raw;
  }
}
