import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request, type Server } from "node:http";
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
  let port: number;
  let outDir: string;
  let fake: FakeLlm;

  beforeEach(async () => {
    outDir = await mkdtemp(join(tmpdir(), "comparador-"));
    fake = await startFakeLlm();
    server = createApp(
      { quotesDir: join(root, "data", "quotes"), fixturesDir: join(root, "fixtures", "extractions"), outDir },
      {},
      { baseUrlOverride: fake.baseUrl },
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
    base = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    await new Promise((r) => server.close(r));
    await fake.close();
    await rm(outDir, { recursive: true, force: true });
  });

  const isProgress = (html: string) => html.includes('http-equiv="refresh"');

  /** Posts a form. Like a browser on the progress page, it waits for the run screen. */
  const post = async (path: string, form: Record<string, string>, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}${path}`, {
      method: "POST",
      body: new URLSearchParams(form),
      headers,
      redirect: "follow",
    });
    let html = await res.text();
    for (let i = 0; i < 200 && isProgress(html); i++) {
      await new Promise((r) => setTimeout(r, 10));
      html = await (await fetch(`${base}/corrida`)).text();
    }
    return new Response(html, { status: res.status, headers: res.headers });
  };

  /** Approves like a browser does: reads the token from the run screen and sends it back. */
  const approve = async (form: Record<string, string>) => {
    const screen = await (await fetch(`${base}/corrida`)).text();
    const token = /name="approval_token" value="([0-9a-f]*)"/.exec(screen)?.[1] ?? "";
    return post("/aprobacion", { ...form, approval_token: token });
  };

  /** Raw request, to set headers fetch does not allow (Host). */
  const raw = (headers: Record<string, string>) =>
    new Promise<number>((resolve, reject) => {
      request({ host: "127.0.0.1", port, path: "/", headers }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      })
        .on("error", reject)
        .end();
    });

  describe("pantallas", () => {
    it("la pantalla inicial corre sin clave y solo pide la clave de API como opción", async () => {
      const html = await (await fetch(base)).text();
      // Two equal choices, each with its own button.
      expect(html).toContain("Sin clave de API");
      expect(html).toContain("Correr sin clave");
      expect(html).toContain("Con su clave de API");
      expect(html).toContain("Correr con mi clave");
      expect(html.match(/<form method="post" action="\/corrida"/g)).toHaveLength(2);
      expect(html).not.toContain("URL base");
      expect(html).not.toContain('name="model"');
    });

    it("sin clave: corre en modo de prueba, se detiene y se aprueba desde la pantalla sin enviar nada", async () => {
      const paused = await (await post("/corrida", {})).text();
      expect(paused).toContain("Detenido en aprobación humana");
      expect(paused).toContain("Modelo: Modo de prueba (respuestas grabadas)");
      const done = await (await approve({ action: "approve", actor: "Revisora" })).text();
      expect(done).toContain("Aprobado por Revisora");
      expect(done).not.toContain('action="/aprobacion"');
      const report = await (await fetch(`${base}/informe.html`)).text();
      expect(report).toContain("APROBADO · NO ENVIADO");
      expect(fake.calls).toHaveLength(0);
    });

    it("una ruta que no existe muestra una página de error con salida al inicio", async () => {
      const res = await fetch(`${base}/nada`);
      expect(res.status).toBe(404);
      const html = await res.text();
      expect(html).toContain("Esta página no existe");
      expect(html).toContain('href="/"');
    });

    it("mientras corre muestra una pantalla de progreso que se actualiza sola", async () => {
      fake.delayMs = 300;
      const res = await fetch(`${base}/corrida`, {
        method: "POST",
        body: new URLSearchParams({ apiKey: "sk-proj-x" }),
        redirect: "follow",
      });
      const html = await res.text();
      expect(html).toContain("Leyendo las cotizaciones");
      expect(html).toContain("GPT-5.4 mini (OpenAI)");
      expect(html).toContain('http-equiv="refresh"');
      const second = await fetch(`${base}/corrida`, { method: "POST", body: new URLSearchParams({}) });
      expect(second.status).toBe(409);
    });

    it("las cotizaciones van al modelo a la vez, no una tras otra", async () => {
      fake.delayMs = 200;
      const started = Date.now();
      await post("/corrida", { apiKey: "sk-proj-x" });
      // Three sequential calls would take at least 600 ms.
      expect(Date.now() - started).toBeLessThan(550);
    });
  });

  describe("con clave de API", () => {
    it("reconoce OpenAI por la clave, la comprueba, corre con el modelo por defecto y nunca la devuelve ni la guarda", async () => {
      const secret = "sk-proj-SECRET-123";
      const html = await (await post("/corrida", { apiKey: secret })).text();
      expect(fake.calls[0]).toMatchObject({ method: "GET", path: "/models" });
      expect(fake.calls[1]?.path).toBe("/chat/completions");
      expect(fake.calls[1]?.headers.authorization).toBe(`Bearer ${secret}`);
      expect(html).toContain("GPT-5.4 mini (OpenAI)");
      expect(html).not.toContain(secret);
      for (const file of ["informe.html", "informe.md", "trace.json", "runs.sqlite"]) {
        expect((await readFile(join(outDir, file))).toString("latin1")).not.toContain(secret);
      }
    });

    it("una clave sk-ant- va a Anthropic con su modelo por defecto", async () => {
      const html = await (await post("/corrida", { apiKey: "sk-ant-test" })).text();
      expect(fake.calls[0]?.headers["x-api-key"]).toBe("sk-ant-test");
      expect(fake.calls[1]?.path).toBe("/messages");
      expect(html).toContain("Claude Haiku 5.5 (Anthropic)");
    });

    it("una clave sin prefijo propio no se envía a ningún proveedor: pide elegirlo", async () => {
      const res = await post("/corrida", { apiKey: "0123456789abcdef" });
      expect(res.status).toBe(400);
      expect(await res.text()).toContain("Elija de qué proveedor es la clave");
      expect(fake.calls).toHaveLength(0);
    });

    it("con el proveedor elegido en la lista, la clave va solo a ese proveedor", async () => {
      const html = await (await post("/corrida", { apiKey: "0123456789abcdef", provider: "deepseek" })).text();
      expect(html).toContain("DeepSeek Flash (DeepSeek)");
      expect(fake.calls[1]?.body).toMatchObject({ model: "deepseek-flash", response_format: { type: "json_object" } });
    });

    it("una clave rechazada muestra un aviso claro y no arranca la corrida", async () => {
      fake.validKey = "otra";
      const res = await post("/corrida", { apiKey: "sk-proj-mala" });
      expect(res.status).toBe(400);
      const html = await res.text();
      expect(html).toContain("OpenAI rechazó la clave de API");
      expect(html).toContain("puede correr el flujo sin clave");
      expect(html).not.toContain("sk-proj-mala");
      expect(fake.calls).toHaveLength(1);
      expect((await fetch(`${base}/corrida`, { redirect: "manual" })).status).toBe(303);
    });

    it("sin saldo o con límite muestra su propio aviso", async () => {
      fake.failWith = [429];
      expect(await (await post("/corrida", { apiKey: "gsk_x" })).text()).toContain(
        "Groq no puede atender el pedido ahora",
      );
    });

    it("si la cuenta no tiene el modelo por defecto, lo dice", async () => {
      fake.models = ["otro-modelo"];
      expect(await (await post("/corrida", { apiKey: "xai-x" })).text()).toContain(
        "La clave no tiene acceso al modelo grok-4.20-0309-non-reasoning",
      );
    });

    it("si todas las extracciones fallan, explica por qué y ofrece correr sin clave", async () => {
      fake.failWith = [0, 401, 401, 401]; // key check passes, then every extraction is rejected
      const html = await (await post("/corrida", { apiKey: "AIza-test" })).text();
      expect(html).toContain("El modelo no respondió como se esperaba");
      expect(html).toContain("el proveedor rechazó la clave de API");
      expect(html).toContain("Correr sin clave");
      expect(html).not.toContain('action="/aprobacion"');
    });
  });

  describe("seguridad", () => {
    it("rechaza pedidos con un Host que no es local (DNS rebinding)", async () => {
      expect(await raw({ host: "evil.example" })).toBe(421);
      expect(await raw({ host: `localhost:${port}` })).toBe(200);
    });

    it("rechaza formularios enviados desde otro sitio (CSRF) sin arrancar nada", async () => {
      expect((await post("/corrida", {}, { origin: "http://evil.example" })).status).toBe(403);
      expect(
        (await post("/aprobacion", { action: "approve", actor: "x" }, { "sec-fetch-site": "cross-site" })).status,
      ).toBe(403);
      expect((await fetch(`${base}/corrida`, { redirect: "manual" })).status).toBe(303);
    });

    it("acepta el formulario propio tal como lo manda un navegador (Origin propio o null con Sec-Fetch-Site same-origin)", async () => {
      const own = await post("/corrida", {}, { origin: `http://localhost:${port}`, "sec-fetch-site": "same-origin" });
      expect(own.status).toBe(200);
      const nullOrigin = await post("/corrida", {}, { origin: "null", "sec-fetch-site": "same-origin" });
      expect(nullOrigin.status).toBe(200);
      expect(await nullOrigin.text()).toContain("Detenido en aprobación humana");
    });

    it("rechaza Origin null cuando el navegador dice que viene de otro sitio", async () => {
      expect((await post("/corrida", {}, { origin: "null", "sec-fetch-site": "cross-site" })).status).toBe(403);
      expect((await post("/corrida", {}, { origin: "null" })).status).toBe(403);
    });

    it("manda cabeceras de seguridad: sin scripts, sin iframes, sin referrer", async () => {
      const res = await fetch(base);
      expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
      expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("referrer-policy")).toBe("same-origin");
    });

    it("un formulario demasiado grande se corta con 413", async () => {
      expect((await post("/corrida", { apiKey: "x".repeat(20_000) })).status).toBe(413);
    });

    it("el nombre de quien aprueba se escapa: no se puede inyectar HTML", async () => {
      await post("/corrida", {});
      const html = await (await approve({ action: "approve", actor: "<script>x</script>" })).text();
      expect(html).not.toContain("<script>x</script>");
      expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
    });

    it("un nombre vacío o de más de 60 caracteres no aprueba y explica por qué", async () => {
      await post("/corrida", {});
      for (const actor of ["   ", "x".repeat(61)]) {
        const res = await approve({ action: "approve", actor });
        expect(res.status).toBe(400);
        const html = await res.text();
        expect(html).toContain("Escriba su nombre");
        expect(html).toContain("Detenido en aprobación humana");
      }
    });

    it("un formulario de corrida mal armado dice eso, no que la clave es larga", async () => {
      const html = await (await post("/corrida", { apiKey: "sk-proj-abc", provider: "otro" })).text();
      expect(html).toContain("No se pudo leer el formulario");
      expect(html).not.toContain("API key");
      const long = await (await post("/corrida", { apiKey: "k".repeat(501) })).text();
      expect(long).toContain("La clave de API es demasiado larga");
    });

    it("aprobar sin el token de la pantalla no tiene efecto", async () => {
      await post("/corrida", {});
      const res = await post("/aprobacion", {
        action: "approve",
        actor: "otro proceso",
        approval_token: "0".repeat(32),
      });
      expect(res.status).toBe(403);
      expect(await (await fetch(`${base}/corrida`)).text()).toContain("Detenido en aprobación humana");
    });

    it("una corrida sin cotizaciones leídas no se puede aprobar, ni siquiera por pedido directo", async () => {
      fake.failWith = [0, 401, 401, 401];
      await post("/corrida", { apiKey: "AIza-test" });
      const html = await (await approve({ action: "approve", actor: "x" })).text();
      expect(html).not.toContain("Aprobado por x");
      expect(html).toContain("El modelo no respondió como se esperaba");
    });

    it("una clave con un proveedor elegido que no coincide no sale de la máquina", async () => {
      const res = await post("/corrida", { apiKey: "sk-ant-x", provider: "openai" });
      expect(res.status).toBe(400);
      expect(await res.text()).toContain("La clave parece de Anthropic, pero eligió OpenAI");
      expect(fake.calls).toHaveLength(0);
    });
  });
});
