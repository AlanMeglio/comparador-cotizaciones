// A local stand-in for the OpenAI and Anthropic HTTP APIs. It answers with the recorded fixtures,
// so the real adapters are tested end to end without a key or network access.
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

export type FakeCall = { path: string; headers: IncomingMessage["headers"]; body: Record<string, unknown> };

export type FakeLlm = {
  baseUrl: string;
  calls: FakeCall[];
  /** Status codes to answer before the normal response, one per request. */
  failWith: number[];
  close(): Promise<void>;
};

const fixturesDir = join(import.meta.dirname, "..", "fixtures", "extractions");

export async function startFakeLlm(): Promise<FakeLlm> {
  const fake: FakeLlm = { baseUrl: "", calls: [], failWith: [], close: async () => {} };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
    fake.calls.push({ path: req.url ?? "", headers: req.headers, body });

    const status = fake.failWith.shift();
    if (status) {
      res.writeHead(status, { "content-type": "application/json" }).end('{"error":"fake failure"}');
      return;
    }
    // In the serialized body the quotes around the file name are escaped: file=\"A.txt\".
    const docId = /file=\\"([\w-]+)\.txt/.exec(JSON.stringify(body))?.[1] ?? "";
    const extraction = JSON.parse(readFileSync(join(fixturesDir, `${docId}.json`), "utf8"));
    const payload = req.url?.endsWith("/messages")
      ? {
          content: [{ type: "tool_use", name: "record_extraction", input: extraction }],
          usage: { input_tokens: 400, output_tokens: 300 },
        }
      : {
          choices: [{ message: { content: JSON.stringify(extraction) } }],
          usage: { prompt_tokens: 400, completion_tokens: 300 },
        };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(payload));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  fake.baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fake.close = () => new Promise((r) => server.close(() => r()));
  return fake;
}
