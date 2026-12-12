import { describe, expect, it } from "vitest";
import { loadConfig, providerForKey } from "../src/infra/env.js";

describe("configuración del modelo", () => {
  it("sin nada configurado corre en modo mock", () => {
    expect(loadConfig({})).toEqual({ ok: true, value: { provider: "mock" } });
  });

  it("con clave y sin modelo usa el modelo por defecto de cada proveedor", () => {
    const openai = loadConfig({ LLM_PROVIDER: "openai", LLM_API_KEY: "sk-x" });
    expect(openai).toMatchObject({ ok: true, value: { model: "gpt-5.4-mini", prices: { inputPerMTok: 0.75 } } });
    const anthropic = loadConfig({ LLM_PROVIDER: "anthropic", LLM_API_KEY: "sk-ant-x" });
    expect(anthropic).toMatchObject({ ok: true, value: { model: "claude-haiku-5-5", prices: null } });
  });

  it("el modelo indicado reemplaza al de por defecto", () => {
    expect(loadConfig({ LLM_PROVIDER: "openai", LLM_API_KEY: "k", LLM_MODEL: "otro" })).toMatchObject({
      ok: true,
      value: { model: "otro", prices: null },
    });
  });

  it("el proveedor se deduce de la clave", () => {
    expect(providerForKey("sk-ant-abc")).toBe("anthropic");
    expect(providerForKey("sk-proj-abc")).toBe("openai");
  });
});
