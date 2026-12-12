import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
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
  /** Address of the last page a helper landed on (for a run: /corrida/<id>). */
  let lastUrl: string;
  const paths = () => ({
    quotesDir: join(root, "data", "quotes"),
    fixturesDir: join(root, "fixtures", "extractions"),
    outDir,
  });

  beforeEach(async () => {
    outDir = await mkdtemp(join(tmpdir(), "comparador-"));
    fake = await startFakeLlm();
    server = createApp(paths(), {}, { baseUrlOverride: fake.baseUrl });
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
    lastUrl = res.url;
    let html = await res.text();
    for (let i = 0; i < 200 && isProgress(html); i++) {
      await new Promise((r) => setTimeout(r, 10));
      html = await (await fetch(lastUrl)).text();
    }
    return new Response(html, { status: res.status, headers: res.headers });
  };

  /** Approves like a browser does: reads the token from the run screen and posts it back to that run. */
  const approve = async (form: Record<string, string>, runUrl = lastUrl) => {
    const screen = await (await fetch(runUrl)).text();
    const token = /name="approval_token" value="([0-9a-f]*)"/.exec(screen)?.[1] ?? "";
    return post(new URL(runUrl).pathname, { ...form, approval_token: token });
  };
  const reportUrl = (runUrl: string) => runUrl.replace("/corrida/", "/informe/");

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
      expect(html.match(/<form method="post" action="\/"/g)).toHaveLength(2);
      expect(html).not.toContain("URL base");
      expect(html).not.toContain('name="model"');
    });

    it("sin clave: corre en modo de prueba, se detiene y se aprueba desde la pantalla sin enviar nada", async () => {
      const paused = await (await post("/", {})).text();
      expect(paused).toContain("Detenido en aprobación humana");
      expect(paused).toContain("Modelo: Modo de prueba (respuestas grabadas)");
      const done = await (await approve({ action: "approve", actor: "Revisora" })).text();
      expect(done).toContain("Aprobado por Revisora");
      expect(done).not.toContain("approval_token");
      const report = await (await fetch(reportUrl(lastUrl))).text();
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
      const res = await fetch(`${base}/`, {
        method: "POST",
        body: new URLSearchParams({ apiKey: "sk-proj-x" }),
        redirect: "follow",
      });
      expect(res.url).toMatch(/\/corrida\/[0-9T-]+-[0-9a-f]{12}$/);
      const html = await res.text();
      expect(html).toContain("Leyendo las cotizaciones");
      expect(html).toContain("GPT-5.4 mini (OpenAI)");
      expect(html).toContain('http-equiv="refresh"');
      // The same frame as the run screen: stages on the left, pending ones marked as such.
      expect(html).toContain("Etapas");
      expect(html).toContain("Pendiente");
    });

    it("las cotizaciones van al modelo a la vez, no una tras otra", async () => {
      fake.delayMs = 200;
      const started = Date.now();
      await post("/", { apiKey: "sk-proj-x" });
      // Three sequential calls would take at least 600 ms.
      expect(Date.now() - started).toBeLessThan(550);
    });
  });

  describe("con clave de API", () => {
    it("reconoce OpenAI por la clave, la comprueba, corre con el modelo por defecto y nunca la devuelve ni la guarda", async () => {
      const secret = "sk-proj-SECRET-123";
      const html = await (await post("/", { apiKey: secret })).text();
      expect(fake.calls[0]).toMatchObject({ method: "GET", path: "/models" });
      expect(fake.calls[1]?.path).toBe("/chat/completions");
      expect(fake.calls[1]?.headers.authorization).toBe(`Bearer ${secret}`);
      expect(html).toContain("GPT-5.4 mini (OpenAI)");
      expect(html).not.toContain(secret);
      const runFolder = new URL(lastUrl).pathname.split("/").pop() ?? "";
      expect(await readdir(join(outDir, runFolder))).toEqual(["informe.html", "informe.md", "trace.json"]);
      for (const file of [
        join(runFolder, "informe.html"),
        join(runFolder, "informe.md"),
        join(runFolder, "trace.json"),
        "runs.sqlite",
      ]) {
        expect((await readFile(join(outDir, file))).toString("latin1")).not.toContain(secret);
      }
    });

    it("una clave sk-ant- va a Anthropic con su modelo por defecto", async () => {
      const html = await (await post("/", { apiKey: "sk-ant-test" })).text();
      expect(fake.calls[0]?.headers["x-api-key"]).toBe("sk-ant-test");
      expect(fake.calls[1]?.path).toBe("/messages");
      expect(html).toContain("Claude Haiku 5.5 (Anthropic)");
    });

    it("una clave sin prefijo propio no se envía a ningún proveedor: pide elegirlo", async () => {
      const res = await post("/", { apiKey: "0123456789abcdef" });
      expect(res.status).toBe(400);
      expect(await res.text()).toContain("Elija de qué proveedor es la clave");
      expect(fake.calls).toHaveLength(0);
    });

    it("con el proveedor elegido en la lista, la clave va solo a ese proveedor", async () => {
      const html = await (await post("/", { apiKey: "0123456789abcdef", provider: "deepseek" })).text();
      expect(html).toContain("DeepSeek Flash (DeepSeek)");
      expect(fake.calls[1]?.body).toMatchObject({ model: "deepseek-flash", response_format: { type: "json_object" } });
    });

    it("una clave rechazada muestra un aviso claro y no arranca la corrida", async () => {
      fake.validKey = "otra";
      const res = await post("/", { apiKey: "sk-proj-mala" });
      expect(res.status).toBe(400);
      const html = await res.text();
      expect(html).toContain("OpenAI rechazó la clave de API");
      expect(html).toContain("puede correr el flujo sin clave");
      expect(html).not.toContain("sk-proj-mala");
      expect(fake.calls).toHaveLength(1);
      // The browser stays at the start address, and no run was created.
      expect(lastUrl).toBe(`${base}/`);
      expect(html).not.toContain("Corridas recientes");
    });

    it("sin saldo o con límite muestra su propio aviso", async () => {
      fake.failWith = [429];
      expect(await (await post("/", { apiKey: "gsk_x" })).text()).toContain("Groq no puede atender el pedido ahora");
    });

    it("si la cuenta no tiene el modelo por defecto, lo dice", async () => {
      fake.models = ["otro-modelo"];
      expect(await (await post("/", { apiKey: "xai-x" })).text()).toContain(
        "La clave no tiene acceso al modelo grok-4.20-0309-non-reasoning",
      );
    });

    it("si todas las extracciones fallan, explica por qué y ofrece correr sin clave", async () => {
      fake.failWith = [0, 401, 401, 401]; // key check passes, then every extraction is rejected
      const html = await (await post("/", { apiKey: "AIza-test" })).text();
      expect(html).toContain("El modelo no respondió como se esperaba");
      expect(html).toContain("el proveedor rechazó la clave de API");
      expect(html).toContain("Correr sin clave");
      expect(html).not.toContain("approval_token");
    });
  });

  describe("seguridad", () => {
    it("rechaza pedidos con un Host que no es local (DNS rebinding)", async () => {
      expect(await raw({ host: "evil.example" })).toBe(421);
      expect(await raw({ host: `localhost:${port}` })).toBe(200);
    });

    it("rechaza formularios enviados desde otro sitio (CSRF) sin arrancar nada", async () => {
      expect((await post("/", {}, { origin: "http://evil.example" })).status).toBe(403);
      expect(
        (
          await post(
            "/corrida/2026-01-01T00-00-00-000-000000000000",
            { action: "approve", actor: "x" },
            { "sec-fetch-site": "cross-site" },
          )
        ).status,
      ).toBe(403);
      expect(await (await fetch(base)).text()).not.toContain("Corridas recientes");
    });

    it("acepta el formulario propio tal como lo manda un navegador (Origin propio o null con Sec-Fetch-Site same-origin)", async () => {
      const own = await post("/", {}, { origin: `http://localhost:${port}`, "sec-fetch-site": "same-origin" });
      expect(own.status).toBe(200);
      const nullOrigin = await post("/", {}, { origin: "null", "sec-fetch-site": "same-origin" });
      expect(nullOrigin.status).toBe(200);
      expect(await nullOrigin.text()).toContain("Detenido en aprobación humana");
    });

    it("rechaza Origin null cuando el navegador dice que viene de otro sitio", async () => {
      expect((await post("/", {}, { origin: "null", "sec-fetch-site": "cross-site" })).status).toBe(403);
      expect((await post("/", {}, { origin: "null" })).status).toBe(403);
    });

    it("manda cabeceras de seguridad: sin scripts, sin iframes, sin referrer", async () => {
      const res = await fetch(base);
      expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
      expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("referrer-policy")).toBe("same-origin");
    });

    it("un formulario demasiado grande se corta con 413", async () => {
      expect((await post("/", { apiKey: "x".repeat(20_000) })).status).toBe(413);
    });

    it("un nombre con código no se acepta y el aviso dice por qué", async () => {
      await post("/", {});
      const res = await approve({ action: "approve", actor: "<script>x</script>" });
      expect(res.status).toBe(400);
      const html = await res.text();
      expect(html).toContain("El nombre tiene caracteres no permitidos");
      expect(html).not.toContain("<script>x</script>");
      expect(html).toContain("Detenido en aprobación humana");
      // Accents and apostrophes are names, not code.
      expect(await (await approve({ action: "approve", actor: "José O'Neill-Pérez" })).text()).toContain(
        "Aprobado por José O&#39;Neill-Pérez",
      );
    });

    it("un nombre vacío o de más de 60 caracteres no aprueba y explica por qué", async () => {
      await post("/", {});
      for (const [actor, notice] of [
        ["   ", "Escriba su nombre"],
        ["x".repeat(61), "El nombre puede tener hasta 60 caracteres"],
      ]) {
        const res = await approve({ action: "approve", actor: actor ?? "" });
        expect(res.status).toBe(400);
        const html = await res.text();
        expect(html).toContain(notice);
        expect(html).toContain("Detenido en aprobación humana");
      }
    });

    it("un formulario de corrida mal armado dice eso, no que la clave es larga", async () => {
      const html = await (await post("/", { apiKey: "sk-proj-abc", provider: "otro" })).text();
      expect(html).toContain("No se pudo leer el formulario");
      expect(html).not.toContain("API key");
      const long = await (await post("/", { apiKey: "k".repeat(501) })).text();
      expect(long).toContain("La clave de API es demasiado larga");
    });

    it("aprobar sin el token de la pantalla no tiene efecto", async () => {
      await post("/", {});
      const res = await post(new URL(lastUrl).pathname, {
        action: "approve",
        actor: "otro proceso",
        approval_token: "0".repeat(32),
      });
      expect(res.status).toBe(403);
      expect(await (await fetch(lastUrl)).text()).toContain("Detenido en aprobación humana");
    });

    it("una corrida sin cotizaciones leídas no se puede aprobar, ni siquiera por pedido directo", async () => {
      fake.failWith = [0, 401, 401, 401];
      await post("/", { apiKey: "AIza-test" });
      const html = await (await approve({ action: "approve", actor: "x" })).text();
      expect(html).not.toContain("Aprobado por x");
      expect(html).toContain("El modelo no respondió como se esperaba");
    });

    it("una clave con un proveedor elegido que no coincide no sale de la máquina", async () => {
      const res = await post("/", { apiKey: "sk-ant-x", provider: "openai" });
      expect(res.status).toBe(400);
      expect(await res.text()).toContain("La clave parece de Anthropic, pero eligió OpenAI");
      expect(fake.calls).toHaveLength(0);
    });
  });
  describe("una corrida por dirección", () => {
    it("dos corridas tienen direcciones distintas y aprobar una no toca la otra", async () => {
      await post("/", {});
      const first = lastUrl;
      await post("/", {});
      const second = lastUrl;
      expect(first).not.toBe(second);
      await approve({ action: "approve", actor: "Ana" }, first);
      expect(await (await fetch(first)).text()).toContain("Aprobado por Ana");
      expect(await (await fetch(second)).text()).toContain("Detenido en aprobación humana");
      expect(await (await fetch(reportUrl(second))).text()).not.toContain("APROBADO · NO ENVIADO");
    });

    it("el token de una corrida no sirve para aprobar otra", async () => {
      await post("/", {});
      const first = lastUrl;
      await post("/", {});
      const second = lastUrl;
      const tokenOfFirst = /name="approval_token" value="([0-9a-f]*)"/.exec(await (await fetch(first)).text())?.[1];
      const res = await post(new URL(second).pathname, {
        action: "approve",
        actor: "Ana",
        approval_token: tokenOfFirst ?? "",
      });
      expect(res.status).toBe(403);
      expect(await (await fetch(second)).text()).toContain("Detenido en aprobación humana");
    });

    it("el informe de cada corrida queda en SQLite y se puede leer después de reiniciar el servidor", async () => {
      await post("/", {});
      const run = lastUrl;
      await approve({ action: "reject", actor: "Luis" });
      await new Promise((r) => server.close(r));
      server = createApp(paths(), {}, { baseUrlOverride: fake.baseUrl });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      const restarted = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const reopened = await fetch(run.replace(base, restarted));
      expect(reopened.url).toBe(reportUrl(run).replace(base, restarted));
      const report = await reopened.text();
      expect(report).toContain("RECHAZADO");
      expect(report).not.toContain("BORRADOR · NO ENVIADO");
    });

    it("una corrida que no existe o una dirección mal formada dan 404", async () => {
      expect((await fetch(`${base}/corrida/2026-01-01T00-00-00-000-000000000000`)).status).toBe(404);
      expect((await fetch(`${base}/informe/../../etc`)).status).toBe(404);
      expect((await fetch(`${base}/corrida/x`)).status).toBe(404);
    });

    it("hay un tope de corridas a la vez para cuidar el costo", async () => {
      fake.delayMs = 400;
      const launch = () =>
        fetch(`${base}/`, { method: "POST", body: new URLSearchParams({ apiKey: "sk-proj-x" }), redirect: "manual" });
      expect((await launch()).status).toBe(303);
      expect((await launch()).status).toBe(303);
      expect((await launch()).status).toBe(303);
      const fourth = await launch();
      expect(fourth.status).toBe(409);
      expect(await fourth.text()).toContain("corridas en curso");
    });

    it("la pantalla inicial lista las corridas recientes, cada una con su dirección", async () => {
      await post("/", {});
      const html = await (await fetch(base)).text();
      expect(html).toContain("Corridas recientes");
      expect(html).toContain(`href="${new URL(lastUrl).pathname}"`);
      expect(html).toContain("Esperando aprobación");
    });
  });
});
