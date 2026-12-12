// R-DUP: exact duplicates by hash of the normalized text.
import type { Doc, DocId } from "../types.js";

export type Duplicate = { duplicate: DocId; of: DocId; sha256: string };

/** Same content regardless of line endings, spacing or letter case. */
export function normalizeText(text: string): string {
  return text
    .normalize("NFC")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim()
    .toLowerCase();
}

/** The first document in order is kept; later copies are reported as duplicates of it. */
export function findExactDuplicates(docs: Doc[]): Duplicate[] {
  const seen = new Map<string, DocId>();
  const dups: Duplicate[] = [];
  for (const d of docs) {
    const first = seen.get(d.sha256);
    if (first) dups.push({ duplicate: d.id, of: first, sha256: d.sha256 });
    else seen.set(d.sha256, d.id);
  }
  return dups;
}
