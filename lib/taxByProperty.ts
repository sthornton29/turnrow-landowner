// THE YEAR BY ENTITY, AND EACH ENTITY BY PROPERTY.
//
// The Property Taxes page's "by entity" table and the per-property rows
// under each entity come from this one function, so an entity's line and
// its properties can never disagree. Pure; unit tested in
// taxByProperty.test.ts.
//
// Whose tax a line is: the entity the statement is filed under, else the
// entity of the parcel's property, else No entity (the same rule the
// page has always used). Whose parcel it is: the property's entity.
// Those can differ (a bill filed under the trusts for land a partnership
// holds), which is why a property can show under an entity that does not
// hold it, and why a property's own row can read "billed under ...".

import { allocationBasis } from "@/lib/tax";
import { NO_ENTITY } from "@/lib/entities";

export interface RollupParcel {
  id: string;
  property_id: string;
}

export interface RollupProperty {
  id: string;
  name: string;
  entity_id: string | null;
}

export interface RollupLine {
  id: string;
  tax_statement_id: string;
  line_type: string;
  parcel_id: string | null;
  tax_due: number;
}

export interface RollupStatement {
  id: string;
  entity_id: string | null;
  amount_due: number;
  line_total?: number | null;
}

export const PERSONAL_ROW = "__personal__";
export const UNMATCHED_ROW = "__unmatched__";

export interface PropertyRollupRow {
  key: string; // property id, PERSONAL_ROW or UNMATCHED_ROW
  kind: "property" | "personal" | "unmatched";
  propertyId: string | null;
  name: string;
  // The entity that holds the property when it is not this one (the bill
  // is filed here, the land is theirs); null when it is this entity's.
  heldBy: string | null;
  parcels: number; // this entity's parcels on the property
  covered: number; // of those, on a statement this year
  due: number;
  paid: number;
  outstanding: number;
  // Tax on this property's parcels that is billed under ANOTHER entity
  // this year: not in due above (it is in theirs).
  billedElsewhere: Array<{ entityKey: string; due: number }>;
}

export interface EntityRollupRow {
  key: string; // entity id or NO_ENTITY
  parcels: number;
  covered: number;
  due: number;
  paid: number;
  outstanding: number;
  properties: PropertyRollupRow[];
}

export interface TaxRollupInput {
  entityKeys: string[]; // in display order; NO_ENTITY included by the caller
  parcels: RollupParcel[];
  properties: RollupProperty[];
  yearLines: RollupLine[]; // the tax year's lines in view
  linesByStatement: Map<string, RollupLine[]>;
  statementById: Map<string, RollupStatement>;
  paidByStatement: Map<string, number>;
  covered: Set<string>; // parcels on a statement this year
}

export function taxRollup(inp: TaxRollupInput): EntityRollupRow[] {
  const propertyById = new Map(inp.properties.map((p) => [p.id, p]));
  const parcelById = new Map(inp.parcels.map((p) => [p.id, p]));
  const entityOfProperty = (propertyId: string) => propertyById.get(propertyId)?.entity_id ?? NO_ENTITY;
  const entityOfLine = (l: RollupLine): string => {
    const header = inp.statementById.get(l.tax_statement_id);
    if (header?.entity_id) return header.entity_id;
    const parcel = l.parcel_id ? parcelById.get(l.parcel_id) : null;
    return parcel ? entityOfProperty(parcel.property_id) : NO_ENTITY;
  };
  // A payment is spread over the statement's lines by each line's share
  // of the WHOLE statement (allocationBasis), not of the lines in view.
  const paidOnLine = (l: RollupLine): number => {
    const siblings = inp.linesByStatement.get(l.tax_statement_id) ?? [];
    const lineTotal = siblings.reduce((a, x) => a + x.tax_due, 0);
    const stmtPaid = inp.paidByStatement.get(l.tax_statement_id) ?? 0;
    const basis = allocationBasis(inp.statementById.get(l.tax_statement_id), lineTotal);
    return lineTotal > 0 ? (stmtPaid * l.tax_due) / basis : stmtPaid / Math.max(siblings.length, 1);
  };

  const out: EntityRollupRow[] = [];
  for (const key of inp.entityKeys) {
    const entityParcels = inp.parcels.filter((p) => entityOfProperty(p.property_id) === key);
    const entityLines = inp.yearLines.filter((l) => entityOfLine(l) === key);
    if (entityParcels.length === 0 && entityLines.length === 0) continue;

    const rows = new Map<string, PropertyRollupRow>();
    const row = (rowKey: string, kind: PropertyRollupRow["kind"], propertyId: string | null, name: string, heldBy: string | null) => {
      let r = rows.get(rowKey);
      if (!r) {
        r = { key: rowKey, kind, propertyId, name, heldBy, parcels: 0, covered: 0, due: 0, paid: 0, outstanding: 0, billedElsewhere: [] };
        rows.set(rowKey, r);
      }
      return r;
    };
    const propertyRow = (propertyId: string) => {
      const holder = entityOfProperty(propertyId);
      return row(propertyId, "property", propertyId, propertyById.get(propertyId)?.name ?? "No property", holder === key ? null : holder);
    };

    for (const p of entityParcels) {
      const r = propertyRow(p.property_id);
      r.parcels++;
      if (inp.covered.has(p.id)) r.covered++;
    }

    let due = 0;
    let paid = 0;
    let outstanding = 0;
    for (const l of entityLines) {
      const parcel = l.parcel_id ? parcelById.get(l.parcel_id) : null;
      const r =
        l.line_type === "personal_property"
          ? row(PERSONAL_ROW, "personal", null, "Personal property", null)
          : parcel
            ? propertyRow(parcel.property_id)
            : row(UNMATCHED_ROW, "unmatched", null, "Not tied to a parcel", null);
      const linePaid = paidOnLine(l);
      const lineOutstanding = Math.max(l.tax_due - linePaid, 0);
      r.due += l.tax_due;
      r.paid += linePaid;
      r.outstanding += lineOutstanding;
      due += l.tax_due;
      paid += linePaid;
      outstanding += lineOutstanding;
    }

    // This entity's land that another entity is billed for this year.
    for (const l of inp.yearLines) {
      if (l.line_type !== "real_property" || !l.parcel_id) continue;
      const parcel = parcelById.get(l.parcel_id);
      if (!parcel || entityOfProperty(parcel.property_id) !== key) continue;
      const billedTo = entityOfLine(l);
      if (billedTo === key) continue;
      const r = propertyRow(parcel.property_id);
      const hit = r.billedElsewhere.find((b) => b.entityKey === billedTo);
      if (hit) hit.due += l.tax_due;
      else r.billedElsewhere.push({ entityKey: billedTo, due: l.tax_due });
    }

    const order = { property: 0, personal: 1, unmatched: 2 } as const;
    out.push({
      key,
      parcels: entityParcels.length,
      covered: entityParcels.filter((p) => inp.covered.has(p.id)).length,
      due,
      paid,
      outstanding,
      properties: [...rows.values()].sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name)),
    });
  }
  return out;
}
