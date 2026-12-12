import type { Result } from "../../domain/result.js";
import type { Doc, ExtractionError } from "../../domain/types.js";
import { type ExtractionOutput, type Extractor, parseRaw } from "../extractor.js";
import { documentMessage, MAX_OUTPUT_TOKENS, SYSTEM_PROMPT } from "../prompt.js";
import { extractionJsonSchema } from "../schema.js";
import { postJson } from "./http.js";
import type { ProviderSpec } from "./registry.js";

type ChatResponse = {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: { prompt_tokens: number; completion_tokens: number };
};

type Mode = ProviderSpec["structured"];

/**
 * Any OpenAI-compatible Chat Completions API (OpenAI, Gemini, OpenRouter, Groq, xAI, DeepSeek, Mistral),
 * over plain HTTP. Uses the provider's structured output mode, and falls back once to JSON mode
 * when an endpoint rejects json_schema.
 */
export class OpenAICompatibleExtractor implements Extractor {
  constructor(
    private readonly spec: ProviderSpec,
    private readonly apiKey: string,
    private readonly model: string,
    private readonly baseUrl: string,
  ) {}

  get mode() {
    return this.spec.id;
  }

  async extract(doc: Doc): Promise<Result<ExtractionOutput, ExtractionError>> {
    const first = await this.call(doc, this.spec.structured);
    const rejectedSchema =
      !first.ok &&
      first.error.kind === "llm_http" &&
      first.error.status === 400 &&
      this.spec.structured !== "json_object";
    return rejectedSchema ? this.call(doc, "json_object") : first;
  }

  private async call(doc: Doc, mode: Mode): Promise<Result<ExtractionOutput, ExtractionError>> {
    const schema = extractionJsonSchema();
    const system =
      mode === "json_object"
        ? `${SYSTEM_PROMPT}\nReply with JSON only, matching this JSON Schema:\n${JSON.stringify(schema)}`
        : SYSTEM_PROMPT;
    const res = await postJson(
      `${this.baseUrl.replace(/\/$/, "")}/chat/completions`,
      { authorization: `Bearer ${this.apiKey}` },
      {
        model: this.model,
        // No temperature: reasoning models reject a non-default one. Determinism comes from verifying every quote.
        [this.spec.tokenParam]: MAX_OUTPUT_TOKENS,
        response_format:
          mode === "json_object"
            ? { type: "json_object" }
            : {
                type: "json_schema",
                json_schema: {
                  name: "quote_extraction",
                  schema,
                  ...(mode === "json_schema_strict" ? { strict: true } : {}),
                },
              },
        messages: [
          { role: "system", content: system },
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
