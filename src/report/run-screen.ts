// Main screen (index.html): the workflow stages and where it is stopped.

import { type CostSummary, tokensText, usdText } from "../app/cost.js";
import type { RunState } from "../graph/graph.js";
import type { TraceStep } from "../infra/trace.js";
import { esc, page } from "./html.js";
import { extractionErrorText } from "./messages.js";

export type ScreenMeta = {
  runId: string;
  cost: CostSummary;
  trace: TraceStep[];
  /** Served by the local server: approval happens on this screen instead of the terminal. */
  interactive?: boolean;
  /** Secret the server expects back with the approval. */
  approvalToken?: string;
  /** Why the last approval was not accepted (for example, a missing name). */
  approvalNotice?: string;
};

/** "2026-12-12T22-52-39-474-04f2" (UTC) → local date and time, for people. */
export function runDate(runId: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})/.exec(runId);
  if (!m) return runId;
  const date = new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`);
  return date.toLocaleString("es-VE", { dateStyle: "short", timeStyle: "medium" });
}

export type Stage = { name: string; detail: string; state: "done" | "current" | "pending" };

/** The left column of the run and progress screens: one dot per stage, the current one ringed in orange. */
export function stageList(list: Stage[]): string {
  const dot = {
    done: "background:#4c5252",
    current: "background:#f4f5f3;box-shadow:0 0 0 3px #ff6b00",
    pending: "background:#f4f5f3;box-shadow:inset 0 0 0 2px #c9ceca",
  };
  const items = list
    .map(
      (
        st,
      ) => `<li style="display:grid;grid-template-columns:22px 1fr;gap:14px;padding-bottom:20px"${st.state === "current" ? ' aria-current="step"' : ""}>
  <span style="width:12px;height:12px;margin-top:4px;border-radius:50%;${dot[st.state]}"></span>
  <div><p style="margin:0;font-size:14px;font-weight:${st.state === "current" ? "700;color:#9a4300" : st.state === "pending" ? "500;color:#6b7171" : "600"}">${esc(st.name)}</p>
  <p class="muted" style="margin:2px 0 0;font-size:12px;line-height:1.5">${esc(st.detail)}</p></div>
</li>`,
    )
    .join("");
  return `<ol style="list-style:none;margin:0;padding:0">${items}</ol>`;
}

/** The stages of a finished extraction (stopped at approval or decided). */
function stages(s: RunState, trace: TraceStep[]): Stage[] {
  const ms = (node: string) => {
    const t = trace.find((x) => x.node === node);
    return t ? ` · ${t.ms} ms` : "";
  };
  const extracted = s.docs.length - s.duplicates.length;
  const fx = s.analysis.items.filter((i) => i.price?.fx).map((i) => `${i.quote.docId} a USD`);
  const notComparable = s.analysis.items.filter((i) => i.power.kind === "not_comparable").map((i) => i.quote.docId);
  const nothingToApprove = s.quotes.length === 0;
  const pending = s.approval?.status === "pending" && !nothingToApprove;
  return [
    { name: "Ingesta", detail: `${s.docs.length} documentos leídos${ms("ingest")}`, state: "done" },
    {
      name: "Duplicados",
      detail: s.duplicates.length
        ? s.duplicates.map((d) => `${d.duplicate} es copia de ${d.of}`).join("; ")
        : "Ninguno",
      state: "done",
    },
    {
      name: "Extracción",
      detail: `${s.quotes.length} de ${extracted}, cada dato con su línea${ms("extract")}`,
      state: "done",
    },
    {
      name: "Validación",
      detail: s.needsReview.length ? `${s.needsReview.length} a revisión humana` : "Citas y formato sin errores",
      state: "done",
    },
    {
      name: "Normalización",
      detail: fx.length ? `${fx.join(", ")} con el cambio del caso` : "Todo en USD",
      state: "done",
    },
    {
      name: "Reglas de comparación",
      detail: notComparable.length ? `${notComparable.join(", ")} no comparable` : "Todas comparables",
      state: "done",
    },
    { name: "Borradores", detail: `${s.inquiries.length} consultas, ninguna enviada`, state: "done" },
    {
      name: "Aprobación humana",
      detail: nothingToApprove
        ? "Nada para aprobar"
        : pending
          ? "En espera"
          : s.approval?.status === "approved"
            ? "Aprobado"
            : "Rechazado",
      state: pending ? "current" : "done",
    },
  ];
}

export function renderRunScreen(s: RunState, meta: ScreenMeta): string {
  const pending = s.approval?.status === "pending";
  const actor = s.approval && s.approval.status !== "pending" ? s.approval.actor : "";
  const inquiries = s.inquiries;
  // Every quote failed (bad key, no credit...): there is nothing to compare or approve.
  const failed = s.quotes.length === 0 && s.needsReview.length > 0;

  const steps = stageList(stages(s, meta.trace));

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

  const reasons = s.needsReview
    .map(
      (r) =>
        `<p class="small" style="margin:0 0 4px">${esc(r.docId)}: ${esc(r.errors.map(extractionErrorText).join("; "))}</p>`,
    )
    .join("");

  const retry = meta.interactive
    ? `<div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin-top:16px">
  <form method="post" action="/" style="margin:0"><button class="btn" style="border:0;cursor:pointer;font-family:inherit">Correr sin clave</button></form>
  <a href="/" style="font-weight:600;font-size:14px">Probar con otra clave</a>
