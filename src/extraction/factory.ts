import { type Config, isLive } from "../infra/env.js";
import type { Extractor } from "./extractor.js";
import { MockExtractor } from "./mock.js";
import { AnthropicExtractor } from "./providers/anthropic.js";
import { OpenAICompatibleExtractor } from "./providers/openai-compatible.js";

export function createExtractor(config: Config, fixturesDir: string): Extractor {
  if (!isLive(config)) return new MockExtractor(fixturesDir);
  return config.provider.api === "anthropic"
    ? new AnthropicExtractor(config.apiKey, config.model, config.baseUrl)
    : new OpenAICompatibleExtractor(config.provider, config.apiKey, config.model, config.baseUrl);
}
