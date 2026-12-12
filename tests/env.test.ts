import { describe, expect, it } from "vitest";
import { PROVIDERS, providerForKey } from "../src/extraction/providers/registry.js";
import { loadConfig } from "../src/infra/env.js";

describe("configuración del modelo", () => {
  it("sin nada configurado corre en modo de prueba", () => {
    expect(loadConfig({})).toEqual({ ok: true, value: { provider: "mock" } });
  });

  it("con clave y sin modelo usa el modelo por defecto y la URL de cada proveedor", () => {
    expect(loadConfig({ LLM_PROVIDER: "openai", LLM_API_KEY: "k" })).toMatchObject({
      ok: true,
      value: { model: "gpt-5.4-mini", baseUrl: "https://api.openai.com/v1", prices: { inputPerMTok: 0.75 } },
    });
    expect(loadConfig({ LLM_PROVIDER: "gemini", LLM_API_KEY: "k" })).toMatchObject({
      ok: true,
      value: { model: "gemini-3.5-flash-lite", prices: { inputPerMTok: 0.3, outputPerMTok: 2.5 } },
    });
  });

  it("un proveedor desconocido en .env es un error claro", () => {
    expect(loadConfig({ LLM_PROVIDER: "otro", LLM_API_KEY: "k" })).toMatchObject({ ok: false });
  });
});

describe("reconocer el proveedor por la clave", () => {
  it("los prefijos inequívocos apuntan a un solo proveedor", () => {
    expect(providerForKey("sk-ant-api03-x")).toBe(PROVIDERS.anthropic);
    expect(providerForKey("sk-proj-x")).toBe(PROVIDERS.openai);
    expect(providerForKey("AIzaSyx")).toBe(PROVIDERS.gemini);
    expect(providerForKey("sk-or-v1-x")).toBe(PROVIDERS.openrouter);
    expect(providerForKey("gsk_x")).toBe(PROVIDERS.groq);
    expect(providerForKey("xai-x")).toBe(PROVIDERS.xai);
  });

  it("una clave sin prefijo propio no se adivina: se pregunta", () => {
    expect(providerForKey("sk-0123456789abcdef0123456789abcdef")).toBeNull();
    expect(providerForKey("abcDEF123")).toBeNull();
  });
});
