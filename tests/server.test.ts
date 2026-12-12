import { mkdtemp, rm } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app/server.js";
import { type FakeLlm, startFakeLlm } from "./fake-llm.js";

const root = join(import.meta.dirname, "..");

describe("servidor web local", () => {
  let server: Server;
  let base: string;
  let outDir: string;
  let fake: FakeLlm;

  beforeEach(async () => {
    outDir = await mkdtemp(join(tmpdir(), "comparador-"));
    fake = await startFakeLlm();
    server = createApp(
      { quotesDir: join(root, "data", "quotes"), fixturesDir: join(root, "fixtures", "extractions"), outDir },
      {},
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise((r) => server.close(r));
    await fake.close();
    await rm(outDir, { recursive: true, force: true });
  });

  const post = (path: string, form: Record<string, string>) =>
    fetch(`${base}${path}`, { method: "POST", body: new URLSearchParams(form), redirect: "follow" });

  it("la pantalla inicial pide modelo y clave", async () => {
    const html = await (await fetch(base)).text();
    expect(html).toContain("Elija el proveedor y corra el flujo");
    expect(html).toContain('type="password" name="apiKey"');
  });

  it("modo mock: corre, se detiene y se aprueba desde la pantalla sin enviar nada", async () => {
    const paused = await (await post("/corrida", { provider: "mock" })).text();
    expect(paused).toContain("Detenido en aprobación humana");
    expect(paused).toContain("Modo mock: sin llamadas a la API");
    const done = await (await post("/aprobacion", { action: "approve", actor: "Revisora" })).text();
    expect(done).toContain("Aprobado por Revisora");
    expect(done).not.toContain('action="/aprobacion"');
    const report = await (await fetch(`${base}/informe.html`)).text();
    expect(report).toContain("APROBADO · NO ENVIADO");
  });

  it("con clave real: la clave del formulario se usa pero nunca vuelve en la respuesta", async () => {
    const secret = "sk-test-SECRET-123";
    const html = await (
      await post("/corrida", { provider: "openai", apiKey: secret, model: "test-model", baseUrl: fake.baseUrl })
    ).text();
    expect(fake.calls[0]?.headers.authorization).toBe(`Bearer ${secret}`);
    expect(html).toContain("openai · test-model");
    expect(html).not.toContain(secret);
  });

  it("sin clave para un proveedor real, vuelve a la pantalla inicial con el error", async () => {
    const res = await post("/corrida", { provider: "anthropic", model: "x" });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("necesita LLM_API_KEY");
  });
});
