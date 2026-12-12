// User-facing messages for errors: what happened and what to do, in plain Spanish. Never the key.
import type { ExtractionError } from "../domain/types.js";
import type { KeyCheckError } from "../extraction/providers/check.js";

export type Notice = { title: string; detail: string };

const RUN_WITHOUT_KEY = "Mientras tanto puede correr el flujo sin clave, con las respuestas grabadas.";

export function keyCheckNotice(e: KeyCheckError): Notice {
  switch (e.kind) {
    case "invalid_key":
      return {
        title: `${e.provider.label} rechazó la clave de API`,
        detail: `Revise que esté completa, sin espacios al principio ni al final, y que siga activa. ${RUN_WITHOUT_KEY}`,
      };
    case "provider_mismatch":
      return {
        title: `La clave parece de ${e.detected.label}, pero eligió ${e.chosen.label}`,
        detail: "Por seguridad no se envió a ningún proveedor. Elija el correcto o deje 'Reconocerlo por la clave'.",
      };
    case "unknown_format":
      return {
        title: "Elija de qué proveedor es la clave",
        detail:
          "Por su formato no se puede saber con certeza. Por seguridad, la clave no se prueba en varios proveedores: solo se envía al que usted elija.",
      };
    case "no_credit":
      return {
        title: `${e.provider.label} no puede atender el pedido ahora`,
        detail: `La cuenta no tiene saldo o llegó a su límite de uso. Pruebe en unos minutos o con otra clave. ${RUN_WITHOUT_KEY}`,
      };
    case "model_unavailable":
      return {
        title: `La clave no tiene acceso al modelo ${e.model}`,
        detail: `${e.provider.label} aceptó la clave, pero ese modelo no está habilitado para la cuenta. ${RUN_WITHOUT_KEY}`,
      };
    case "unreachable":
      return {
        title: `No se pudo conectar con ${e.provider.label}`,
        detail: `Revise la conexión a internet o pruebe en unos minutos. ${RUN_WITHOUT_KEY}`,
      };
  }
}

/** One line per failed quote during a run. */
export function extractionErrorText(e: ExtractionError): string {
  switch (e.kind) {
    case "llm_http":
      if (e.status === 401 || e.status === 403) return "el proveedor rechazó la clave de API";
      if (e.status === 402 || e.status === 429) return "la cuenta no tiene saldo o llegó a su límite de uso";
      if (e.status === 404) return "el modelo no está disponible para esta clave";
      return `el proveedor respondió con un error (HTTP ${e.status})`;
    case "llm_timeout":
      return "el proveedor no respondió a tiempo";
    case "schema_invalid":
      return "la respuesta del modelo no tiene el formato esperado";
    case "quote_not_in_source":
      return `el modelo citó un texto que no está en la línea ${e.line}`;
    case "wrong_field_line":
      return `el modelo citó la línea ${e.line}, que no corresponde a ese dato`;
    case "partial_quote":
      return `el modelo citó solo una parte de un número en la línea ${e.line}`;
    case "missing_not_stated":
      return `el modelo marcó un dato como faltante, pero la línea ${e.line} no dice eso`;
    case "unparseable_value":
      return "un valor citado no se pudo leer";
  }
}
