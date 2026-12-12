import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { normalizeText } from "../domain/rules/duplicates.js";
import type { Doc } from "../domain/types.js";

/** Reads every .txt quote in the folder, sorted by name, with numbered lines and a content hash. */
export async function ingestQuotes(dir: string): Promise<Doc[]> {
  const files = (await readdir(dir)).filter((f) => extname(f) === ".txt").sort();
  return Promise.all(
    files.map(async (file) => {
      const text = await readFile(join(dir, file), "utf8");
      return {
        id: basename(file, ".txt"),
        file,
        text,
        lines: text.replace(/\r\n/g, "\n").split("\n"),
        sha256: createHash("sha256").update(normalizeText(text)).digest("hex"),
      };
    }),
  );
}
