import type { Config } from "../infra/env.js";
import type { Extractor } from "./extractor.js";
import { MockExtractor } from "./mock.js";
import { AnthropicExtractor } from "./providers/anthropic.js";
import { OpenAIExtractor } from "./providers/openai.js";

export function createExtractor(config: Config, fixturesDir: string): Extractor {
  switch (config.provider) {
    case "mock":
      return new MockExtractor(fixturesDir);
    case "openai":
      return new OpenAIExtractor(config.apiKey, config.model, config.baseUrl);
    case "anthropic":
      return new AnthropicExtractor(config.apiKey, config.model, config.baseUrl);
  }
}
