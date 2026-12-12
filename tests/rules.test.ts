import { describe, expect, it } from "vitest";
import { RATES, REQUIREMENT } from "../src/case.js";
import { findExactDuplicates, normalizeText } from "../src/domain/rules/duplicates.js";
import { toUsd } from "../src/domain/rules/fx.js";
import { findMissing } from "../src/domain/rules/missing.js";
import { parsePower } from "../src/domain/rules/parse.js";
import { assessPower } from "../src/domain/rules/power.js";
import type { Doc, Field, Power, Quote, SourceRef } from "../src/domain/types.js";
import type { RawExtraction } from "../src/extraction/schema.js";
import { verifyAndParse } from "../src/extraction/verify.js";

const src: SourceRef = { docId: "X", file: "X.txt", line: 4, quote: "Potencia" };
const power = (value: number, unit: Power["unit"], rating: Power["rating"]): Field<Power> => ({
  status: "found",
  value: { value, unit, rating },
  source: src,
});
const doc = (id: string, text: string): Doc => ({
  id,
  file: `${id}.txt`,
  text,
  lines: text.split("\n"),
  sha256: normalizeText(text),
});

describe("potencia (R-POT)", () => {
  it("B no es comparable con 1200 kW COP sin factor de potencia ni rating COP", () => {
    const result = assessPower(power(1500, "kVA", "PRP"), REQUIREMENT);
    expect(result).toMatchObject({ kind: "not_comparable", reasons: ["unit_not_kW", "rating_not_COP"] });
  });

  it("1500 kVA no se convierte a kW aunque supere 1200 en número", () => {
    expect(parsePower("Potencia: 1.500 kVA PRP")).toEqual({
      ok: true,
      value: { value: 1500, unit: "kVA", rating: "PRP" },
    });
    expect(assessPower(power(1500, "kVA", "COP"), REQUIREMENT).kind).toBe("not_comparable");
  });

  it("A con 1200 kW COP cumple y un valor menor no", () => {
    expect(assessPower(power(1200, "kW", "COP"), REQUIREMENT).kind).toBe("meets");
    expect(assessPower(power(1100, "kW", "COP"), REQUIREMENT).kind).toBe("below_minimum");
  });
});

describe("duplicados (R-DUP)", () => {
  it("A2 es duplicado exacto de A y no cuenta como oferta", () => {
    const text = "Potencia: 1.200 kW COP\nPrecio: USD 185.000";
    const dups = findExactDuplicates([doc("A", text), doc("A2", text), doc("B", "Potencia: 1.500 kVA PRP")]);
    expect(dups).toEqual([{ duplicate: "A2", of: "A", sha256: normalizeText(text) }]);
  });

  it("espacios y saltos de línea distintos no esconden un duplicado", () => {
    expect(normalizeText("Precio:  USD 185.000\r\n")).toBe(normalizeText("Precio: USD 185.000"));
  });
});

describe("moneda (R-FX)", () => {
  it("C se convierte a USD 187.000 con 1,10 y conserva EUR 170.000", () => {
    const result = toUsd({ cents: 17_000_000, currency: "EUR" }, RATES);
    expect(result?.usd).toEqual({ cents: 18_700_000, currency: "USD" });
    expect(result?.original).toEqual({ cents: 17_000_000, currency: "EUR" });
    expect(result?.fx?.note).toContain("ficticio");
  });

  it("sin tipo de cambio cargado no se inventa uno", () => {
    expect(toUsd({ cents: 100, currency: "EUR" }, [])).toBeNull();
  });
});

describe("faltantes y fuente", () => {
  const raw = (over: Partial<RawExtraction>): RawExtraction => {
    const nm = { status: "not_mentioned", line: null, quote: null } as const;
    return {
      supplier: nm,
      power: nm,
      price: nm,
      deliveryDays: nm,
      warrantyMonths: nm,
      paymentTerms: nm,
      validity: nm,
      freight: nm,
      taxes: nm,
      brandModel: nm,
      ...over,
    };
  };
  const c = doc("C", "Potencia: 1.250 kW COP\nGarantía: no indicada");

  it("faltantes se reportan y nunca se completan", () => {
    const res = verifyAndParse(
      c,
      raw({ warrantyMonths: { status: "stated_missing", line: 2, quote: "Garantía: no indicada" } }),
    );
    expect(res.ok).toBe(true);
    const quote = (res as { ok: true; value: Quote }).value;
    expect(quote.warrantyMonths).toEqual({
      status: "stated_missing",
      source: { docId: "C", file: "C.txt", line: 2, quote: "Garantía: no indicada" },
    });
    const missing = findMissing(quote).map((m) => m.field);
    expect(missing).toEqual(
      expect.arrayContaining(["warrantyMonths", "paymentTerms", "validity", "freight", "taxes", "brandModel"]),
    );
  });

  it("cada dato extraído guarda documento, línea y texto de la fuente", () => {
    const res = verifyAndParse(c, raw({ power: { status: "found", line: 1, quote: "Potencia: 1.250 kW COP" } }));
    expect(res.ok && res.value.power).toEqual({
      status: "found",
      value: { value: 1250, unit: "kW", rating: "COP" },
      source: { docId: "C", file: "C.txt", line: 1, quote: "Potencia: 1.250 kW COP" },
    });
  });

  it("una cita que no está en la línea indicada se rechaza y va a revisión", () => {
    const res = verifyAndParse(c, raw({ power: { status: "found", line: 1, quote: "Potencia: 5.000 kW COP" } }));
    expect(res).toEqual({
      ok: false,
      error: [{ kind: "quote_not_in_source", field: "power", line: 1, quote: "Potencia: 5.000 kW COP" }],
    });
  });
});
