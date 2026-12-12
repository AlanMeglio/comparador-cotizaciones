// Not found and server error pages, with the same look as the rest of the system.
import { esc, page } from "./html.js";

export function renderErrorPage(title: string, detail: string): string {
  const body = `<header style="padding:16px 40px;border-bottom:1px solid #d5d8d5;font-size:13px"><strong>Procura · Comparador de cotizaciones</strong></header>
<main style="max-width:720px;margin:0 auto;padding:56px 24px 72px">
  <h1>${esc(title)}</h1>
  <p style="margin:0 0 28px;font-size:15px;line-height:1.7;color:#2e3736">${esc(detail)}</p>
  <a class="btn" href="/">Volver al inicio</a>
</main>`;
  return page(title, body);
}
