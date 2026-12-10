import { describe, expect, it } from "vitest";
import {
  LOCATE_MAX_EDGE,
  LOCATE_MAX_TOKENS,
  locateRenderSize,
  matchBlocksToLines,
  noteFontSize,
  notesToDraw,
  pagesByStatement,
  parseLocatedPage,
  plainText,
  resizedSize,
  shortNumber,
  viewSize,
  viewToPdf,
  type LocateLine,
  type LocatedPage,
} from "@/lib/taxLocate";

const tokens = (w: number, h: number) => Math.ceil(w / 28) * Math.ceil(h / 28);

describe("image size", () => {
  it("draws a letter page as large as the reader takes without shrinking it", () => {
    const s = locateRenderSize(612, 792);
    expect(s).toEqual({ width: 1688, height: 2184 });
    expect(tokens(s.width, s.height)).toBeLessThanOrEqual(LOCATE_MAX_TOKENS);
    // The size it returns is one the reader leaves alone.
    expect(resizedSize(s.width, s.height)).toEqual(s);
  });

  it("handles a sideways page and a long one", () => {
    const wide = locateRenderSize(792, 612);
    expect(wide).toEqual({ width: 2184, height: 1688 });
    const long = locateRenderSize(612, 2000);
    expect(Math.max(long.width, long.height)).toBeLessThanOrEqual(LOCATE_MAX_EDGE);
    expect(tokens(long.width, long.height)).toBeLessThanOrEqual(LOCATE_MAX_TOKENS);
  });

  it("leaves a small image alone", () => {
    expect(resizedSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe("parseLocatedPage", () => {
  it("keeps what is usable and drops the rest", () => {
    const p = parseLocatedPage(
      {
        is_statement: true,
        billing_key: " 8080 ",
        tax_year: 2026,
        blocks: [
          { numbers: ["07-05-15-0-000-002.000-0", "958313"], note_x: 665, note_y: 1050, note_width: 365 },
          { numbers: [], note_x: 10, note_y: 10, note_width: 10 }, // no number
          { numbers: ["1"], note_x: 5000, note_y: 10, note_width: 10 }, // off the page
          { numbers: ["2"], note_x: 1600, note_y: 20, note_width: 900 }, // width runs off the edge
          "junk",
        ],
      },
      3,
      1687,
      2184
    );
    expect(p).toMatchObject({ page: 3, width: 1687, height: 2184, is_statement: true, billing_key: "8080", tax_year: 2026 });
    expect(p.blocks).toHaveLength(2);
    expect(p.blocks[1]).toEqual({ numbers: ["2"], note_x: 1600, note_y: 20, note_width: 87 });
  });

  it("survives a reply that is not an object", () => {
    expect(parseLocatedPage(null, 1, 100, 100)).toMatchObject({ blocks: [], billing_key: null, tax_year: null, is_statement: true });
  });
});

const page = (n: number, key: string | null, blocks: Array<[string[], number, number]>, year: number | null = 2026): LocatedPage => ({
  page: n,
  width: 1000,
  height: 2000,
  is_statement: true,
  billing_key: key,
  tax_year: year,
  blocks: blocks.map(([numbers, x, y]) => ({ numbers, note_x: x, note_y: y, note_width: 200 })),
});
const ln = (id: string, statement: string, parcel: string, ppin: string, account = "8080"): LocateLine => ({
  id,
  tax_statement_id: statement,
  identifiers: [
    { kind: "parcel_number", value: parcel },
    { kind: "ppin", value: ppin },
    { kind: "account_number", value: account },
  ],
});

describe("matchBlocksToLines", () => {
  const lines = [ln("a", "s1", "07-05-15-0-000-002.000-0", "958313"), ln("b", "s1", "02-08-34-0-000-004.000-0", "955992"), ln("c", "s2", "02 04 20 0 002 002.000", "678", "44527")];

  it("ties each block to its line by a printed number, however it is punctuated", () => {
    const placed = matchBlocksToLines(
      [page(1, "8080", [[["07 05 15 0 000 002.000"], 400, 1000], [["955992"], 400, 1300]]), page(2, "44527", [[["678", "02-04-20-0-002-002.000"], 500, 900]])],
      lines
    );
    expect(placed).toEqual([
      { lineId: "a", page: 1, x: 0.4, y: 0.5, width: 0.2 },
      { lineId: "b", page: 1, x: 0.4, y: 0.65, width: 0.2 },
      { lineId: "c", page: 2, x: 0.5, y: 0.45, width: 0.2 },
    ]);
  });

  it("never matches on the account number, which every block of the bill repeats", () => {
    expect(matchBlocksToLines([page(1, "8080", [[["8080"], 400, 1000]])], lines)).toEqual([]);
  });

  it("places a line once, at the first block that names it", () => {
    const placed = matchBlocksToLines([page(1, "8080", [[["958313"], 400, 1000], [["958313"], 400, 1800]])], lines);
    expect(placed).toHaveLength(1);
    expect(placed[0].y).toBe(0.5);
  });

  it("skips a page that is not a statement", () => {
    const p = page(1, null, [[["958313"], 400, 1000]]);
    p.is_statement = false;
    expect(matchBlocksToLines([p], lines)).toEqual([]);
  });
});

describe("pagesByStatement", () => {
  const lines = [ln("a", "s1", "07-05-15-0-000-002.000-0", "958313"), ln("c", "s2", "02 04 20 0 002 002.000", "678", "44527")];
  const statements = [
    { id: "s1", tax_year: 2026, account_number: "8080" },
    { id: "s2", tax_year: 2026, account_number: "44527" },
  ];

  it("gives a statement the pages that print its account and the pages that hold its lines", () => {
    const pages = [page(1, "8080", [[["958313"], 400, 1000]]), page(2, "8080", []), page(3, "44527", [[["678"], 400, 900]]), page(4, null, [])];
    const placed = matchBlocksToLines(pages, lines);
    expect(pagesByStatement(pages, statements, placed, lines)).toEqual(
      new Map([
        ["s1", [1, 2]],
        ["s2", [3]],
      ])
    );
  });

  it("does not give a page to another year's statement on the same account", () => {
    const pages = [page(1, "8080", [], 2025)];
    expect(pagesByStatement(pages, statements, [], lines).size).toBe(0);
  });

  it("leaves a page alone when two statements share the account and year", () => {
    const twins = [...statements, { id: "s3", tax_year: 2026, account_number: "8080" }];
    expect(pagesByStatement([page(1, "8080", [])], twins, [], lines).size).toBe(0);
  });
});

describe("notesToDraw", () => {
  const info = new Map([
    ["a", { name: "L-07 Long Pond", identifiers: [{ kind: "ppin", value: "958313" }] }],
    ["b", { name: "L-04 River North Field", identifiers: [{ kind: "ppin", value: "955992" }] }],
    ["c", { name: "  ", identifiers: [] }],
  ]);

  it("writes each name at its place and leaves out a line with no name", () => {
    const notes = notesToDraw(
      [
        { lineId: "a", page: 1, x: 0.4, y: 0.48, width: 0.2 },
        { lineId: "b", page: 1, x: 0.4, y: 0.61, width: 0.2 },
        { lineId: "c", page: 1, x: 0.4, y: 0.7, width: 0.2 },
      ],
      info
    );
    expect(notes.map((n) => [n.text, n.y])).toEqual([
      ["L-07 Long Pond", 0.48],
      ["L-04 River North Field", 0.61],
    ]);
  });

  it("keeps table rows a line apart in their own places", () => {
    const notes = notesToDraw(
      [
        { lineId: "a", page: 1, x: 0.22, y: 0.4336, width: 0.1 },
        { lineId: "b", page: 1, x: 0.22, y: 0.4505, width: 0.1 },
      ],
      info
    );
    expect(notes.map((n) => n.text)).toEqual(["L-07 Long Pond", "L-04 River North Field"]);
  });

  it("spreads notes that would sit on each other and leads each with its number", () => {
    const notes = notesToDraw(
      [
        { lineId: "a", page: 1, x: 0.4, y: 0.5, width: 0.2 },
        { lineId: "b", page: 1, x: 0.4, y: 0.505, width: 0.2 },
      ],
      info
    );
    expect(notes.map((n) => n.text)).toEqual(["958313: L-07 Long Pond", "955992: L-04 River North Field"]);
    expect(notes[1].y - notes[0].y).toBeCloseTo(0.016);
  });
});

describe("shortNumber", () => {
  it("prefers the PPIN or key, else the end of the parcel number", () => {
    expect(shortNumber([{ kind: "parcel_number", value: "07-05-15-0-000-002.000" }, { kind: "ppin", value: "958313" }])).toBe("958313");
    expect(shortNumber([{ kind: "parcel_number", value: "07 05 15 0 000 002.000" }])).toBe("000-002.000");
    expect(shortNumber([{ kind: "account_number", value: "8080" }])).toBeNull();
  });
});

describe("viewToPdf", () => {
  const box = { x: 0, y: 0, width: 100, height: 200 };

  it("flips top-down to bottom-up on an upright page", () => {
    expect(viewToPdf(0, 0, box, 0)).toEqual({ x: 0, y: 200 });
    expect(viewToPdf(0.25, 0.75, box, 0)).toEqual({ x: 25, y: 50 });
  });

  it("follows the page's rotation", () => {
    // Rotate 90: the stored bottom-left corner is seen at the top left.
    expect(viewToPdf(0, 0, box, 90)).toEqual({ x: 0, y: 0 });
    expect(viewToPdf(0, 1, box, 90)).toEqual({ x: 100, y: 0 });
    expect(viewToPdf(1, 0, box, 90)).toEqual({ x: 0, y: 200 });
    // Rotate 180: the stored bottom-left corner is seen at the top right.
    expect(viewToPdf(1, 0, box, 180)).toEqual({ x: 0, y: 0 });
    // Rotate 270: the stored bottom-left corner is seen at the bottom right.
    expect(viewToPdf(1, 1, box, 270)).toEqual({ x: 0, y: 0 });
    expect(viewToPdf(0, 1, box, 270)).toEqual({ x: 0, y: 200 });
    expect(viewToPdf(0, 0, box, -90)).toEqual(viewToPdf(0, 0, box, 270));
  });

  it("respects a crop box that does not start at zero", () => {
    expect(viewToPdf(0, 1, { x: 10, y: 20, width: 100, height: 200 }, 0)).toEqual({ x: 10, y: 20 });
  });

  it("gives the seen size", () => {
    expect(viewSize(box, 0)).toEqual({ width: 100, height: 200 });
    expect(viewSize(box, 90)).toEqual({ width: 200, height: 100 });
  });
});

describe("text", () => {
  it("makes a name the PDF font can write", () => {
    expect(plainText("  Smith’s “Bottom” – North \u{1F33E}")).toBe("Smith's \"Bottom\" - North");
    expect(plainText("Café 40")).toBe("Café 40");
  });

  it("sizes a note to the page and shrinks it to the space", () => {
    const widthOf = (size: number) => size * 8; // 8 units of width per point
    expect(noteFontSize(792, 200, widthOf)).toBeCloseTo(10.692);
    expect(noteFontSize(792, 60, widthOf)).toBeLessThanOrEqual(7.5);
    expect(noteFontSize(792, 10, widthOf)).toBeGreaterThanOrEqual(6.19);
    expect(noteFontSize(300, 500, widthOf)).toBe(7.5);
  });
});
