// The comparison report: informe.html for people, informe.md for the repo or an email.

import { type CostSummary, costSummary, tokensText, usdText } from "../app/cost.js";
import { money, type QuoteAnalysis, usd } from "../domain/analyze.js";
import { FIELD_LABELS } from "../domain/rules/missing.js";
import type { PowerRequirement } from "../domain/rules/power.js";
import type { Field, Power } from "../domain/types.js";
import type { RunState } from "../graph/graph.js";
import { decisionMeta, esc, ORIGIN_LABEL, page } from "./html.js";
import type { Inquiry } from "./inquiry.js";

const fieldText = <T>(f: Field<T>, show: (v: T) => string): string =>
  f.status === "found" ? show(f.value) : "No indicada";
const powerText = (p: Power) => `${p.value.toLocaleString("es-VE")} ${p.unit} ${p.rating}`;

/** One label per draft state, shared by the HTML and Markdown reports. Nothing is ever sent. */
const INQUIRY_STAMP: Record<Inquiry["status"], string> = {
  draft: "BORRADOR · NO ENVIADO",
  approved_not_sent: "APROBADO · NO ENVIADO",
  rejected: "RECHAZADO",
};

function resultText(i: QuoteAnalysis): { text: string; cls: string } {
  const lacksWarranty = i.quote.warrantyMonths.status !== "found";
  switch (i.power.kind) {
    case "meets":
      return lacksWarranty ? { text: "Cumple, falta garantía", cls: "warn" } : { text: "Cumple", cls: "okc" };
    case "below_minimum":
      return { text: "No cumple la potencia", cls: "warn" };
    case "not_comparable":
      return { text: "No comparable", cls: "warn" };
    case "unknown":
      return { text: "Sin potencia indicada", cls: "warn" };
  }
}

export function headline(s: RunState): string {
  const rec = s.analysis.recommendation;
  const notComparable = s.analysis.items.filter((i) => i.power.kind === "not_comparable").map((i) => i.quote.docId);
  const first = rec ? `${rec} cumple y es la más barata entre las comparables.` : "Ninguna oferta cumple todavía.";
  const second = notComparable.length > 0 ? ` ${notComparable.join(" y ")} todavía no se puede comparar.` : "";
  return first + second;
}

/** Fields that no offer gives: reported once instead of per row. */
function missingInAll(s: RunState): string[] {
  const items = s.analysis.items;
  return (Object.keys(FIELD_LABELS) as Array<keyof typeof FIELD_LABELS>)
    .filter((f) => items.length > 0 && items.every((i) => i.missing.some((m) => m.field === f)))
    .map((f) => FIELD_LABELS[f].toLowerCase());
}

export type ReportMeta = { generatedAt: string; requirement: PowerRequirement; cost?: CostSummary };

const MOCK_COST = costSummary({ provider: "mock" }, []);

