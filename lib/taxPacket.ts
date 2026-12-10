// THE COURTHOUSE PACKET: what goes to the revenue commissioner's window
// with the check. For one entity, county and tax year: a summary of every
// parcel on the bills (the county's number, the owner's name for it, the
// tax), then the scanned statements themselves with the owner's parcel
// names written on them. This file decides what is in the packet; the
// PDF is put together in components/taxes/taxPacketPdf.ts. Pure; unit
// tested in taxPacket.test.ts.

import { NO_ENTITY } from "@/lib/entities";
import { parcelName } from "@/lib/statementLand";
import { billName } from "@/lib/taxOwners";
import type { LinePlacement } from "@/lib/taxLocate";

export interface PacketDoc {
  id: string;
  entity_id: string; // the statement the file is attached to
  storage_path: string;
  file_name: string;
  content_type: string | null;
}

export interface PacketStatementIn {
  id: string;
  tax_year: number;
  county: string | null;
  account_number: string | null;
  account_kind?: string | null;
  taxpayer_name_printed: string | null;
  entity_id: string | null;
  source_document_id: string | null;
  amount_due: number;
  line_total?: number | null;
  label?: string | null;
  source_pages?: number[] | null;
  located_at?: string | null;
}

export interface PacketLineIn {
  id: string;
  tax_statement_id: string;
  line_no: number;
  tax_year: number;
  line_type: string;
  identifiers: Array<{ kind: string; value: string }> | null;
  appraised_value: number | null;
  market_value?: number | null;
  tax_due: number;
  acres: number | null;
  parcel_id: string | null;
  note_page?: number | null;
  note_x?: number | null;
  note_y?: number | null;
  note_width?: number | null;
}

export interface PacketParcelIn {
  id: string;
  parcel_number: string;
  county: string | null;
  property_id: string;
  acres: number | null;
  name?: string | null;
}

export interface PacketInput {
  year: number;
  entityKey: string; // an entity id, NO_ENTITY, or "" for every entity
  county: string; // "" for every county
  statements: PacketStatementIn[];
  lines: PacketLineIn[];
  parcels: PacketParcelIn[];
  properties: Array<{ id: string; name: string; entity_id: string | null }>;
  payments: Array<{ tax_statement_id: string; amount: number }>;
  docs: PacketDoc[];
}

export interface PacketRow {
  lineId: string;
  kind: "parcel" | "personal" | "unmatched";
  parcelNumber: string; // as on file, else as printed on the bill
  name: string; // the owner's name: the parcel's, else its property's
  property: string;
  acres: number | null;
  appraised: number | null;
  taxDue: number;
  identifiers: Array<{ kind: string; value: string }>;
  placement: LinePlacement | null; // where the name goes on the scan
}

export interface PacketStatement {
  id: string;
  bill: string; // "Lawrence · Account 8080"
  county: string | null;
  taxpayer: string | null;
  covers: string | null;
  amountDue: number;
  paid: number;
  balance: number;
  rows: PacketRow[];
  doc: PacketDoc | null;
  pages: number[] | null; // pages of the file that are this statement, when known
  located: boolean;
}

export interface PacketFile {
  doc: PacketDoc;
  statementIds: string[]; // the packet's statements in this file
  // Pages to include, lowest first; null is the whole file (the
  // statements' pages are not all known yet). The order they print in is
  // packetPageOrder's.
  pages: number[] | null;
  // The file also holds bills that are not in this packet, and their
  // pages cannot be left out until the pages are known.
  holdsOtherBills: boolean;
  located: boolean; // every one of its statements has been searched
}

export interface Packet {
  statements: PacketStatement[];
  files: PacketFile[];
  totals: { due: number; paid: number; balance: number; parcels: number; acres: number };
  // The entity's parcels (in the county) on no bill this year.
  missing: Array<{ parcelNumber: string; name: string; property: string; county: string | null }>;
  names: { placed: number; total: number }; // parcel names with a place on a scan
  noFile: number; // statements with no scan on file
  counties: string[]; // counties with a statement in scope, for the picker
}

// One step of the packet's scanned pages: a page of a stored file, or
// the whole file (page null) when its pages are not known yet.
export interface PacketPageStep {
  file: PacketFile;
  page: number | null;
}

