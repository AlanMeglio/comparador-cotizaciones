// R-MISSING: reports what the quote does not give. Nothing is filled in.
import type { Quote, QuoteField } from "../types.js";

export const FIELD_LABELS: Record<QuoteField, string> = {
  supplier: "Proveedor",
  power: "Potencia",
  price: "Precio",
  deliveryDays: "Plazo de entrega",
  warrantyMonths: "Garantía",
  paymentTerms: "Condiciones de pago",
  validity: "Validez de la oferta",
  freight: "Flete e instalación",
  taxes: "Impuestos",
  brandModel: "Marca y modelo",
};

export type Missing = { field: QuoteField; how: "stated_missing" | "not_mentioned" };

export function findMissing(q: Quote): Missing[] {
  return (Object.keys(FIELD_LABELS) as QuoteField[]).flatMap((field) => {
    const f = q[field];
    return f.status === "found" ? [] : [{ field, how: f.status }];
  });
}
