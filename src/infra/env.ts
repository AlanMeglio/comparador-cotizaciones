import { err, ok, type Result } from "../domain/result.js";
import { isProviderId, PROVIDERS, type Prices, type ProviderSpec } from "../extraction/providers/registry.js";

export type { Prices };

export type LiveConfig = {
  provider: ProviderSpec;
  apiKey: string;
  model: string;
  baseUrl: string;
  prices: Prices | null;
};

export type Config = { provider: "mock" } | LiveConfig;

export const isLive = (c: Config): c is LiveConfig => c.provider !== "mock";

/** A live config for a provider, with its default model, URL and known prices unless given. */
export function liveConfig(provider: ProviderSpec, apiKey: string, model?: string, baseUrl?: string): LiveConfig {
  const chosen = model || provider.defaultModel;
  return {
    provider,
    apiKey,
    model: chosen,
    baseUrl: baseUrl || provider.baseUrl,
    prices: chosen === provider.defaultModel ? (provider.prices ?? null) : null,
  };
}

/**
 * Reads LLM_* variables from .env. With nothing set the system runs in mock mode, so it works without a key.
 * Messages are shown to the user, so they are in Spanish.
 */
export function loadConfig(env: NodeJS.ProcessEnv): Result<Config, string> {
  const id = (env.LLM_PROVIDER ?? "mock").trim().toLowerCase();
  if (id === "mock") return ok({ provider: "mock" });
  if (!isProviderId(id)) {
    return err(`LLM_PROVIDER="${id}" no es válido. Use mock o uno de: ${Object.keys(PROVIDERS).join(", ")}.`);
  }
  const apiKey = env.LLM_API_KEY?.trim();
  if (!apiKey) return err(`LLM_PROVIDER=${id} necesita LLM_API_KEY en .env.`);
  // No base URL from .env: a configurable URL would be a way to send the key somewhere else.
  const config = liveConfig(PROVIDERS[id], apiKey, env.LLM_MODEL?.trim());
  const input = Number(env.LLM_PRICE_INPUT_PER_MTOK);
  const output = Number(env.LLM_PRICE_OUTPUT_PER_MTOK);
  if (input > 0 && output > 0) config.prices = { inputPerMTok: input, outputPerMTok: output };
  return ok(config);
}
