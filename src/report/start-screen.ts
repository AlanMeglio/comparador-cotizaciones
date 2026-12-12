// Start screen of the local server. Running needs nothing; a real model is an optional extra.
import { esc, page } from "./html.js";

export type StartDefaults = {
  /** A real model configured in .env ("openai · model"), used when no key is typed. Never the key. */
  envModel: string | null;
  error?: string;
  /** A run already exists in this server session. */
  hasRun?: boolean;
};

const input =
  "font:15px Montserrat,Arial,sans-serif;padding:11px 12px;border:1px solid #4c5252;border-radius:3px;background:#fff;width:100%";
const label = "display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:600";

export function renderStartScreen(d: StartDefaults): string {
  const mode = d.envModel
    ? `Sin una clave nueva se usa el modelo configurado en .env: ${esc(d.envModel)}.`
    : "Sin API key corre en modo de prueba: respuestas grabadas, sin llamadas a la API y sin costo.";

  const body = `<header style="padding:16px 40px;border-bottom:1px solid #d5d8d5;font-size:13px;display:flex;justify-content:space-between;gap:12px"><strong>Procura · Comparador de cotizaciones</strong>${d.hasRun ? `<a href="/corrida">Ver la corrida actual</a>` : ""}</header>
<main style="max-width:720px;margin:0 auto;padding:56px 24px 72px">
  <p class="muted" style="margin:0 0 8px;font-size:13px">Caso ficticio: generador de al menos 1.200 kW COP · 4 cotizaciones</p>
  <h1>Compare las cotizaciones y revise las consultas</h1>
  <p style="margin:0 0 32px;font-size:15px;line-height:1.7;color:#2e3736">El flujo extrae los datos con su fuente, aplica las reglas y se detiene para que usted apruebe las consultas a los proveedores. Nada se envía.</p>
  ${d.error ? `<p class="warn" role="alert" style="margin:0 0 24px;border-left:3px solid #9a4300;padding:4px 0 4px 14px">${esc(d.error)}</p>` : ""}
  <form method="post" action="/corrida">
    <button class="btn" style="border:0;cursor:pointer;font-family:inherit">Correr el flujo</button>
    <p class="small muted" style="margin:12px 0 40px">${mode}</p>
    <details${d.error ? " open" : ""} style="border-top:1px solid #d5d8d5;padding-top:18px">
      <summary style="cursor:pointer;font-size:14px;font-weight:600">Usar un modelo real con su API key <span class="muted" style="font-weight:400">(opcional)</span></summary>
      <div style="display:grid;gap:18px;margin:20px 0 14px">
        <label style="${label}">API key
          <input type="password" name="apiKey" autocomplete="off" spellcheck="false" placeholder="sk-…" style="${input}">
        </label>
        <label style="${label}">Modelo <span class="muted" style="font-weight:400">Opcional.</span>
          <input name="model" placeholder="Por defecto: gpt-5.4-mini (OpenAI) o claude-haiku-5-5 (Anthropic)" style="${input}">
        </label>
        <label style="${label}">URL base <span class="muted" style="font-weight:400">Opcional: Azure OpenAI, OpenRouter, Ollama u otra API compatible con OpenAI. En ese caso indique el modelo.</span>
          <input name="baseUrl" placeholder="http://localhost:11434/v1" style="${input}">
        </label>
      </div>
      <p class="small muted" style="margin:0;line-height:1.6">Las claves de Anthropic (sk-ant-…) usan la API de Anthropic; cualquier otra, una API compatible con OpenAI. La clave se usa solo en este proceso local: no se guarda en disco, no se registra y no vuelve a mostrarse.</p>
      <button style="margin-top:20px;background:transparent;border:1px solid #111315;border-radius:3px;padding:12px 22px;font:600 14px Montserrat,Arial,sans-serif;cursor:pointer">Correr con este modelo</button>
    </details>
  </form>
</main>`;
  return page("Procura · comparador de cotizaciones", body);
}