// The scanned pages in the order the packet prints them: statement by
// statement, as the summary lists them, whatever order they were scanned
// in. A file whose pages are not known goes in whole, once, where its
// first statement falls. A page two statements share prints once.
export function packetPageOrder(packet: Packet): PacketPageStep[] {
  const fileOf = new Map<string, PacketFile>();
  for (const f of packet.files) for (const id of f.statementIds) fileOf.set(id, f);
  const done = new Set<string>();
  const steps: PacketPageStep[] = [];
  for (const s of packet.statements) {
    const file = fileOf.get(s.id);
    if (!file) continue;
    const path = file.doc.storage_path;
    if (file.pages === null) {
      if (!done.has(path)) {
        done.add(path);
        steps.push({ file, page: null });
      }
      continue;
    }
    for (const page of s.pages ?? []) {
      const key = `${path}#${page}`;
      if (done.has(key)) continue;
      done.add(key);
      steps.push({ file, page });
    }
  }
  return steps;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const sameCounty = (a: string | null | undefined, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

export function buildPacket(inp: PacketInput): Packet {
  const propertyById = new Map(inp.properties.map((p) => [p.id, p]));
  const parcelById = new Map(inp.parcels.map((p) => [p.id, p]));
  const entityOfProperty = (id: string) => propertyById.get(id)?.entity_id ?? NO_ENTITY;
  const linesByStatement = new Map<string, PacketLineIn[]>();
  for (const l of inp.lines) linesByStatement.set(l.tax_statement_id, [...(linesByStatement.get(l.tax_statement_id) ?? []), l]);
  const statementById = new Map(inp.statements.map((s) => [s.id, s]));
  // Whose tax a line is: the statement's entity, else its parcel's
  // property's, else No entity (the Property Taxes page's rule).
  const entityOfLine = (l: PacketLineIn): string => {
    const header = statementById.get(l.tax_statement_id);
    if (header?.entity_id) return header.entity_id;
    const parcel = l.parcel_id ? parcelById.get(l.parcel_id) : null;
    return parcel ? entityOfProperty(parcel.property_id) : NO_ENTITY;
  };
  const inEntity = (s: PacketStatementIn): boolean => {
    if (!inp.entityKey) return true;
    const lines = linesByStatement.get(s.id) ?? [];
    return lines.length > 0 ? lines.some((l) => entityOfLine(l) === inp.entityKey) : (s.entity_id ?? NO_ENTITY) === inp.entityKey;
  };
  const yearInEntity = inp.statements.filter((s) => s.tax_year === inp.year && inEntity(s));
  const counties = [...new Set(yearInEntity.map((s) => (s.county ?? "").trim()).filter(Boolean))].sort();
  const scoped = yearInEntity
    .filter((s) => !inp.county || sameCounty(s.county, inp.county))
    .sort(
      (a, b) =>
        (a.county ?? "").localeCompare(b.county ?? "") ||
        (a.account_number ?? "").localeCompare(b.account_number ?? "", undefined, { numeric: true }) ||
        a.id.localeCompare(b.id)
    );

  const paidBy = new Map<string, number>();
  for (const p of inp.payments) paidBy.set(p.tax_statement_id, (paidBy.get(p.tax_statement_id) ?? 0) + Number(p.amount));
  const docById = new Map(inp.docs.map((d) => [d.id, d]));

  const statements: PacketStatement[] = scoped.map((s) => {
    const rows: PacketRow[] = (linesByStatement.get(s.id) ?? [])
      .slice()
      .sort((a, b) => a.line_no - b.line_no)
      .map((l) => {
        const parcel = l.parcel_id ? (parcelById.get(l.parcel_id) ?? null) : null;
        const property = parcel ? (propertyById.get(parcel.property_id)?.name ?? "") : "";
        const ids = (l.identifiers ?? []).filter((i) => i && i.value);
        const printed = ids.find((i) => i.kind === "parcel_number")?.value ?? ids.find((i) => i.kind !== "account_number")?.value ?? ids[0]?.value ?? "";
        const kind: PacketRow["kind"] = l.line_type === "personal_property" ? "personal" : parcel ? "parcel" : "unmatched";
        const hasPlace = l.note_page != null && l.note_x != null && l.note_y != null;
        return {
          lineId: l.id,
          kind,
          parcelNumber: parcel?.parcel_number ?? printed,
          name: kind === "personal" ? ((s.label ?? "").trim() || "Personal property") : parcel ? (parcelName(parcel) ?? property) : "",
          property,
          acres: parcel?.acres ?? l.acres ?? null,
          appraised: l.appraised_value ?? l.market_value ?? null,
          taxDue: Number(l.tax_due) || 0,
          identifiers: ids,
          placement: hasPlace
            ? { lineId: l.id, page: Number(l.note_page), x: Number(l.note_x), y: Number(l.note_y), width: Number(l.note_width ?? 0) }
            : null,
        };
      });
    const paid = r2(paidBy.get(s.id) ?? 0);
    const pages = Array.isArray(s.source_pages) && s.source_pages.length > 0 ? s.source_pages.slice().sort((a, b) => a - b) : null;
    return {
      id: s.id,
      bill: billName(s),
      county: s.county,
      taxpayer: s.taxpayer_name_printed,
      covers: (s.label ?? "").trim() || null,
      amountDue: Number(s.amount_due) || 0,
      paid,
      balance: r2(Math.max((Number(s.amount_due) || 0) - paid, 0)),
      rows,
      doc: s.source_document_id ? (docById.get(s.source_document_id) ?? null) : null,
      pages,
      located: !!s.located_at,
    };
  });

  // The scans, one entry per stored file in the order its first
  // statement appears (one upload often holds many statements).
  const inScope = new Set(statements.map((s) => s.id));
  const files: PacketFile[] = [];
  for (const s of statements) {
    if (!s.doc) continue;
    let f = files.find((x) => x.doc.storage_path === s.doc!.storage_path);
    if (!f) {
      f = { doc: s.doc, statementIds: [], pages: [], holdsOtherBills: false, located: true };
      files.push(f);
    }
    f.statementIds.push(s.id);
    if (!s.located) f.located = false;
    if (f.pages !== null) f.pages = s.pages ? [...new Set([...f.pages, ...s.pages])].sort((a, b) => a - b) : null;
  }
  for (const f of files) {
    const others = inp.docs.some((d) => d.storage_path === f.doc.storage_path && !inScope.has(d.entity_id));
    f.holdsOtherBills = f.pages === null && others;
  }

  const covered = new Set(inp.lines.filter((l) => l.tax_year === inp.year && l.line_type === "real_property" && l.parcel_id).map((l) => l.parcel_id!));
  const missing = inp.parcels
    .filter((p) => (!inp.entityKey || entityOfProperty(p.property_id) === inp.entityKey) && (!inp.county || sameCounty(p.county, inp.county)) && !covered.has(p.id))
    .map((p) => ({
      parcelNumber: p.parcel_number,
      name: parcelName(p) ?? "",
      property: propertyById.get(p.property_id)?.name ?? "",
      county: p.county,
    }))
    .sort((a, b) => a.property.localeCompare(b.property) || a.parcelNumber.localeCompare(b.parcelNumber));

  const rows = statements.flatMap((s) => s.rows);
  const nameable = statements.flatMap((s) => (s.doc ? s.rows.filter((r) => r.kind === "parcel" && r.name) : []));
  const parcelRows = rows.filter((r) => r.kind === "parcel");
  return {
    statements,
    files,
    totals: {
      due: r2(statements.reduce((a, s) => a + s.amountDue, 0)),
      paid: r2(statements.reduce((a, s) => a + s.paid, 0)),
      balance: r2(statements.reduce((a, s) => a + s.balance, 0)),
      parcels: parcelRows.length,
      acres: r2(parcelRows.reduce((a, r) => a + (Number(r.acres) || 0), 0)),
    },
    missing,
    names: { placed: nameable.filter((r) => r.placement).length, total: nameable.length },
    noFile: statements.filter((s) => !s.doc).length,
    counties,
  };
}

// The lines the locate read can use to learn a file's pages: every
// statement attached to the stored file, in the packet or not.
export function statementsInFile(docs: PacketDoc[], storagePath: string): string[] {
  return [...new Set(docs.filter((d) => d.storage_path === storagePath).map((d) => d.entity_id))];
}
