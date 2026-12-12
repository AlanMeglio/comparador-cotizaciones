// Shown while a run is in progress. It reloads itself every second until the run screen is ready.
import { esc, page } from "./html.js";

export function renderProgressPage(modelLabel: string, elapsedSeconds: number): string {
  const body = `<header style="padding:16px 40px;border-bottom:1px solid #d5d8d5;font-size:13px"><strong>Procura · Comparador de cotizaciones</strong></header>
<main style="max-width:720px;margin:0 auto;padding:56px 24px 72px">
  <p class="muted" style="margin:0 0 8px;font-size:13px" aria-live="polite">Van ${elapsedSeconds} s</p>
  <h1>Leyendo las cotizaciones</h1>
  <p style="margin:0 0 12px;font-size:15px;line-height:1.7;color:#2e3736">Modelo: ${esc(modelLabel)}. Las cotizaciones van al modelo a la vez y cada dato se comprueba contra su línea.</p>
  <p class="small muted" style="margin:0">Con un modelo real suele tardar unos segundos. Esta pantalla pasa sola al resultado.</p>
</main>`;
  return page("Procura · leyendo cotizaciones", body, 1);
}
