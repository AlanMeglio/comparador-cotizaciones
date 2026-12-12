// Shown while a run is in progress: the same frame as the run screen, with the state of each quote.
// It reloads itself every second (no JavaScript: the CSP forbids it) until the run screen is ready.
import { esc, page } from "./html.js";
import { runFrame, type Stage, stageList } from "./run-screen.js";

export type DocProgress = { docId: string; state: "reading" | "answered" | "failed"; ms?: number };

export type RunProgress = {
  runId: string;
  modelLabel: string;
  elapsedSeconds: number;
  /** Recorded answers: the run ends almost at once. */
  mock: boolean;
  /** Null until the files were read and the duplicates found. */
  docs: DocProgress[] | null;
  duplicates: { duplicate: string; of: string }[];
};

const seconds = (ms: number) => `${(ms / 1000).toLocaleString("es-VE", { maximumFractionDigits: 1 })} s`;

function progressStages(p: RunProgress): Stage[] {
  const read = p.docs !== null;
  const answered = p.docs?.filter((d) => d.state !== "reading").length ?? 0;
  const pending = (name: string): Stage => ({ name, detail: "Pendiente", state: "pending" });
  return [
    {
      name: "Ingesta",
      detail: read ? `${(p.docs?.length ?? 0) + p.duplicates.length} documentos leídos` : "Leyendo los archivos",
      state: read ? "done" : "current",
    },
    read
      ? {
          name: "Duplicados",
          detail: p.duplicates.length
            ? p.duplicates.map((d) => `${d.duplicate} es copia de ${d.of}`).join("; ")
            : "Ninguno",
          state: "done",
        }
      : pending("Duplicados"),
    read
      ? { name: "Extracción", detail: `${answered} de ${p.docs?.length ?? 0} respondidas`, state: "current" }
      : pending("Extracción"),
    pending("Validación"),
    pending("Normalización"),
    pending("Reglas de comparación"),
    pending("Borradores"),
    pending("Aprobación humana"),
  ];
}

function docRow(name: string, state: string, cls: string, live = false): string {
  return `<li style="display:flex;justify-content:space-between;align-items:center;gap:16px;padding:14px 0;border-top:1px solid #d5d8d5">
  <span style="font-size:14px;font-weight:600">${esc(name)}</span>
  <span class="${cls}" style="font-size:13px;display:flex;align-items:center;gap:8px">${live ? '<span class="pulse" aria-hidden="true"></span>' : ""}${esc(state)}</span>
</li>`;
}

export function renderProgressPage(p: RunProgress): string {
  const rows = [
    ...(p.docs ?? []).map((d) =>
      d.state === "reading"
        ? docRow(`${d.docId}.txt`, "Esperando al modelo", "muted", true)
        : d.state === "answered"
          ? docRow(`${d.docId}.txt`, `Respondió en ${seconds(d.ms ?? 0)}`, "okc")
          : docRow(`${d.docId}.txt`, "Sin respuesta válida: pasa a revisión", "warn"),
    ),
    ...p.duplicates.map((d) => docRow(`${d.duplicate}.txt`, `Copia de ${d.of}: no va al modelo`, "muted")),
  ].join("");

  const main = `<style>
  .pulse{width:8px;height:8px;border-radius:50%;background:#ff6b00;animation:pulse 1.2s ease-in-out infinite}
  @keyframes pulse{50%{opacity:.25}}
  @media (prefers-reduced-motion:reduce){.pulse{animation:none}}
</style>
  <p class="warn" style="margin:0 0 8px;font-size:13px" aria-live="polite">En curso · van ${p.elapsedSeconds} s</p>
  <h1>Leyendo las cotizaciones</h1>
  <p style="margin:0 0 28px;font-size:15px;line-height:1.7;color:#2e3736;max-width:640px">${
    p.mock
      ? "Modo de prueba: las respuestas están grabadas, así que termina enseguida."
      : "Cada cotización va al modelo por separado, todas a la vez. Antes de usar un dato, el sistema comprueba que su cita esté en la línea del documento."
  }</p>
  ${rows ? `<ul style="list-style:none;margin:0 0 20px;padding:0;max-width:640px;border-bottom:1px solid #d5d8d5">${rows}</ul>` : ""}
  <p class="small muted" style="margin:0">La pantalla se actualiza sola y pasa al resultado al terminar.</p>`;

  return page(
    "Procura · leyendo cotizaciones",
    runFrame({
      runId: p.runId,
      modelLabel: p.modelLabel,
      interactive: true,
      stages: stageList(progressStages(p)),
      aside: `<p class="muted" style="margin:0 0 8px;font-size:12px;font-weight:600">Costo de esta corrida</p>
      <p class="muted" style="margin:0;font-size:12px;line-height:1.6">Se calcula al terminar, con los tokens que informe el proveedor.</p>`,
      main,
    }),
    1,
  );
}
