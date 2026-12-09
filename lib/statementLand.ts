// Which land a tax statement is for, read as the owner reads it: the
// properties on the bill and the owner's name for each parcel (migration
// 0056 parcels.name, e.g. "River North - Field"), so a bill on account
// 8080 reads as River, Rocky Hill and Sykes Pond instead of 30 parcel
// numbers. Also the coverage count: how many of an entity's parcels are
// on a statement this year.

export interface LandParcel {
  id: string;
  parcel_number: string;
  property_id: string;
  name?: string | null;
}

export interface LandProperty {
  id: string;
  name: string;
  entity_id: string | null;
}

export interface LandLine {
  parcel_id: string | null;
  line_type: string;
  line_no?: number;
}

export interface StatementLandGroup {
  propertyId: string;
  propertyName: string;
  entityId: string | null;
  parcels: LandParcel[];
}

// A parcel's own name, trimmed; null when it has none.
export function parcelName(p: { name?: string | null } | null | undefined): string | null {
  const n = (p?.name ?? "").trim();
  return n ? n : null;
}

// How a parcel is named in a list or a picker: its name and number when
// it has a name, else its number alone.
export function parcelLabel(p: { parcel_number: string; name?: string | null }): string {
  const n = parcelName(p);
  return n ? `${n} (${p.parcel_number})` : `Parcel ${p.parcel_number}`;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

// The statement's matched parcels grouped by property, in property name
// order, each property's parcels in line order. A line that is personal
// property or still unmatched belongs to no property and is left out.
export function statementLand(
  lines: LandLine[],
  parcelById: Map<string, LandParcel>,
  propertyById: Map<string, LandProperty>
): StatementLandGroup[] {
  const groups = new Map<string, StatementLandGroup>();
  const seen = new Set<string>();
  const ordered = lines.slice().sort((a, b) => (a.line_no ?? 0) - (b.line_no ?? 0));
  for (const l of ordered) {
    if (l.line_type !== "real_property" || !l.parcel_id || seen.has(l.parcel_id)) continue;
    const parcel = parcelById.get(l.parcel_id);
    if (!parcel) continue;
    seen.add(l.parcel_id);
    const property = propertyById.get(parcel.property_id);
    let g = groups.get(parcel.property_id);
    if (!g) {
      g = {
        propertyId: parcel.property_id,
        propertyName: property?.name ?? "No property",
        entityId: property?.entity_id ?? null,
        parcels: [],
      };
      groups.set(parcel.property_id, g);
    }
    g.parcels.push(parcel);
  }
  return [...groups.values()].sort((a, b) => a.propertyName.localeCompare(b.propertyName));
}

// What follows the property's name: the parcels' names, a repeated name
// counted once ("Tweedy Place (3 parcels)"), a name that only repeats
// the property's own left out, and parcels with no name counted ("and 3
// more parcels"). Empty when the property's name says it all.
export function groupDetail(g: StatementLandGroup): string {
  const counts = new Map<string, number>();
  let unnamed = 0;
  let sameAsProperty = 0;
  for (const p of g.parcels) {
    const n = parcelName(p);
    if (!n) unnamed++;
    else if (squash(n) === squash(g.propertyName)) sameAsProperty++;
    else counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  const parts = [...counts].map(([n, c]) => (c > 1 ? `${n} (${c} parcels)` : n));
  if (parts.length === 0) {
    // Nothing but the property's name (or no names at all): say how many
    // parcels when there is more than one.
    return g.parcels.length > 1 ? `${g.parcels.length} parcels` : "";
  }
  const others = unnamed + sameAsProperty;
  const list = parts.join(", ");
  return others > 0 ? `${list} and ${others} more parcel${others === 1 ? "" : "s"}` : list;
}

// Properties on the statement held by an entity other than the one the
// statement is billed to (the 2024 and 2026 Edgehill bills were filed
// under Martin Trusts while Edgehill is VLM/EPM/DMC's). A property with
// no entity, or a statement with none, is never called a mismatch.
export function entityMismatches(statementEntityId: string | null, groups: StatementLandGroup[]): StatementLandGroup[] {
  if (!statementEntityId) return [];
  return groups.filter((g) => g.entityId && g.entityId !== statementEntityId);
}

// Parcels on a statement this year, from every real-property line that
// is matched, whatever entity the bill is filed under: a parcel with a
// bill is covered. The count for an entity is then its own parcels that
// are covered, so it can never read more than it has (it read "7 of 6"
// for Martin Trusts when Edgehill's bill was filed under the trusts).
export function coveredParcelIds(lines: LandLine[]): Set<string> {
  return new Set(lines.filter((l) => l.line_type === "real_property" && l.parcel_id).map((l) => l.parcel_id!));
}

export function coveredCount(parcels: Array<{ id: string }>, covered: Set<string>): number {
  return parcels.filter((p) => covered.has(p.id)).length;
}
