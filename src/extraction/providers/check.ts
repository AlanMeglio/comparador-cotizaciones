// Checks an API key before running the flow, by listing the provider's models: no tokens are spent.
// A key is only ever sent to the one provider it belongs to: never tried on others.
import type { Result } from "../../domain/result.js";
import { type ProviderSpec, providerForKey } from "./registry.js";

export type KeyCheckError =
  | { kind: "unknown_format" }
  | { kind: "provider_mismatch"; chosen: ProviderSpec; detected: ProviderSpec }
  | { kind: "invalid_key"; provider: ProviderSpec }
  | { kind: "no_credit"; provider: ProviderSpec }
  | { kind: "model_unavailable"; provider: ProviderSpec; model: string }
  | { kind: "unreachable"; provider: ProviderSpec };

const TIMEOUT_MS = 10_000;

export type Fetch = typeof fetch;

/**
 * Finds the provider for a key (the one the person chose, or the one its prefix points to) and checks the key there.
 * With no explicit choice and no distinctive prefix, nothing is sent anywhere: the person is asked.
 */
export async function resolveKey(
  key: string,
  chosen: ProviderSpec | null,
  baseUrlOverride?: string,
  fetchFn: Fetch = fetch,
): Promise<Result<{ provider: ProviderSpec; model: string }, KeyCheckError>> {
  const detected = providerForKey(key);
  // A distinctive prefix wins over a wrong choice in the list: the key is not sent to a provider it does not belong to.
  if (chosen && detected && chosen.id !== detected.id) {
    return { ok: false, error: { kind: "provider_mismatch", chosen, detected } };
  }
  const provider = chosen ?? detected;
  if (!provider) return { ok: false, error: { kind: "unknown_format" } };
  const model = provider.defaultModel;
  const res = await checkKey(provider, key, model, baseUrlOverride ?? provider.baseUrl, fetchFn);
  return res.ok ? { ok: true, value: { provider, model } } : res;
}

async function checkKey(
  provider: ProviderSpec,
  key: string,
  model: string,
  baseUrl: string,
  fetchFn: Fetch,
): Promise<Result<true, KeyCheckError>> {
  let res: Response;
  try {
    res = await fetchFn(`${baseUrl.replace(/\/$/, "")}${provider.checkPath ?? "/models"}`, {
      headers:
        provider.api === "anthropic"
          ? { "x-api-key": key, "anthropic-version": "2023-06-01" }
          : { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { ok: false, error: { kind: "unreachable", provider } };
  }
  if (!res.ok) await res.body?.cancel();
  if (res.status === 401 || res.status === 403 || res.status === 400)
    return { ok: false, error: { kind: "invalid_key", provider } };
  if (res.status === 402 || res.status === 429) return { ok: false, error: { kind: "no_credit", provider } };
  if (!res.ok) return { ok: false, error: { kind: "unreachable", provider } };
  const body = (await res.json().catch(() => ({}))) as {
    data?: Array<{ id?: string }>;
    models?: Array<{ id?: string; name?: string }>;
  };
  const ids = [...(body.data ?? []), ...(body.models ?? [])].map((m) =>
    "id" in m && m.id ? m.id : ((m as { name?: string }).name ?? ""),
  );
  // Some lists prefix ids ("models/gemini-…"); an empty or unknown list shape is not proof of absence.
  const listed = ids.length === 0 || ids.some((id) => id === model || id.endsWith(`/${model}`));
  return listed ? { ok: true, value: true } : { ok: false, error: { kind: "model_unavailable", provider, model } };
}
