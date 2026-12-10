import { describe, expect, it } from "vitest";
import { NO_ENTITY } from "@/lib/entities";
import { PERSONAL_ROW, UNMATCHED_ROW, taxRollup, type RollupLine, type RollupStatement } from "@/lib/taxByProperty";

const properties = [
  { id: "river", name: "River", entity_id: "alb" },
  { id: "rocky", name: "Rocky Hill", entity_id: "alb" },
  { id: "edgehill", name: "Edgehill", entity_id: "vlm" },
  { id: "loose", name: "Loose Tract", entity_id: null },
];
const parcels = [
  { id: "r1", property_id: "river" },
  { id: "r2", property_id: "river" },
  { id: "k1", property_id: "rocky" },
  { id: "e1", property_id: "edgehill" },
  { id: "l1", property_id: "loose" },
];
const line = (id: string, statement: string, parcel: string | null, tax: number, type = "real_property"): RollupLine => ({
  id,
  tax_statement_id: statement,
  line_type: type,
  parcel_id: parcel,
  tax_due: tax,
});

function run(lines: RollupLine[], statements: RollupStatement[], paid: Record<string, number> = {}) {
  const linesByStatement = new Map<string, RollupLine[]>();
  for (const l of lines) linesByStatement.set(l.tax_statement_id, [...(linesByStatement.get(l.tax_statement_id) ?? []), l]);
  return taxRollup({
    entityKeys: ["alb", "vlm", "trusts", NO_ENTITY],
    parcels,
    properties,
    yearLines: lines,
    linesByStatement,
    statementById: new Map(statements.map((s) => [s.id, s])),
    paidByStatement: new Map(Object.entries(paid)),
    covered: new Set(lines.filter((l) => l.line_type === "real_property" && l.parcel_id).map((l) => l.parcel_id!)),
  });
}

describe("taxRollup", () => {
  it("breaks an entity into its properties, and the rows add to the entity", () => {
    const out = run(
      [line("a", "s1", "r1", 100), line("b", "s1", "r2", 50), line("c", "s1", "k1", 250)],
      [{ id: "s1", entity_id: "alb", amount_due: 400, line_total: 400 }],
      { s1: 200 }
    );
    const alb = out.find((e) => e.key === "alb")!;
    expect(alb.parcels).toBe(3);
    expect(alb.covered).toBe(3);
    expect(alb.due).toBe(400);
    expect(alb.paid).toBeCloseTo(200);
    expect(alb.properties.map((p) => p.name)).toEqual(["River", "Rocky Hill"]);
    const river = alb.properties[0];
    expect(river).toMatchObject({ parcels: 2, covered: 2, due: 150, heldBy: null });
    expect(river.paid).toBeCloseTo(75);
    expect(river.outstanding).toBeCloseTo(75);
    for (const k of ["due", "paid", "outstanding"] as const) {
      expect(alb.properties.reduce((s, p) => s + p[k], 0)).toBeCloseTo(alb[k]);
    }
    expect(alb.properties.reduce((s, p) => s + p.parcels, 0)).toBe(alb.parcels);
  });

  it("lists a property with no bill, covered 0 and nothing due", () => {
    const out = run([line("a", "s1", "r1", 100)], [{ id: "s1", entity_id: "alb", amount_due: 100, line_total: 100 }]);
    const alb = out.find((e) => e.key === "alb")!;
    expect(alb.properties.find((p) => p.name === "Rocky Hill")).toMatchObject({ parcels: 1, covered: 0, due: 0 });
    expect(alb.properties.find((p) => p.name === "River")).toMatchObject({ parcels: 2, covered: 1 });
  });

  it("shows a bill filed under another entity on both sides without counting it twice", () => {
    // Edgehill is VLM's; the bill is filed under the trusts.
    const out = run([line("a", "s1", "e1", 300)], [{ id: "s1", entity_id: "trusts", amount_due: 300, line_total: 300 }]);
    const trusts = out.find((e) => e.key === "trusts")!;
    expect(trusts.parcels).toBe(0);
    expect(trusts.due).toBe(300);
    expect(trusts.properties).toHaveLength(1);
    expect(trusts.properties[0]).toMatchObject({ name: "Edgehill", heldBy: "vlm", parcels: 0, due: 300 });
    const vlm = out.find((e) => e.key === "vlm")!;
    expect(vlm.due).toBe(0);
    expect(vlm.properties[0]).toMatchObject({ name: "Edgehill", parcels: 1, covered: 1, due: 0 });
    expect(vlm.properties[0].billedElsewhere).toEqual([{ entityKey: "trusts", due: 300 }]);
  });

  it("gives personal property and unmatched lines rows of their own, after the properties", () => {
    const out = run(
      [line("a", "s1", "r1", 100), line("b", "s2", null, 40, "personal_property"), line("c", "s1", null, 10)],
      [
        { id: "s1", entity_id: "alb", amount_due: 110, line_total: 110 },
        { id: "s2", entity_id: "alb", amount_due: 40, line_total: 40 },
      ]
    );
    const alb = out.find((e) => e.key === "alb")!;
    expect(alb.properties.map((p) => p.key)).toEqual(["river", "rocky", PERSONAL_ROW, UNMATCHED_ROW]);
    expect(alb.due).toBe(150);
  });

  it("falls back to the property's entity when the statement has none, and to No entity", () => {
    const out = run(
      [line("a", "s1", "r1", 100), line("b", "s1", "l1", 20), line("c", "s1", null, 5)],
      [{ id: "s1", entity_id: null, amount_due: 125, line_total: 125 }]
    );
    expect(out.find((e) => e.key === "alb")!.due).toBe(100);
    const none = out.find((e) => e.key === NO_ENTITY)!;
    expect(none.due).toBe(25);
    expect(none.properties.map((p) => p.name)).toEqual(["Loose Tract", "Not tied to a parcel"]);
  });

  it("spreads a payment over the whole statement, not only the lines in view", () => {
    // The viewer sees one $100 line of a $400 statement that is paid in full.
    const out = run([line("a", "s1", "r1", 100)], [{ id: "s1", entity_id: "alb", amount_due: 400, line_total: 400 }], { s1: 400 });
    const alb = out.find((e) => e.key === "alb")!;
    expect(alb.paid).toBeCloseTo(100);
    expect(alb.outstanding).toBeCloseTo(0);
  });

  it("leaves out an entity with no parcels and no lines", () => {
    const out = run([line("a", "s1", "r1", 100)], [{ id: "s1", entity_id: "alb", amount_due: 100, line_total: 100 }]);
    expect(out.find((e) => e.key === "trusts")).toBeUndefined();
  });
});
