import type { Result } from "../../domain/result.js";
import type { Doc, ExtractionError } from "../../domain/types.js";
import { type ExtractionOutput, type Extractor, parseRaw } from "../extractor.js";
import { documentMessage, MAX_OUTPUT_TOKENS, SYSTEM_PROMPT } from "../prompt.js";
import { extractionJsonSchema } from "../schema.js";
import { postJson } from "./http.js";

type ChatResponse = {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: { prompt_tokens: number; completion_tokens: number };
};

/**
 * Any OpenAI-compatible Chat Completions endpoint (OpenAI, Azure OpenAI, OpenRouter, Ollama...),
 * over plain HTTP with structured outputs.
 */
export class OpenAIExtractor implements Extractor {
  readonly mode = "openai" as const;
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly baseUrl = "https://api.openai.com/v1",
  ) {}

  async extract(doc: Doc): Promise<Result<ExtractionOutput, ExtractionError>> {
    const res = await postJson(
      `${this.baseUrl.replace(/\/$/, "")}/chat/completions`,
      { authorization: `Bearer ${this.apiKey}` },
      {
        model: this.model,
        // Reasoning models (gpt-5.x) reject max_tokens and a non-default temperature.
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        response_format: {
          type: "json_schema",
          json_schema: { name: "quote_extraction", schema: extractionJsonSchema() },
        },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: documentMessage(doc) },
        ],
      },
    );
    if (!res.ok) return res;
    const data = res.value as ChatResponse;
    let json: unknown;
    try {
      json = JSON.parse(data.choices?.[0]?.message?.content ?? "");
    } catch {
      return { ok: false, error: { kind: "schema_invalid", issues: ["response is not JSON"] } };
    }
    const raw = parseRaw(json);
    if (!raw.ok) return raw;
    const usage = data.usage
      ? { inputTokens: data.usage.prompt_tokens, outputTokens: data.usage.completion_tokens, model: this.model }
      : null;
    return { ok: true, value: { raw: raw.value, usage } };
  }
}
