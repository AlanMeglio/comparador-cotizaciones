import type { Result } from "../../domain/result.js";
import type { ExtractionError } from "../../domain/types.js";

const TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 3;
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504, 529]);

/** POST with timeout and exponential backoff. Retries only transient failures. */
export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<Result<unknown, ExtractionError>> {
  let last: ExtractionError = { kind: "llm_timeout" };
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return { ok: true, value: await res.json() };
      // Trimmed: provider error bodies never include the key, but can be long.
      last = { kind: "llm_http", status: res.status, message: (await res.text()).slice(0, 200) };
      if (!RETRYABLE.has(res.status)) break;
    } catch {
      last = { kind: "llm_timeout" };
    }
  }
  return { ok: false, error: last };
}