</div>`
    : "";

  const lead = failed
    ? `<p class="warn" style="margin:0 0 8px;font-size:13px">La corrida no pudo leer las cotizaciones</p>
  <h1>El modelo no respondió como se esperaba</h1>
  <p style="margin:0 0 20px;font-size:15px;line-height:1.7;color:#2e3736;max-width:640px">Ninguna cotización se pudo extraer, así que no hay nada para comparar ni aprobar. Este es el motivo de cada una:</p>
  ${reasons}
  ${retry}`
    : pending
      ? `<p class="warn" style="margin:0 0 8px;font-size:13px">Detenido en aprobación humana</p>
  <h1>Revise las consultas a los proveedores antes de seguir</h1>
  <p style="margin:0 0 28px;font-size:15px;line-height:1.7;color:#2e3736;max-width:640px">El flujo preparó estos borradores y se detuvo. ${meta.interactive ? "Lea los borradores y decida acá." : "Se aprueban o rechazan en la terminal donde corre."} Aprobar no envía nada: los deja listos para que una persona los mande.</p>`
      : `<p class="okc" style="margin:0 0 8px;font-size:13px">${esc(s.approval?.status === "approved" ? "Aprobado" : "Rechazado")} por ${esc(actor)}</p>
  <h1>${s.approval?.status === "approved" ? "Consultas aprobadas, listas para enviar a mano" : "Consultas rechazadas"}</h1>
  <p style="margin:0 0 28px;font-size:15px;line-height:1.7;color:#2e3736;max-width:640px">Este sistema no envía correos. La decisión quedó en el registro con el nombre de quien la tomó.</p>`;

  const review =
    s.needsReview.length && !failed
      ? `<div style="border-left:3px solid #9a4300;padding:4px 0 4px 18px;margin:0 0 28px">
  <p class="warn" style="margin:0 0 6px;font-size:14px">${s.needsReview.length === 1 ? "1 cotización quedó" : `${s.needsReview.length} cotizaciones quedaron`} fuera de la comparación y pasa${s.needsReview.length === 1 ? "" : "n"} a revisión humana</p>
  ${reasons}
</div>`
      : "";

  const approvalForm =
    meta.interactive && pending && !failed
      ? `<form method="post" action="/corrida/${esc(meta.runId)}" style="margin:0 0 32px;padding-bottom:28px;border-bottom:1px solid #d5d8d5;display:flex;flex-wrap:wrap;gap:12px;align-items:end">
  <!-- approval_token: random value created for this run so only this screen can approve. It is not the API key, which never reaches the browser. -->
  <input type="hidden" name="approval_token" value="${esc(meta.approvalToken ?? "")}">
  ${meta.approvalNotice ? `<p role="alert" style="flex-basis:100%;margin:0;border-left:3px solid #9a4300;padding:4px 0 4px 14px;font-size:14px;color:#9a4300">${esc(meta.approvalNotice)}</p>` : ""}
  <label style="display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:600">Su nombre
    <input name="actor" required maxlength="60" autocomplete="name" style="font:15px Montserrat,Arial,sans-serif;padding:11px 12px;border:1px solid #4c5252;border-radius:3px;min-width:220px;background:#fff">
  </label>
  <button class="btn" name="action" value="approve" style="border:0;cursor:pointer;font-family:inherit">Aprobar borradores</button>
  <button name="action" value="reject" style="background:transparent;border:1px solid #111315;border-radius:3px;padding:12px 22px;font:600 14px Montserrat,Arial,sans-serif;cursor:pointer">Rechazar</button>
</form>`
      : "";

  const costBlock = `<p class="muted" style="margin:0 0 8px;font-size:12px;font-weight:600">Costo de esta corrida</p>
      <p style="margin:0 0 4px;font-size:20px;font-weight:700">${esc(usdText(meta.cost.total.usd))}</p>
      <p class="muted" style="margin:0;font-size:12px;line-height:1.6">${meta.cost.lines.length ? `${esc(tokensText(meta.cost.total.inputTokens))} tokens de entrada · ${esc(tokensText(meta.cost.total.outputTokens))} de salida` : esc(meta.cost.priceNote)}</p>`;

  const main = `${lead}
    ${review}
    ${approvalForm}
    ${failed ? "" : cards}
    ${failed ? "" : `<a href="${meta.interactive ? `/informe/${esc(meta.runId)}` : "informe.html"}" style="font-weight:600;font-size:14px">Ver el informe completo</a>`}`;

  return page(
    "Procura · flujo de comparación",
    runFrame({
      runId: meta.runId,
      modelLabel: meta.cost.modelLabel,
      interactive: meta.interactive,
      stages: steps,
      aside: costBlock,
      main,
    }),
  );
}

/** Header plus two columns (stages on the left, content on the right), shared by the run and progress screens. */
export function runFrame(f: {
  runId: string;
  modelLabel: string;
  interactive?: boolean;
  stages: string;
  aside: string;
  main: string;
}): string {
  return `<header style="padding:16px 40px;border-bottom:1px solid #d5d8d5;display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;font-size:13px">
  <strong>Procura · Corrida del ${esc(runDate(f.runId))}</strong>
  <span class="muted">Modelo: ${esc(f.modelLabel)}${f.interactive ? ` · <a href="/">Nueva corrida</a>` : ""}</span>
</header>
<div style="max-width:1280px;margin:0 auto;padding:40px;display:flex;flex-wrap:wrap;gap:48px">
  <nav aria-label="Etapas del flujo" style="flex:1 1 260px;min-width:0">
    <p class="muted" style="margin:0 0 18px;font-size:12px;font-weight:600">Etapas</p>
    ${f.stages}
    <div style="margin-top:12px;padding-top:20px;border-top:1px solid #d5d8d5">
      ${f.aside}
    </div>
  </nav>
  <main style="flex:999 1 600px;min-width:0">
    ${f.main}
  </main>
</div>`;
}
