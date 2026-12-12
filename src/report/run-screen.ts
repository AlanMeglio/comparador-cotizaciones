// Main screen (index.html): the workflow stages and where it is stopped.

import type { ExtractionError } from "../domain/types.js";
import type { RunState } from "../graph/graph.js";
import type { TraceStep } from "../infra/trace.js";
import { esc, page } from "./html.js";

export type ScreenMeta = {
  runId: string;
  modeLine: string;
  trace: TraceStep[];
  /** Served by the local server: approval happens on this screen instead of the terminal. */
  interactive?: boolean;
};

const ERROR_TEXT: Record<ExtractionError["kind"], string> = {
  llm_http: "la API respondió con error",
  llm_timeout: "la API no respondió a tiempo",
  schema_invalid: "la respuesta no cumple el schema",
  quote_not_in_source: "una cita no está en la línea indicada",
  unparseable_value: "un valor no se pudo leer",
};

function errorText(e: ExtractionError): string {
  return e.kind === "llm_http" ? `${ERROR_TEXT[e.kind]} (HTTP ${e.status})` : ERROR_TEXT[e.kind];
}

type Stage = { name: string; detail: string; waiting?: boolean };

function stages(s: RunState, trace: TraceStep[]): Stage[] {
  const ms = (node: string) => {
    const t = trace.find((x) => x.node === node);
    return t ? ` · ${t.ms} ms` : "";
  };
  const extracted = s.docs.length - s.duplicates.length;
  const fx = s.analysis.items.filter((i) => i.price?.fx).map((i) => `${i.quote.docId} a USD`);
  const notComparable = s.analysis.items.filter((i) => i.power.kind === "not_comparable").map((i) => i.quote.docId);
  const pending = s.approval?.status === "pending";
  return [
    { name: "Ingesta", detail: `${s.docs.length} documentos leídos${ms("ingest")}` },
    {
      name: "Duplicados",
      detail: s.duplicates.length
        ? s.duplicates.map((d) => `${d.duplicate} es copia de ${d.of}`).join("; ")
        : "Ninguno",
    },
    { name: "Extracción", detail: `${s.quotes.length} de ${extracted}, cada dato con su línea${ms("extract")}` },
    {
      name: "Validación",
      detail: s.needsReview.length ? `${s.needsReview.length} a revisión humana` : "Citas y schema sin errores",
    },
    { name: "Normalización", detail: fx.length ? `${fx.join(", ")} con el cambio del caso` : "Todo en USD" },
    {
      name: "Reglas de comparación",
      detail: notComparable.length ? `${notComparable.join(", ")} no comparable` : "Todas comparables",
    },
    { name: "Borradores", detail: `${s.inquiries.length} consultas, ninguna enviada` },
    {
      name: "Aprobación humana",
      detail: pending ? "En espera" : s.approval?.status === "approved" ? "Aprobado" : "Rechazado",
      waiting: pending,
    },
  ];
}

