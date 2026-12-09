import { describe, expect, it } from "vitest";
import {
  coveredCount,
  coveredParcelIds,
  entityMismatches,
  groupDetail,
  parcelLabel,
  parcelName,
  statementLand,
  type LandParcel,
  type LandProperty,
} from "@/lib/statementLand";

const TRUSTS = "ent-trusts";
const VEC = "ent-vlm-epm-dmc";

const properties: LandProperty[] = [
  { id: "betts", name: "Betts Place", entity_id: TRUSTS },
  { id: "edgehill", name: "Edgehill", entity_id: VEC },
  { id: "river", name: "River", entity_id: "ent-alb" },
  { id: "blythe", name: "Blythe", entity_id: "ent-alb" },
  { id: "loose", name: "Loose", entity_id: null },
];
const parcels: LandParcel[] = [
  { id: "b1", parcel_number: "07 06 24 0 000 006.000", property_id: "betts", name: "Betts Place - FSA 167" },
  { id: "b2", parcel_number: "07 07 25 0 000 001.000", property_id: "betts", name: null },
  { id: "b3", parcel_number: "08 04 19 0 000 042.000", property_id: "betts", name: "  " },
  { id: "b4", parcel_number: "08 09 30 0 000 016.000", property_id: "betts" },
  { id: "e1", parcel_number: "02 08 34 0 000 002.000", property_id: "edgehill", name: "Edgehill" },
  { id: "r1", parcel_number: "02 08 34 0 000 004.000", property_id: "river", name: "River North - Field" },
  { id: "r2", parcel_number: "07 02 04 0 000 003.000", property_id: "river", name: "Tweedy Place" },
  { id: "r3", parcel_number: "07 02 04 0 000 007.000", property_id: "river", name: "Tweedy Place" },
  { id: "r4", parcel_number: "07 02 09 0 000 001.000", property_id: "river", name: "Tweedy Place" },
  { id: "y1", parcel_number: "05 07 25 0 000 004.000", property_id: "blythe", name: "Blythe Place" },
  { id: "y2", parcel_number: "05 07 25 0 000 006.000", property_id: "blythe", name: "Blythe Place" },
  { id: "l1", parcel_number: "01 01 01 0 000 001.000", property_id: "loose", name: null },
];
const parcelById = new Map(parcels.map((p) => [p.id, p]));
const propertyById = new Map(properties.map((p) => [p.id, p]));
const line = (parcel_id: string | null, line_no: number, line_type = "real_property") => ({ parcel_id, line_no, line_type });

describe("parcel names", () => {
  it("trims, and treats blank as no name", () => {
    expect(parcelName({ name: " River North - Field " })).toBe("River North - Field");
    expect(parcelName({ name: "   " })).toBeNull();
    expect(parcelName({ name: null })).toBeNull();
    expect(parcelName(undefined)).toBeNull();
  });
  it("labels a parcel by name and number, or by number alone", () => {
    expect(parcelLabel(parcels[0])).toBe("Betts Place - FSA 167 (07 06 24 0 000 006.000)");
    expect(parcelLabel(parcels[1])).toBe("Parcel 07 07 25 0 000 001.000");
  });
});

describe("statementLand", () => {
  it("groups matched real-property lines by property, in name order, parcels in line order", () => {
    const groups = statementLand(
      [line("r2", 3), line("b1", 2), line("r1", 1), line(null, 4), line(null, 5, "personal_property")],
      parcelById,
      propertyById
    );
    expect(groups.map((g) => g.propertyName)).toEqual(["Betts Place", "River"]);
    expect(groups[1].parcels.map((p) => p.id)).toEqual(["r1", "r2"]);
    expect(groups[0].entityId).toBe(TRUSTS);
  });
  it("lists a parcel once even when two lines name it", () => {
    const groups = statementLand([line("b1", 1), line("b1", 2)], parcelById, propertyById);
    expect(groups[0].parcels).toHaveLength(1);
  });
  it("skips a parcel the viewer cannot see", () => {
    expect(statementLand([line("gone", 1)], parcelById, propertyById)).toEqual([]);
  });
});

describe("groupDetail", () => {
  const detail = (ids: string[]) => groupDetail(statementLand(ids.map((id, i) => line(id, i + 1)), parcelById, propertyById)[0]);
  it("names the parcels and counts the unnamed ones (Betts Place, account 311600)", () => {
    expect(detail(["b1", "b2", "b3", "b4"])).toBe("Betts Place - FSA 167 and 3 more parcels");
  });
  it("counts a repeated name once", () => {
    expect(detail(["r1", "r2", "r3", "r4"])).toBe("River North - Field, Tweedy Place (3 parcels)");
    expect(detail(["y1", "y2"])).toBe("Blythe Place (2 parcels)");
  });
  it("says nothing when the parcel's name is the property's (Edgehill)", () => {
    expect(detail(["e1"])).toBe("");
  });
  it("gives the count when no parcel has a name", () => {
    expect(detail(["b2", "b4"])).toBe("2 parcels");
    expect(detail(["b2"])).toBe("");
  });
});

describe("entityMismatches", () => {
  it("flags a property held by another entity than the bill (Edgehill filed under Martin Trusts)", () => {
    const groups = statementLand([line("e1", 1)], parcelById, propertyById);
    expect(entityMismatches(TRUSTS, groups).map((g) => g.propertyName)).toEqual(["Edgehill"]);
    expect(entityMismatches(VEC, groups)).toEqual([]);
  });
  it("never flags a statement with no entity or a property with none", () => {
    const groups = statementLand([line("e1", 1), line("l1", 2)], parcelById, propertyById);
    expect(entityMismatches(null, groups)).toEqual([]);
    expect(entityMismatches(VEC, groups)).toEqual([]);
  });
});

describe("coverage", () => {
  it("counts an entity's own parcels on a bill, whoever the bill is filed under, never more than it has", () => {
    // 2026: Martin Trusts' six parcels on its bills, plus Edgehill's bill
    // filed under the trusts. The trusts read 6 of 6, not 7 of 6, and
    // VLM/EPM/DMC's Edgehill is covered.
    const yearLines = [line("b1", 1), line("b2", 2), line("b3", 3), line("b4", 4), line("e1", 1), line(null, 1), line("r1", 1, "personal_property")];
    const covered = coveredParcelIds(yearLines);
    const trusts = parcels.filter((p) => propertyById.get(p.property_id)?.entity_id === TRUSTS);
    const vec = parcels.filter((p) => propertyById.get(p.property_id)?.entity_id === VEC);
    expect(coveredCount(trusts, covered)).toBe(4);
    expect(coveredCount(vec, covered)).toBe(1);
    expect(covered.has("r1")).toBe(false); // a personal property line covers no parcel
  });
});
