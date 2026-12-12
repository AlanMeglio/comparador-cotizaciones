import { err, ok, type Result } from "../domain/result.js";
import type { ExtractorMode } from "../extraction/extractor.js";

export type Prices = { inputPerMTok: number; outputPerMTok: number };

export type Config =
  | { provider: "mock" }
  | {
      provider: Exclude<ExtractorMode, "mock">;
      apiKey: string;
      model: string;
      baseUrl: string | undefined;
      prices: Prices | null;
    };

/**
 * Reads LLM_* variables. With no provider set the system runs in mock mode, so an evaluator can
 * run it without a key. Error messages are shown to the user, so they are in Spanish.
 */
export function loadConfig(env: NodeJS.ProcessEnv): Result<Config, string> {
  const provider = (env.LLM_PROVIDER ?? "mock").trim().toLowerCase();
  if (provider === "mock") return ok({ provider: "mock" });
  if (provider !== "openai" && provider !== "anthropic") {
    return err(`LLM_PROVIDER="${provider}" no es válido. Use mock, openai o anthropic.`);
  }
  const apiKey = env.LLM_API_KEY?.trim();
  if (!apiKey) return err(`LLM_PROVIDER=${provider} necesita LLM_API_KEY en .env.`);
  const model = env.LLM_MODEL?.trim();
  if (!model) return err(`LLM_PROVIDER=${provider} necesita LLM_MODEL en .env.`);
  const input = Number(env.LLM_PRICE_INPUT_PER_MTOK);
  const output = Number(env.LLM_PRICE_OUTPUT_PER_MTOK);
  const prices = input > 0 && output > 0 ? { inputPerMTok: input, outputPerMTok: output } : null;
  return ok({ provider, apiKey, model, baseUrl: env.LLM_BASE_URL?.trim() || undefined, prices });
}

/** Anthropic keys start with "sk-ant-"; any other key goes to an OpenAI-compatible API. */
export function providerForKey(key: string): "openai" | "anthropic" {
  return key.startsWith("sk-ant-") ? "anthropic" : "openai";
}
