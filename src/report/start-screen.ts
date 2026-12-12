// Start screen of the local server. Running needs nothing; an API key is an optional extra.

import { PROVIDER_LIST } from "../extraction/providers/registry.js";
import { esc, page } from "./html.js";
import type { Notice } from "./messages.js";

export type StartDefaults = {
  /** A real model configured in .env ("OpenAI · model"), used when no key is typed. Never the key. */
  envModel: string | null;
  /** About the API key: shown next to the key field. */
  keyNotice?: Notice;
  /** About the setup (.env): shown at the top. */
  pageNotice?: Notice;
  /** A run already exists in this server session. */
  hasRun?: boolean;
};

const PROVIDER_NAMES = PROVIDER_LIST.map((p) => p.label).join(", ");

export function renderStartScreen(d: StartDefaults): string {
  const mode = d.envModel
    ? `Sin una clave nueva se usa el modelo configurado en .env: ${esc(d.envModel)}.`
    : "Sin API key corre en modo de prueba: respuestas grabadas, sin llamadas a la API y sin costo.";

  const box = (n: Notice | undefined, margin: string) =>
    n
      ? `<div role="alert" style="border-left:3px solid #9a4300;padding:4px 0 4px 16px;margin:${margin}">
  <p class="warn" style="margin:0 0 6px;font-size:15px">${esc(n.title)}</p>
  <p style="margin:0;font-size:14px;line-height:1.6;color:#2e3736">${esc(n.detail)}</p>
</div>`
      : "";

  const body = `<header style="padding:16px 40px;border-bottom:1px solid #d5d8d5;font-size:13px;display:flex;justify-content:space-between;gap:12px"><strong>Procura · Comparador de cotizaciones</strong>${d.hasRun ? `<a href="/corrida">Ver la corrida actual</a>` : ""}</header>
<main style="max-width:720px;margin:0 auto;padding:56px 24px 72px">
  <p class="muted" style="margin:0 0 8px;font-size:13px">Caso ficticio: generador de al menos 1.200 kW COP · 4 cotizaciones</p>
  <h1>Compare las cotizaciones y revise las consultas</h1>
  <p style="margin:0 0 32px;font-size:15px;line-height:1.7;color:#2e3736">El flujo extrae los datos con su fuente, aplica las reglas y se detiene para que usted apruebe las consultas a los proveedores. Nada se envía.</p>
  ${box(d.pageNotice, "0 0 32px")}
  <form method="post" action="/corrida">
    <button class="btn" style="border:0;cursor:pointer;font-family:inherit">Correr el flujo</button>
    <p class="small muted" style="margin:12px 0 40px">${mode}</p>
  </form>
  <details${d.keyNotice ? " open" : ""} style="border-top:1px solid #d5d8d5;padding-top:18px">
    <summary style="cursor:pointer;font-size:14px;font-weight:600">Probar con un modelo real <span class="muted" style="font-weight:400">(opcional)</span></summary>
    <form method="post" action="/corrida" style="margin:20px 0 0">
      ${box(d.keyNotice, "0 0 20px")}
      <label style="display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:600">API key
        <input type="password" name="apiKey" required autocomplete="off" spellcheck="false" style="font:15px Montserrat,Arial,sans-serif;padding:11px 12px;border:1px solid #4c5252;border-radius:3px;background:#fff;width:100%">
      </label>
      <label style="display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:600;margin-top:16px">Proveedor
        <select name="provider" style="font:15px Montserrat,Arial,sans-serif;padding:10px 12px;border:1px solid #4c5252;border-radius:3px;background:#fff;width:100%">
          <option value="">Reconocerlo por la clave</option>
          ${PROVIDER_LIST.map((p) => `<option value="${p.id}">${esc(p.label)}</option>`).join("")}
        </select>
      </label>
      <p class="small muted" style="margin:10px 0 20px;line-height:1.6">Sirve una clave de ${esc(PROVIDER_NAMES)}. El sistema reconoce el proveedor por la clave (para DeepSeek y Mistral, elíjalo en la lista), la comprueba sin gastar tokens y usa un modelo chico y barato. La clave solo se envía a ese proveedor y queda en este proceso local: no se guarda en disco ni se registra.</p>
      <button style="background:transparent;border:1px solid #111315;border-radius:3px;padding:12px 22px;font:600 14px Montserrat,Arial,sans-serif;cursor:pointer">Correr con mi clave</button>
    </form>
  </details>
</main>`;
  return page("Procura · comparador de cotizaciones", body);
}
