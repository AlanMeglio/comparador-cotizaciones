import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { normalizeText } from "../domain/rules/duplicates.js";
import type { Doc } from "../domain/types.js";

// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the purpose.
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;

/** Reads every .txt quote in the folder, sorted by name, with numbered lines and a content hash. */
export async function ingestQuotes(dir: string): Promise<Doc[]> {
  const files = (await readdir(dir)).filter((f) => extname(f) === ".txt").sort();
  return Promise.all(
    files.map(async (file) => {
      // Control characters (terminal escapes and the like) are dropped: supplier text is untrusted.
      const text = (await readFile(join(dir, file), "utf8")).replace(CONTROL_CHARS, "");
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
