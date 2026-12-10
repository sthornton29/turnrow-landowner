import { describe, expect, it } from "vitest";
import { NO_ENTITY } from "@/lib/entities";
import { buildPacket, packetPageOrder, statementsInFile, type PacketInput, type PacketLineIn, type PacketStatementIn } from "@/lib/taxPacket";

const st = (id: string, over: Partial<PacketStatementIn> = {}): PacketStatementIn => ({
  id,
  tax_year: 2026,
  county: "Lawrence",
  account_number: "8080",
  account_kind: "account_number",
  taxpayer_name_printed: "ALBEMARLE CORP",
  entity_id: "alb",
  source_document_id: `doc-${id}`,
  amount_due: 100,
  line_total: 100,
  ...over,
});
const ln = (id: string, statement: string, parcel: string | null, tax: number, over: Partial<PacketLineIn> = {}): PacketLineIn => ({
  id,
  tax_statement_id: statement,
  line_no: 1,
  tax_year: 2026,
  line_type: "real_property",
  identifiers: [
    { kind: "account_number", value: "8080" },
    { kind: "parcel_number", value: `printed-${id}` },
  ],
  appraised_value: 1000,
  tax_due: tax,
  acres: null,
  parcel_id: parcel,
  ...over,
});

function base(): PacketInput {
  return {
    year: 2026,
    entityKey: "alb",
    county: "Lawrence",
    properties: [
      { id: "river", name: "River", entity_id: "alb" },
      { id: "pond", name: "Long Pond", entity_id: "alb" },
      { id: "edge", name: "Edgehill", entity_id: "vlm" },
    ],
    parcels: [
      { id: "p1", parcel_number: "02-08-34-0-000-004.000", county: "Lawrence", property_id: "river", acres: 40, name: "L-04 River North Field" },
      { id: "p2", parcel_number: "07-05-15-0-000-002.000", county: "Lawrence", property_id: "pond", acres: 110.5, name: null },
      { id: "p3", parcel_number: "07-09-30-3-102-030.000", county: "Lawrence", property_id: "river", acres: 2, name: "L-22 Town Lot" },
      { id: "p4", parcel_number: "02 04 20 0 002 002.000", county: "Morgan", property_id: "river", acres: 30, name: "Trinity" },
      { id: "p5", parcel_number: "11-11", county: "Lawrence", property_id: "edge", acres: 80, name: "Edgehill" },
    ],
    statements: [st("s1", { amount_due: 175, line_total: 175, source_pages: [1, 2] }), st("s2", { county: "Morgan", account_number: "678", account_kind: "key_number", amount_due: 151.59 })],
    lines: [
      ln("a", "s1", "p2", 148.5, { line_no: 2, note_page: 1, note_x: 0.39, note_y: 0.48, note_width: 0.2 }),
      ln("b", "s1", "p1", 26.5, { line_no: 1 }),
      ln("c", "s2", "p4", 151.59),
    ],
    payments: [{ tax_statement_id: "s1", amount: 75 }],
    docs: [
      { id: "doc-s1", entity_id: "s1", storage_path: "org/a.pdf", file_name: "a.pdf", content_type: "application/pdf" },
      { id: "doc-s2", entity_id: "s2", storage_path: "org/m.pdf", file_name: "m.pdf", content_type: "application/pdf" },
    ],
  };
}

