import type { Result } from "../../domain/result.js";
import type { Doc, ExtractionError } from "../../domain/types.js";
import { type ExtractionOutput, type Extractor, parseRaw } from "../extractor.js";
import { documentMessage, MAX_OUTPUT_TOKENS, SYSTEM_PROMPT } from "../prompt.js";
import { extractionJsonSchema } from "../schema.js";
import { postJson } from "./http.js";

type MessagesResponse = {
  content?: Array<{ type: string; input?: unknown }>;
  usage?: { input_tokens: number; output_tokens: number };
};

const TOOL = "record_extraction";

/**
 * Anthropic Messages API over plain HTTP. Structured output comes from a single tool the model is told to call.
 * The tool is not forced: forcing a tool conflicts with the adaptive thinking current models use by default.
 */
export class AnthropicExtractor implements Extractor {
  readonly mode = "anthropic" as const;
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly baseUrl = "https://api.anthropic.com/v1",
  ) {}

  async extract(doc: Doc): Promise<Result<ExtractionOutput, ExtractionError>> {
    const res = await postJson(
      `${this.baseUrl.replace(/\/$/, "")}/messages`,
      { "x-api-key": this.apiKey, "anthropic-version": "2023-06-01" },
      {
        model: this.model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: SYSTEM_PROMPT,
        tools: [{ name: TOOL, description: "Record the located fields.", input_schema: extractionJsonSchema() }],
        tool_choice: { type: "auto" },
        messages: [{ role: "user", content: documentMessage(doc) }],
      },
    );
    if (!res.ok) return res;
    const data = res.value as MessagesResponse;
    const call = data.content?.find((c) => c.type === "tool_use");
    if (!call) return { ok: false, error: { kind: "schema_invalid", issues: ["no tool_use block"] } };
    const raw = parseRaw(call.input);
    if (!raw.ok) return raw;
    const usage = data.usage
      ? { inputTokens: data.usage.input_tokens, outputTokens: data.usage.output_tokens, model: this.model }
      : null;
    return { ok: true, value: { raw: raw.value, usage } };
  }
}
