// A local stand-in for the providers' HTTP APIs (OpenAI-compatible and Anthropic). It answers with the
// recorded fixtures, so the real adapters and the key check are tested end to end without a key or network.
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { PROVIDER_LIST } from "../src/extraction/providers/registry.js";

export type FakeCall = {
  method: string;
  path: string;
  headers: IncomingMessage["headers"];
  body: Record<string, unknown>;
};

export type FakeLlm = {
  baseUrl: string;
  calls: FakeCall[];
  /** Status codes to answer before the normal response, one per request. */
  failWith: number[];
  /** Delay before answering a model call, to behave like a real model. */
  delayMs: number;
  /** Documents whose answer is broken JSON, to test that one bad answer does not stop the rest. */
  brokenJsonFor: string[];
  /** When set, any other key gets 401. */
  validKey?: string;
  /** Model ids the list endpoint returns. Defaults to every provider's default model. */
  models: string[];
  close(): Promise<void>;
};

const fixturesDir = join(import.meta.dirname, "..", "fixtures", "extractions");

export async function startFakeLlm(): Promise<FakeLlm> {
  const fake: FakeLlm = {
    baseUrl: "",
    calls: [],
    failWith: [],
    delayMs: 0,
    brokenJsonFor: [],
    models: PROVIDER_LIST.map((p) => p.defaultModel),
    close: async () => {},
  };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const text = Buffer.concat(chunks).toString("utf8");
    const body = (text ? JSON.parse(text) : {}) as Record<string, unknown>;
    fake.calls.push({ method: req.method ?? "", path: req.url ?? "", headers: req.headers, body });

    const json = (status: number, payload: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(payload));

    const key = req.headers["x-api-key"] ?? req.headers.authorization?.replace(/^Bearer /, "");
    if (fake.validKey && key !== fake.validKey) return json(401, { error: "invalid key sk-****" });
    const status = fake.failWith.shift();
    if (status) return json(status, { error: "fake failure" });

    if (req.method === "GET") return json(200, { data: fake.models.map((id) => ({ id })) });
    if (fake.delayMs > 0) await new Promise((r) => setTimeout(r, fake.delayMs));

    // In the serialized body the quotes around the file name are escaped: file=\"A.txt\".
    const docId = /file=\\"([\w-]+)\.txt/.exec(text)?.[1] ?? "";
    if (fake.brokenJsonFor.includes(docId)) return json(200, { choices: [{ message: { content: "{ not json" } }] });
    const extraction = JSON.parse(readFileSync(join(fixturesDir, `${docId}.json`), "utf8"));
    return req.url?.endsWith("/messages")
      ? json(200, {
          content: [{ type: "tool_use", name: "record_extraction", input: extraction }],
          usage: { input_tokens: 400, output_tokens: 300 },
        })
      : json(200, {
          choices: [{ message: { content: JSON.stringify(extraction) } }],
          usage: { prompt_tokens: 400, completion_tokens: 300 },
        });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  fake.baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fake.close = () => new Promise((r) => server.close(() => r()));
  return fake;
}
