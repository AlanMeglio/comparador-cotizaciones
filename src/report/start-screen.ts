// Start screen of the local server: choose the model, paste a key and run the flow.
import { esc, page } from "./html.js";

export type StartDefaults = {
  provider: "mock" | "openai" | "anthropic";
  model: string;
  baseUrl: string;
  /** A key exists in .env: the field can stay empty. The key itself is never rendered. */
  hasEnvKey: boolean;
  error?: string;
  /** A run already exists in this server session. */
  hasRun?: boolean;
};

const PROVIDERS = [
  {
    value: "mock",
    label: "Sin clave (modo mock)",
    hint: "Respuestas grabadas. No llama a ninguna API y cuesta USD 0.",
  },
  { value: "openai", label: "OpenAI o compatible", hint: "OpenAI, Azure OpenAI, OpenRouter, Ollama…" },
  { value: "anthropic", label: "Anthropic", hint: "API Messages de Anthropic." },
] as const;

const input =
  "font:15px Montserrat,Arial,sans-serif;padding:11px 12px;border:1px solid #4c5252;border-radius:3px;background:#fff;width:100%";
const label = "display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:600";

export function renderStartScreen(d: StartDefaults): string {
  const options = PROVIDERS.map(
    (
      p,
    ) => `<label style="display:grid;grid-template-columns:20px 1fr;gap:10px;padding:14px 0;border-bottom:1px solid #d5d8d5;cursor:pointer">
  <input type="radio" name="provider" value="${p.value}"${p.value === d.provider ? " checked" : ""} style="margin-top:3px;accent-color:#ff6b00">
  <span><strong style="font-size:15px">${esc(p.label)}</strong><span class="muted" style="display:block;font-size:13px;margin-top:2px">${esc(p.hint)}</span></span>
</label>`,
  ).join("");

  const body = `<header style="padding:16px 40px;border-bottom:1px solid #d5d8d5;font-size:13px;display:flex;justify-content:space-between;gap:12px"><strong>Procura · Comparador de cotizaciones</strong>${d.hasRun ? `<a href="/corrida">Ver la corrida actual</a>` : ""}</header>
<main style="max-width:720px;margin:0 auto;padding:48px 24px 72px">
  <p class="muted" style="margin:0 0 8px;font-size:13px">Caso ficticio: generador de al menos 1.200 kW COP · 4 cotizaciones</p>
  <h1>Elija el proveedor y corra el flujo</h1>
  <p style="margin:0 0 32px;font-size:15px;line-height:1.7;color:#2e3736">El flujo extrae los datos con su fuente, aplica las reglas y se detiene para que usted apruebe las consultas a los proveedores. Nada se envía.</p>
  ${d.error ? `<p class="warn" role="alert" style="margin:0 0 24px;border-left:3px solid #9a4300;padding:4px 0 4px 14px">${esc(d.error)}</p>` : ""}
  <style>form:has(input[value="mock"]:checked) .live{display:none}</style>
  <form method="post" action="/corrida">
    <fieldset style="border:0;padding:0;margin:0 0 28px">
      <legend style="font-size:13px;font-weight:600;margin-bottom:4px">Proveedor</legend>
      ${options}
    </fieldset>
    <div class="live">
    <div style="display:grid;gap:18px;margin-bottom:12px">
      <label style="${label}">API key
        <input type="password" name="apiKey" autocomplete="off" spellcheck="false" placeholder="${d.hasEnvKey ? "Se usa la de .env si la deja vacía" : "sk-…"}" style="${input}">
      </label>
      <label style="${label}">Modelo
        <input name="model" value="${esc(d.model)}" placeholder="Nombre del modelo del proveedor" style="${input}">
      </label>
      <label style="${label}">URL base <span class="muted" style="font-weight:400">Opcional. Solo para endpoints compatibles con OpenAI que no sean api.openai.com.</span>
        <input name="baseUrl" value="${esc(d.baseUrl)}" placeholder="http://localhost:11434/v1" style="${input}">
      </label>
    </div>
    <p class="small muted" style="margin:0 0 28px;line-height:1.6">La clave se usa solo en este proceso local, mientras dure la sesión. No se guarda en disco, no se registra en los logs y no vuelve a mostrarse.</p>
    </div>
    <button class="btn" style="border:0;cursor:pointer;font-family:inherit">Correr el flujo</button>
  </form>
</main>`;
  return page("Procura · nueva corrida", body);
}