export function renderRunScreen(s: RunState, meta: ScreenMeta): string {
  const pending = s.approval?.status === "pending";
  const actor = s.approval && s.approval.status !== "pending" ? s.approval.actor : "";
  // Not-comparable offers first: they are the reason the flow asks.
  const inquiries = [...s.inquiries].sort((a, b) => b.questions.length - a.questions.length);

  const steps = stages(s, meta.trace)
    .map(
      (st) => `<li style="display:grid;grid-template-columns:22px 1fr;gap:14px;padding-bottom:20px">
  <span style="width:12px;height:12px;margin-top:4px;border-radius:50%;${st.waiting ? "background:#f4f5f3;box-shadow:0 0 0 3px #ff6b00" : "background:#4c5252"}"></span>
  <div><p style="margin:0;font-size:14px;font-weight:${st.waiting ? "700;color:#9a4300" : "600"}">${esc(st.name)}</p>
  <p class="muted" style="margin:2px 0 0;font-size:12px;line-height:1.5">${esc(st.detail)}</p></div>
</li>`,
    )
    .join("");

  const cards = inquiries
    .map(
      (q) => `<div style="border:1px solid #d5d8d5;border-radius:4px;padding:24px 28px;margin-bottom:16px">
  <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px;font-size:13px">
    <span class="muted">Para: ${esc(q.supplier)}</span>
    <span class="warn">${pending ? "No enviado" : q.status === "approved_not_sent" ? "Aprobado · no enviado" : "Rechazado"}</span>
  </div>
  <p style="margin:0 0 10px;font-weight:600;font-size:15px">${esc(q.subject)}</p>
  <p style="margin:0;font-size:14px;line-height:1.7;white-space:pre-line;color:#2e3736">${esc(q.body)}</p>
</div>`,
    )
    .join("");

  const lead = pending
    ? `<p class="warn" style="margin:0 0 8px;font-size:13px">Detenido en aprobación humana</p>
  <h1>Revise las consultas a los proveedores antes de seguir</h1>
  <p style="margin:0 0 28px;font-size:15px;line-height:1.7;color:#2e3736;max-width:640px">El flujo preparó estos borradores y se detuvo. ${meta.interactive ? "Lea los borradores y decida acá." : "Se aprueban o rechazan en la terminal donde corre."} Aprobar no envía nada: los deja listos para que una persona los mande.</p>`
    : `<p class="okc" style="margin:0 0 8px;font-size:13px">${esc(s.approval?.status === "approved" ? "Aprobado" : "Rechazado")} por ${esc(actor)}</p>
  <h1>${s.approval?.status === "approved" ? "Consultas aprobadas, listas para enviar a mano" : "Consultas rechazadas"}</h1>
  <p style="margin:0 0 28px;font-size:15px;line-height:1.7;color:#2e3736;max-width:640px">Este sistema no envía correos. La decisión quedó en el registro con el nombre de quien la tomó.</p>`;

  const review = s.needsReview.length
    ? `<div style="border-left:3px solid #9a4300;padding:4px 0 4px 18px;margin:0 0 28px">
  <p class="warn" style="margin:0 0 6px;font-size:14px">${s.needsReview.length} cotización(es) fuera de la comparación, a revisión humana</p>
  ${s.needsReview.map((r) => `<p class="small" style="margin:0 0 4px">${esc(r.docId)}: ${esc(r.errors.map(errorText).join("; "))}</p>`).join("")}
</div>`
    : "";

  const approvalForm =
    meta.interactive && pending
      ? `<form method="post" action="/aprobacion" style="margin:0 0 32px;padding-bottom:28px;border-bottom:1px solid #d5d8d5;display:flex;flex-wrap:wrap;gap:12px;align-items:end">
  <label style="display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:600">Su nombre
    <input name="actor" required maxlength="60" autocomplete="name" style="font:15px Montserrat,Arial,sans-serif;padding:11px 12px;border:1px solid #4c5252;border-radius:3px;min-width:220px;background:#fff">
  </label>
  <button class="btn" name="action" value="approve" style="border:0;cursor:pointer;font-family:inherit">Aprobar borradores</button>
  <button name="action" value="reject" style="background:transparent;border:1px solid #111315;border-radius:3px;padding:12px 22px;font:600 14px Montserrat,Arial,sans-serif;cursor:pointer">Rechazar</button>
</form>`
      : "";

  const body = `<header style="padding:16px 40px;border-bottom:1px solid #d5d8d5;display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;font-size:13px">
  <strong>Procura · Corrida ${esc(meta.runId)}</strong>
  <span class="muted">${esc(meta.modeLine)}${meta.interactive ? ` · <a href="/">Nueva corrida</a>` : ""}</span>
</header>
<div style="max-width:1280px;margin:0 auto;padding:40px;display:flex;flex-wrap:wrap;gap:48px">
  <nav aria-label="Etapas del flujo" style="flex:1 1 260px;min-width:0">
    <p class="muted" style="margin:0 0 18px;font-size:12px;font-weight:600">Etapas</p>
    <ol style="list-style:none;margin:0;padding:0">${steps}</ol>
  </nav>
  <main style="flex:999 1 600px;min-width:0">
    ${lead}
    ${review}
    ${approvalForm}
    ${cards}
    <a href="${meta.interactive ? "/informe.html" : "informe.html"}" style="font-weight:600;font-size:14px">Ver el informe completo</a>
  </main>
</div>`;
  return page("Procura · flujo de comparación", body);
}
