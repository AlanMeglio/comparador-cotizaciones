// Shared HTML helpers. Supplier text is untrusted: everything interpolated goes through esc().
import type { Decision, SourceRef } from "../domain/types.js";

export function esc(value: string | number): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const COLORS = {
  ink: "#111315",
  paper: "#f4f5f3",
  rule: "#d5d8d5",
  muted: "#4c5252",
  accent: "#ff6b00",
  attention: "#9a4300",
  ok: "#1f5d3a",
} as const;

/** `refreshSeconds` reloads the page by itself (progress screens), with no JavaScript. */
export function page(title: string, body: string, refreshSeconds?: number): string {
  const c = COLORS;
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>${refreshSeconds ? `\n<meta http-equiv="refresh" content="${refreshSeconds}">` : ""}
<style>
*{box-sizing:border-box}
body{margin:0;background:${c.paper};color:${c.ink};font-family:Montserrat,"Segoe UI",Arial,sans-serif}
a{color:${c.ink}}
h1{margin:0 0 14px;font-size:36px;line-height:1.2;font-weight:700;max-width:720px}
h2{margin:0 0 12px;font-size:18px;font-weight:700}
.muted{color:${c.muted}}
.small{font-size:13px}
.mono{font-family:Consolas,monospace;font-size:12px;color:${c.muted}}
.warn{color:${c.attention};font-weight:600}
.okc{color:${c.ok};font-weight:600}
table{width:100%;border-collapse:collapse;min-width:680px}
th,td{padding:12px 14px 12px 0;border-bottom:1px solid ${c.rule};text-align:left;vertical-align:top;font-size:14px}
th{font-size:12px;font-weight:600;color:${c.muted}}
.tag{display:inline-block;font-size:12px;font-weight:600;padding:4px 10px;border-radius:2px}
.tag.rule{background:${c.ink};color:${c.paper}}
.tag.ai{background:#d9dfe3;color:#1d3340}
.tag.human{background:#ffe2cc;color:#7a3500}
.stamp{border:2px solid ${c.attention};color:${c.attention};font-size:12px;font-weight:700;letter-spacing:.06em;padding:5px 10px;display:inline-block;transform:rotate(-2deg)}
.letter{border-left:3px solid ${c.ink};padding:4px 0 4px 24px;font-size:15px;line-height:1.75;white-space:pre-line}
.btn{display:inline-block;background:${c.accent};color:${c.ink};font-weight:600;font-size:14px;padding:13px 22px;border-radius:3px;text-decoration:none}
</style>
</head>
<body>
${body}
</body>
</html>
`;
}

export const ORIGIN_LABEL: Record<Decision["origin"], string> = { rule: "Regla", ai: "IA", human: "Persona" };

/** Rule, who and when (human decisions) and the cited sources of a decision, as one line. */
export function decisionMeta(d: Decision): string {
  const who = d.actor ? `${d.actor}${d.at ? ` · ${new Date(d.at).toLocaleString("es-VE")}` : ""}` : undefined;
  return [d.ruleId, who, ...d.evidence.map(sourceText)].filter(Boolean).join(" · ");
}

export function sourceText(r: SourceRef): string {
  return `${r.file}, línea ${r.line}: «${r.quote}»`;
}