function costHtml(c: CostSummary): string {
  const rows = [...c.lines, c.total]
    .map(
      (l) =>
        `<tr${l.docId === "Total" ? ' style="font-weight:700"' : ""}><td>${esc(l.docId)}</td><td>${esc(tokensText(l.inputTokens))}</td><td>${esc(tokensText(l.outputTokens))}</td><td>${esc(usdText(l.usd))}</td></tr>`,
    )
    .join("");
  const table = c.lines.length
    ? `<div style="overflow-x:auto;margin-bottom:10px"><table style="min-width:420px"><thead><tr><th>Cotización</th><th>Tokens de entrada</th><th>Tokens de salida</th><th>Costo</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : "";
  return `<h2>Costo</h2>${table}<p class="small muted" style="margin:0 0 48px;line-height:1.6">${esc(c.priceNote)} A2 no se envió al modelo por ser un duplicado.</p>`;
}

export const requirementText = (r: PowerRequirement): string =>
  `al menos ${r.minValue.toLocaleString("es-VE")} ${r.unit} en régimen continuo (${r.rating})`;

export function renderReportHtml(s: RunState, { generatedAt, requirement, cost = MOCK_COST }: ReportMeta): string {
  const rows = s.analysis.items
    .map((i) => {
      const r = resultText(i);
      const price = i.price
        ? `${usd(i.price.usd.cents)}${i.price.fx ? `<br><span class="small muted">${esc(money(i.price.original))} × ${esc((i.price.fx.basisPoints / 10_000).toFixed(2).replace(".", ","))}</span>` : ""}`
        : "No indicado";
      const warranty = fieldText(i.quote.warrantyMonths, (m) => `${m} meses`);
      return `<tr><td><strong>${esc(i.quote.docId)}</strong></td><td>${esc(fieldText(i.quote.power, powerText))}</td><td>${price}</td><td>${esc(fieldText(i.quote.deliveryDays, (d) => `${d} días`))}</td><td${warranty === "No indicada" ? ' class="warn"' : ""}>${esc(warranty)}</td><td class="${r.cls}">${esc(r.text)}</td></tr>`;
    })
    .join("");
  const dupRows = s.duplicates
    .map(
      (d) =>
        `<tr class="muted"><td><strong>${esc(d.duplicate)}</strong></td><td colspan="4">Copia exacta de ${esc(d.of)}</td><td>No se cuenta</td></tr>`,
    )
    .join("");
  const reviewRows = s.needsReview
    .map(
      (r) =>
        `<tr><td><strong>${esc(r.docId)}</strong></td><td colspan="4">${esc(r.errors.map((e) => e.kind).join(", "))}</td><td class="warn">Revisión humana</td></tr>`,
    )
    .join("");
  const fx = s.analysis.items.find((i) => i.price?.fx)?.price?.fx;

  const log = s.decisions
    .map(
      (
        d,
      ) => `<li style="display:grid;grid-template-columns:96px 1fr;gap:20px;padding:16px 0;border-bottom:1px solid #d5d8d5">
  <span><span class="tag ${d.origin}">${ORIGIN_LABEL[d.origin]}</span></span>
  <div><p style="margin:0 0 4px;font-size:14px;line-height:1.6"><strong>${esc(d.subject)} · ${esc(d.decision)}</strong> ${esc(d.reason)}</p>
  <p class="mono" style="margin:0">${esc(decisionMeta(d) || "sin cita")}</p></div>
</li>`,
    )
    .join("");

  const inquiries = s.inquiries
    .map(
      (q) => `<section style="margin-top:40px">
  <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:12px;margin-bottom:14px">
    <h2 style="margin:0">Borrador de consulta · ${esc(q.supplier)}</h2>
    <span class="stamp">${INQUIRY_STAMP[q.status]}</span>
  </div>
  <div class="letter"><strong>Asunto:</strong> ${esc(q.subject)}

${esc(q.body)}</div>
</section>`,
    )
    .join("");

  const body = `<article style="max-width:880px;margin:0 auto;padding:56px 24px 72px">
  <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;padding-bottom:14px;border-bottom:2px solid #111315;font-size:13px" class="muted">
    <strong style="color:#111315">Informe de comparación de cotizaciones</strong>
    <span>${esc(generatedAt)} · Modelo: ${esc(cost.modelLabel)} · datos ficticios</span>
  </div>
  <h1 style="margin-top:40px">${esc(headline(s))}</h1>
  <p style="margin:0 0 48px;font-size:16px;line-height:1.7;max-width:700px;color:#2e3736">Pedido: generador de ${esc(requirementText(requirement))}. La recomendación es preliminar y depende de los datos que faltan. La decisión final la toma una persona.</p>
  <h2>Comparación</h2>
  <div style="overflow-x:auto;margin-bottom:14px"><table>
    <thead><tr><th>Oferta</th><th>Potencia</th><th>Precio en USD</th><th>Entrega</th><th>Garantía</th><th>Resultado</th></tr></thead>
    <tbody>${rows}${dupRows}${reviewRows}</tbody>
  </table></div>
  <p class="small muted" style="margin:0 0 48px;line-height:1.6">Faltan en todas las ofertas: ${esc(missingInAll(s).join(", ") || "nada")}.${fx ? ` Cambio usado: 1 ${esc(fx.from)} = ${esc((fx.basisPoints / 10_000).toFixed(2).replace(".", ","))} ${esc(fx.to)}, ${esc(fx.note)}.` : ""}</p>
  ${costHtml(cost)}
  <h2 style="margin-bottom:6px">Registro de decisiones</h2>
  <p class="small muted" style="margin:0 0 18px">Cada decisión dice quién la tomó (una regla del código, la IA o una persona) y de qué línea del documento sale.</p>
  <ol style="list-style:none;margin:0;padding:0">${log}</ol>
  ${inquiries}
</article>`;
  return page("Informe de comparación", body);
}

/** Supplier text in Markdown: no table breaks, no raw HTML. */
const md = (s: string | number): string =>
  String(s)
    .replace(/[\\|]/g, (c) => `\\${c}`)
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

export function renderReportMarkdown(s: RunState, { generatedAt, requirement, cost = MOCK_COST }: ReportMeta): string {
  const lines = [
    "# Informe de comparación de cotizaciones",
    "",
    `${generatedAt} · datos ficticios · pedido: generador de ${requirementText(requirement)}`,
    "",
    `Modelo: ${md(cost.modelLabel)}`,
    "",
    `**${headline(s)}**`,
    "",
    "| Oferta | Potencia | Precio en USD | Entrega | Garantía | Resultado |",
    "|---|---|---|---|---|---|",
    ...s.analysis.items.map((i) => {
      const price = i.price
        ? `${usd(i.price.usd.cents)}${i.price.fx ? ` (${money(i.price.original)})` : ""}`
        : "No indicado";
      return `| ${md(i.quote.docId)} | ${md(fieldText(i.quote.power, powerText))} | ${md(price)} | ${md(fieldText(i.quote.deliveryDays, (d) => `${d} días`))} | ${md(fieldText(i.quote.warrantyMonths, (m) => `${m} meses`))} | ${md(resultText(i).text)} |`;
    }),
    ...s.duplicates.map((d) => `| ${md(d.duplicate)} | Copia exacta de ${md(d.of)} | | | | No se cuenta |`),
    "",
    `Faltan en todas las ofertas: ${missingInAll(s).join(", ")}.`,
    "",
    "## Costo",
    "",
    ...(cost.lines.length
      ? [
          "| Cotización | Tokens de entrada | Tokens de salida | Costo |",
          "|---|---|---|---|",
          ...[...cost.lines, cost.total].map(
            (l) =>
              `| ${md(l.docId)} | ${tokensText(l.inputTokens)} | ${tokensText(l.outputTokens)} | ${usdText(l.usd)} |`,
          ),
          "",
        ]
      : []),
    `${md(cost.priceNote)} A2 no se envió al modelo por ser un duplicado.`,
    "",
    "## Registro de decisiones",
    "",
    ...s.decisions.map(
      (d) =>
        `- **${ORIGIN_LABEL[d.origin]}** · ${md(d.subject)} · ${md(d.decision)} ${md(d.reason)}${decisionMeta(d) ? ` _(${md(decisionMeta(d))})_` : ""}`,
    ),
    "",
    "## Consultas a los proveedores (ninguna enviada)",
    "",
    ...s.inquiries.flatMap((q) => [
      `### ${md(q.supplier)} · ${INQUIRY_STAMP[q.status]}`,
      "",
      `Asunto: ${md(q.subject)}`,
      "",
      md(q.body),
      "",
    ]),
  ];
  return `${lines.join("\n")}\n`;
}
