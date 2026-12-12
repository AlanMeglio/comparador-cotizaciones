// What a run cost: tokens per quote and USD, from the price table in the provider registry.
import { PRICES_CHECKED_ON } from "../extraction/providers/registry.js";
import type { DocUsage } from "../graph/graph.js";
import { type Config, isLive } from "../infra/env.js";

export type CostLine = { docId: string; inputTokens: number; outputTokens: number; usd: number | null };

export type CostSummary = {
  /** "Claude Haiku 5.5 (Anthropic)" or the test mode. */
  modelLabel: string;
  lines: CostLine[];
  total: CostLine;
  /** Where the price comes from, or why there is none. */
  priceNote: string;
};

export function modelLabel(config: Config): string {
  if (!isLive(config)) return "Modo de prueba (respuestas grabadas)";
  const name = config.model === config.provider.defaultModel ? config.provider.modelName : config.model;
  return `${name} (${config.provider.label})`;
}

export function costSummary(config: Config, usage: DocUsage[]): CostSummary {
  const label = modelLabel(config);
  if (!isLive(config)) {
    const zero = { docId: "Total", inputTokens: 0, outputTokens: 0, usd: 0 };
    return { modelLabel: label, lines: [], total: zero, priceNote: "Sin costo: no se llamó a ninguna API." };
  }
  const p = config.prices;
  const usd = (input: number, output: number) =>
    p ? (input * p.inputPerMTok + output * p.outputPerMTok) / 1_000_000 : null;
  const lines = usage.map((u) => ({ ...u, usd: usd(u.inputTokens, u.outputTokens) }));
  const input = lines.reduce((s, l) => s + l.inputTokens, 0);
  const output = lines.reduce((s, l) => s + l.outputTokens, 0);
  const priceNote = p
    ? `Precio de ${label}: USD ${fmt(p.inputPerMTok)} por millón de tokens de entrada y USD ${fmt(p.outputPerMTok)} de salida, según la página oficial (consultada el ${PRICES_CHECKED_ON}).`
    : `No hay un precio oficial cargado para ${label}: se muestran solo los tokens.`;
  return {
    modelLabel: label,
    lines,
    total: { docId: "Total", inputTokens: input, outputTokens: output, usd: usd(input, output) },
    priceNote,
  };
}

const fmt = (n: number) => n.toLocaleString("es-VE", { maximumFractionDigits: 3 });

/** "USD 0,0094" for small amounts; "sin precio" when unknown. */
export function usdText(usd: number | null): string {
  if (usd === null) return "sin precio";
  if (usd === 0) return "USD 0";
  return `USD ${usd.toLocaleString("es-VE", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;
}

export const tokensText = (n: number): string => n.toLocaleString("es-VE");
