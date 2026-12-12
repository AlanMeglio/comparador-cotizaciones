import { z } from "zod";

/**
 * What the AI returns. It only LOCATES text: status, line and the exact quote.
 * Numbers, units and currencies are parsed later by deterministic code.
 */
export const RawField = z
  .object({
    status: z.enum(["found", "stated_missing", "not_mentioned"]),
    line: z.number().int().positive().nullable(),
    quote: z.string().trim().min(3).max(300).nullable(),
  })
  .strict()
  .refine((f) => f.status === "not_mentioned" || (f.line !== null && f.quote !== null), {
    message: "found/stated_missing need line and quote",
  });

export const RawExtraction = z
  .object({
    supplier: RawField,
    power: RawField,
    price: RawField,
    deliveryDays: RawField,
    warrantyMonths: RawField,
    paymentTerms: RawField,
    validity: RawField,
    freight: RawField,
    taxes: RawField,
    brandModel: RawField,
  })
  .strict();

export type RawField = z.infer<typeof RawField>;
export type RawExtraction = z.infer<typeof RawExtraction>;

/** JSON Schema sent to the providers, derived from the same Zod schema. */
export function extractionJsonSchema(): Record<string, unknown> {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(RawExtraction) as Record<string, unknown>;
  return schema;
}
