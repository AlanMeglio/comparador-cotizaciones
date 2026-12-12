// The AI providers the system accepts. All but Anthropic speak the OpenAI Chat Completions format.
// Models, URLs and parameters checked against each provider's docs on 2026-12-12.

export type ProviderId = "openai" | "anthropic" | "gemini" | "openrouter" | "groq" | "xai" | "deepseek" | "mistral";

export type Prices = { inputPerMTok: number; outputPerMTok: number };

export type ProviderSpec = {
  id: ProviderId;
  label: string;
  api: "openai-compatible" | "anthropic";
  baseUrl: string;
  /** Small, cheap current model: extraction only locates text. */
  defaultModel: string;
  /** How the default model is called on screen. */
  modelName: string;
  /** Structured output mode the endpoint supports. json_object puts the schema in the prompt. */
  structured: "json_schema" | "json_schema_strict" | "json_object";
  tokenParam: "max_completion_tokens" | "max_tokens";
  /** Path that fails with 401 on a bad key. Defaults to /models. */
  checkPath?: string;
  /** Distinctive key prefixes. Providers do not document them as stable; a wrong guess only ends in "key rejected". */
  keyPrefixes?: string[];
  prices?: Prices;
};

/** Date the prices below were read on each provider's official pricing page. */
export const PRICES_CHECKED_ON = "12/12/2026";

export const PROVIDERS: Record<ProviderId, ProviderSpec> = {
  openai: {
    id: "openai",
    label: "OpenAI",
    api: "openai-compatible",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-5.4-mini",
    modelName: "GPT-5.4 mini",
    structured: "json_schema",
    tokenParam: "max_completion_tokens",
    keyPrefixes: ["sk-proj-", "sk-svcacct-", "sk-admin-"],
    prices: { inputPerMTok: 0.75, outputPerMTok: 4.5 },
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic",
    api: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-haiku-5-5",
    prices: { inputPerMTok: 0.1, outputPerMTok: 0.5 },
    modelName: "Claude Haiku 5.5",
    structured: "json_schema",
    tokenParam: "max_tokens",
    keyPrefixes: ["sk-ant-"],
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    api: "openai-compatible",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-3.5-flash-lite",
    prices: { inputPerMTok: 0.3, outputPerMTok: 2.5 },
    modelName: "Gemini 3.5 Flash-Lite",
    structured: "json_schema",
    tokenParam: "max_tokens",
    keyPrefixes: ["AIza"],
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    api: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "google/gemini-3.5-flash-lite",
    modelName: "Gemini 3.5 Flash-Lite",
    structured: "json_schema",
    tokenParam: "max_tokens",
    // Its model list is public, so a bad key is only detected on the key endpoint.
    checkPath: "/key",
    keyPrefixes: ["sk-or-"],
  },
  groq: {
    id: "groq",
    label: "Groq",
    api: "openai-compatible",
    baseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "openai/gpt-oss-20b",
    prices: { inputPerMTok: 0.17, outputPerMTok: 0.36 },
    modelName: "GPT-OSS 20B",
    structured: "json_schema_strict",
    tokenParam: "max_completion_tokens",
    keyPrefixes: ["gsk_"],
  },
  xai: {
    id: "xai",
    label: "xAI (Grok)",
    api: "openai-compatible",
    baseUrl: "https://api.x.ai/v1",
    defaultModel: "grok-4.20-0309-non-reasoning",
    modelName: "Grok 4.20",
    structured: "json_schema",
    tokenParam: "max_completion_tokens",
    keyPrefixes: ["xai-"],
    prices: { inputPerMTok: 1.25, outputPerMTok: 2.5 },
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    api: "openai-compatible",
    baseUrl: "https://api.deepseek.com",
    defaultModel: "deepseek-flash",
    prices: { inputPerMTok: 0.3, outputPerMTok: 1.2 } /* peak hours: the worst case */,
    modelName: "DeepSeek Flash",
    structured: "json_object",
    tokenParam: "max_tokens",
  },
  mistral: {
    id: "mistral",
    label: "Mistral",
    api: "openai-compatible",
    baseUrl: "https://api.mistral.ai/v1",
    defaultModel: "mistral-small-latest",
    modelName: "Mistral Small",
    structured: "json_schema",
    tokenParam: "max_tokens",
    prices: { inputPerMTok: 0.15, outputPerMTok: 0.6 },
  },
};

export const PROVIDER_LIST: ProviderSpec[] = Object.values(PROVIDERS);

/**
 * The provider a key belongs to, only when its prefix is distinctive. Keys without one (DeepSeek, Mistral,
 * old OpenAI "sk-" keys) return null: the person chooses, so a key is never sent to the wrong provider.
 */
export function providerForKey(key: string): ProviderSpec | null {
  return PROVIDER_LIST.find((p) => p.keyPrefixes?.some((prefix) => key.startsWith(prefix))) ?? null;
}

export function isProviderId(value: string): value is ProviderId {
  return value in PROVIDERS;
}
