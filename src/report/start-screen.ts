// Start screen of the local server: two equal choices, run without a key or with your own API key.
import { PROVIDER_LIST } from "../extraction/providers/registry.js";
import { esc, page } from "./html.js";
import type { Notice } from "./messages.js";

export type StartDefaults = {
  /** A real model configured in .env ("OpenAI · model"), used by the no-key card. Never the key. */
  envModel: string | null;
  /** About the API key: shown inside the key card. */
  keyNotice?: Notice;
  /** About the setup (.env): shown at the top. */
  pageNotice?: Notice;
  /** Runs of this server session, newest first. Each one has its own address. */
  recent?: RecentRun[];
};

export type RecentRun = { id: string; when: string; model: string; status: string };

const PROVIDER_NAMES = PROVIDER_LIST.map((p) => p.label).join(", ");

const card =
  "flex:1 1 340px;min-width:0;border:1px solid #c9ceca;border-radius:6px;padding:28px;display:flex;flex-direction:column";
const field =
  "font:15px Montserrat,Arial,sans-serif;padding:11px 12px;border:1px solid #4c5252;border-radius:3px;background:#fff;width:100%";
const label = "display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:600";
const button = "border:0;cursor:pointer;font-family:inherit;align-self:flex-start";

/** Same two facts on both cards, so the choice can be compared at a glance. */
function facts(time: string, cost: string): string {
  const row = (k: string, v: string) =>
    `<div style="display:flex;justify-content:space-between;gap:16px;padding:10px 0;border-top:1px solid #d5d8d5"><dt class="muted" style="font-size:13px">${k}</dt><dd style="margin:0;font-size:13px;font-weight:600;text-align:right">${v}</dd></div>`;
  return `<dl style="margin:0 0 24px;border-bottom:1px solid #d5d8d5">${row("Tiempo", time)}${row("Costo", cost)}</dl>`;
}

function notice(n: Notice | undefined, margin: string): string {
  return n
    ? `<div role="alert" style="border-left:3px solid #9a4300;padding:4px 0 4px 14px;margin:${margin}">
  <p class="warn" style="margin:0 0 6px;font-size:14px">${esc(n.title)}</p>
  <p style="margin:0;font-size:13px;line-height:1.6;color:#2e3736">${esc(n.detail)}</p>
</div>`
    : "";
}

function recentList(runs: RecentRun[]): string {
  if (!runs.length) return "";
  const rows = runs
    .map(
      (
        r,
      ) => `<li style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px 16px;padding:12px 0;border-top:1px solid #d5d8d5;font-size:14px">
  <a href="/corrida/${esc(r.id)}" style="font-weight:600">Corrida del ${esc(r.when)}</a>
  <span class="muted" style="font-size:13px">${esc(r.model)} · ${esc(r.status)}</span>
</li>`,
    )
    .join("");
  return `<section style="margin-top:48px">
  <h2 style="margin:0 0 12px;font-size:16px">Corridas recientes</h2>
  <ul style="list-style:none;margin:0;padding:0;border-bottom:1px solid #d5d8d5">${rows}</ul>
</section>`;
}

export function renderStartScreen(d: StartDefaults): string {
  const noKeyText = d.envModel
    ? `Usa el modelo configurado en .env: ${esc(d.envModel)}.`
    : "Corre con respuestas grabadas del modelo. No llama a ninguna API: sirve para ver el flujo completo y las reglas.";

  const body = `<header style="padding:16px 40px;border-bottom:1px solid #d5d8d5;font-size:13px;display:flex;justify-content:space-between;gap:12px"><strong>Procura · Comparador de cotizaciones</strong></header>
<main style="max-width:960px;margin:0 auto;padding:56px 24px 72px">
  <p class="muted" style="margin:0 0 8px;font-size:13px">Caso ficticio: generador de al menos 1.200 kW COP · 4 cotizaciones</p>
  <h1>Compare las cotizaciones y revise las consultas</h1>
  <p style="margin:0 0 36px;font-size:15px;line-height:1.7;color:#2e3736;max-width:680px">El flujo extrae los datos con su fuente, aplica las reglas y se detiene para que usted apruebe las consultas a los proveedores. Nada se envía.</p>
  ${notice(d.pageNotice, "0 0 32px")}
  <div style="display:flex;flex-wrap:wrap;gap:24px;align-items:stretch">
    <form method="post" action="/" style="${card}">
      <h2 style="margin:0 0 10px;font-size:20px">Sin clave de API</h2>
      <p style="margin:0 0 20px;font-size:14px;line-height:1.7;color:#2e3736">${noKeyText}</p>
      <div style="flex:1">${facts("Menos de un segundo", d.envModel ? "Según el modelo" : "USD 0")}</div>
      <button class="btn" style="${button}">Correr sin clave</button>
    </form>
    <form method="post" action="/" style="${card}">
      <h2 style="margin:0 0 10px;font-size:20px">Con su clave de API</h2>
      <p style="margin:0 0 20px;font-size:14px;line-height:1.7;color:#2e3736">Prueba la extracción con un modelo real. Sirve una clave de ${esc(PROVIDER_NAMES)}.</p>
      ${facts("Unos segundos", "Centavos de dólar")}
      ${notice(d.keyNotice, "0 0 20px")}
      <label style="${label}">Clave de API
        <input type="password" name="apiKey" required autocomplete="off" spellcheck="false" style="${field}">
      </label>
      <label style="${label};margin-top:14px">Proveedor
        <select name="provider" style="${field};padding:10px 12px">
          <option value="">Reconocerlo por la clave</option>
          ${PROVIDER_LIST.map((p) => `<option value="${p.id}">${esc(p.label)}</option>`).join("")}
        </select>
      </label>
      <p class="small muted" style="margin:12px 0 22px;line-height:1.6">Para DeepSeek y Mistral, elíjalo en la lista. La clave se comprueba sin gastar tokens, solo se envía a ese proveedor y no se guarda.</p>
      <button class="btn" style="${button}">Correr con mi clave</button>
    </form>
  </div>
  ${recentList(d.recent ?? [])}
</main>`;
  return page("Procura · comparador de cotizaciones", body);
}