describe("buildPacket", () => {
  it("lists one entity's bills in one county, each parcel with the owner's name", () => {
    const p = buildPacket(base());
    expect(p.statements.map((s) => s.id)).toEqual(["s1"]);
    expect(p.counties).toEqual(["Lawrence", "Morgan"]);
    const s = p.statements[0];
    expect(s).toMatchObject({ bill: "Lawrence · Account 8080", amountDue: 175, paid: 75, balance: 100, pages: [1, 2] });
    // Line order, the parcel's name, and the property's name where the parcel has none.
    expect(s.rows.map((r) => [r.parcelNumber, r.name, r.property, r.acres, r.taxDue])).toEqual([
      ["02-08-34-0-000-004.000", "L-04 River North Field", "River", 40, 26.5],
      ["07-05-15-0-000-002.000", "Long Pond", "Long Pond", 110.5, 148.5],
    ]);
    expect(s.rows[1].placement).toEqual({ lineId: "a", page: 1, x: 0.39, y: 0.48, width: 0.2 });
    expect(s.rows[0].placement).toBeNull();
    expect(p.totals).toEqual({ due: 175, paid: 75, balance: 100, parcels: 2, acres: 150.5 });
    expect(p.names).toEqual({ placed: 1, total: 2 });
  });

  it("names the entity's parcels in the county that are on no bill", () => {
    const p = buildPacket(base());
    expect(p.missing).toEqual([{ parcelNumber: "07-09-30-3-102-030.000", name: "L-22 Town Lot", property: "River", county: "Lawrence" }]);
  });

  it("takes every county when none is chosen, in county then account order", () => {
    const p = buildPacket({ ...base(), county: "" });
    expect(p.statements.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(p.files.map((f) => [f.doc.storage_path, f.pages])).toEqual([
      ["org/a.pdf", [1, 2]],
      ["org/m.pdf", null],
    ]);
  });

  it("keeps a bill with no entity under its parcels' entity, and No entity when there is none", () => {
    const inp = base();
    inp.statements[0].entity_id = null;
    expect(buildPacket(inp).statements.map((s) => s.id)).toEqual(["s1"]);
    inp.lines = inp.lines.map((l) => (l.tax_statement_id === "s1" ? { ...l, parcel_id: null } : l));
    expect(buildPacket(inp).statements).toEqual([]);
    const none = buildPacket({ ...inp, entityKey: NO_ENTITY });
    expect(none.statements.map((s) => s.id)).toEqual(["s1"]);
    expect(none.statements[0].rows.map((r) => [r.kind, r.parcelNumber, r.name])).toEqual([
      ["unmatched", "printed-b", ""],
      ["unmatched", "printed-a", ""],
    ]);
  });

  it("names a personal property line by what the bill covers", () => {
    const inp = base();
    inp.statements.push(st("s3", { account_number: "9001", label: "Shop contents", amount_due: 40 }));
    inp.lines.push(ln("d", "s3", null, 40, { line_type: "personal_property", identifiers: [{ kind: "account_number", value: "9001" }] }));
    const s = buildPacket(inp).statements.find((x) => x.id === "s3")!;
    expect(s.rows[0]).toMatchObject({ kind: "personal", name: "Shop contents", parcelNumber: "9001" });
    expect(s.doc).toBeNull();
  });

  it("puts statements that share a scan in one file and unions their pages", () => {
    const inp = base();
    inp.statements.push(st("s4", { account_number: "8081", source_document_id: "doc-s4", source_pages: [5] }));
    inp.lines.push(ln("e", "s4", "p3", 10));
    inp.docs.push({ id: "doc-s4", entity_id: "s4", storage_path: "org/a.pdf", file_name: "a.pdf", content_type: "application/pdf" });
    const p = buildPacket(inp);
    expect(p.files).toHaveLength(1);
    expect(p.files[0]).toMatchObject({ statementIds: ["s1", "s4"], pages: [1, 2, 5], holdsOtherBills: false });
  });

  it("includes the whole file, and says it holds other bills, until the pages are known", () => {
    const inp = base();
    inp.statements[0].source_pages = null;
    // Another entity's bill in the same scan.
    inp.statements.push(st("s5", { entity_id: "vlm", account_number: "8060", source_document_id: "doc-s5" }));
    inp.lines.push(ln("f", "s5", "p5", 10));
    inp.docs.push({ id: "doc-s5", entity_id: "s5", storage_path: "org/a.pdf", file_name: "a.pdf", content_type: "application/pdf" });
    const p = buildPacket(inp);
    expect(p.statements.map((s) => s.id)).toEqual(["s1"]);
    expect(p.files[0]).toMatchObject({ pages: null, holdsOtherBills: true, located: false });
    expect(statementsInFile(inp.docs, "org/a.pdf")).toEqual(["s1", "s5"]);
  });

  it("counts statements with no scan and leaves their parcels out of the names to place", () => {
    const inp = base();
    inp.docs = [];
    const p = buildPacket(inp);
    expect(p.noFile).toBe(1);
    expect(p.files).toEqual([]);
    expect(p.names).toEqual({ placed: 0, total: 0 });
  });
});

describe("packetPageOrder", () => {
  const two = (over: Partial<PacketInput> = {}): PacketInput => {
    const inp = base();
    return {
      ...inp,
      // Account 51550 was scanned last and account 311600 first.
      statements: [
        st("s1", { account_number: "51550", source_pages: [6] }),
        st("s2", { account_number: "311600", source_pages: [1, 2] }),
        st("s3", { account_number: "60000", source_pages: [1] }),
      ],
      lines: [ln("a", "s1", "p1", 100), ln("b", "s2", "p2", 100), ln("c", "s3", "p3", 100)],
      docs: [
        { id: "doc-s1", entity_id: "s1", storage_path: "org/a.pdf", file_name: "a.pdf", content_type: "application/pdf" },
        { id: "doc-s2", entity_id: "s2", storage_path: "org/a.pdf", file_name: "a.pdf", content_type: "application/pdf" },
        { id: "doc-s3", entity_id: "s3", storage_path: "org/b.pdf", file_name: "b.pdf", content_type: "application/pdf" },
      ],
      ...over,
    };
  };

  it("prints the scanned pages statement by statement, as the summary lists them", () => {
    const p = buildPacket(two());
    expect(p.statements.map((s) => s.id)).toEqual(["s1", "s3", "s2"]);
    // a.pdf holds the first and the last statement; b.pdf falls between them.
    expect(packetPageOrder(p).map((x) => [x.file.doc.file_name, x.page])).toEqual([
      ["a.pdf", 6],
      ["b.pdf", 1],
      ["a.pdf", 1],
      ["a.pdf", 2],
    ]);
    // The file's own list stays lowest first, for the screen and the search.
    expect(p.files.find((f) => f.doc.file_name === "a.pdf")?.pages).toEqual([1, 2, 6]);
  });

  it("puts a file whose pages are not known in whole, once, and a shared page once", () => {
    const inp = two();
    inp.statements[1] = st("s2", { account_number: "311600" });
    expect(packetPageOrder(buildPacket(inp)).map((x) => [x.file.doc.file_name, x.page])).toEqual([
      ["a.pdf", null],
      ["b.pdf", 1],
    ]);
    const shared = two();
    shared.statements[1] = st("s2", { account_number: "311600", source_pages: [6, 7] });
    expect(packetPageOrder(buildPacket(shared)).map((x) => [x.file.doc.file_name, x.page])).toEqual([
      ["a.pdf", 6],
      ["b.pdf", 1],
      ["a.pdf", 7],
    ]);
  });
});
