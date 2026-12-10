// WHERE A PARCEL'S NAME GOES ON A SCANNED TAX STATEMENT.
//
// The family writes its own name for each parcel on the county's bill by
// hand ("L-07 Long Pond" beside the parcel block). The courthouse packet
// does the same on a copy of the scan. The scans carry no text, so each
// page is drawn to an image in the browser and the reader is asked where
// every parcel block sits and where a short note fits beside it
// (/api/extract kind tax_locate). This file holds everything about that
// which is not the model call: the image size to send, matching the
// blocks the reader found to the statement lines on file, and the
// placement rules. Pure; unit tested in taxLocate.test.ts.

import { identifiersEqual } from "@/lib/taxIdentifiers";

// ---------------------------------------------------------------- image size
//
// Coordinates come back in pixels of the image the model actually saw. An
// image over the model's limits is shrunk first, which would shift every
// coordinate, so pages are drawn at exactly the largest size that is not
// shrunk. The limits are the high-resolution tier's (Claude 4.7 and
// later): 2576 px on the long edge and 4784 visual tokens, one token per
// 28 x 28 px.
export const LOCATE_MAX_EDGE = 2576;
export const LOCATE_MAX_TOKENS = 4784;

// Half-to-even rounding, as the service rounds.
function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

// The size an image of width x height is processed at: itself when it
// fits, else the largest size of the same shape that does.
export function resizedSize(
  width: number,
  height: number,
  maxEdge: number = LOCATE_MAX_EDGE,
  maxTokens: number = LOCATE_MAX_TOKENS
): { width: number; height: number } {
  const fits = (w: number, h: number) =>
    Math.ceil(w / 28) * 28 <= maxEdge && Math.ceil(h / 28) * 28 <= maxEdge && Math.ceil(w / 28) * Math.ceil(h / 28) <= maxTokens;
  if (fits(width, height)) return { width, height };
  if (height > width) {
    const r = resizedSize(height, width, maxEdge, maxTokens);
    return { width: r.height, height: r.width };
  }
  const aspect = width / height;
  let lo = 1; // always fits
  let hi = width; // never fits
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid, Math.max(roundHalfEven(mid / aspect), 1))) lo = mid;
    else hi = mid;
  }
  return { width: lo, height: Math.max(roundHalfEven(lo / aspect), 1) };
}

// The pixel size to draw a page at, from its size in points: as large as
// the reader takes without shrinking it (about 200 dots per inch for a
// letter page), never more than 4x the page.
export function locateRenderSize(pageWidthPt: number, pageHeightPt: number): { width: number; height: number } {
  const w = Math.max(1, Math.round(pageWidthPt * 4));
  const h = Math.max(1, Math.round(pageHeightPt * 4));
  return resizedSize(w, h);
}

// ---------------------------------------------------------------- what the reader returns

// One parcel block (or table row) the reader found on a page, in pixels
// of the image it was sent.
export interface LocatedBlock {
  numbers: string[]; // every identifying number printed in the block
  note_x: number; // where a short note naming the parcel starts (left end)
  note_y: number; // its vertical middle
  note_width: number; // blank width available to the right of note_x
}

export interface LocatedPage {
  page: number; // 1-based page of the stored file
  width: number; // image size the coordinates are in
  height: number;
  is_statement: boolean;
  billing_key: string | null; // the account / bill number printed on the page
  tax_year: number | null;
  blocks: LocatedBlock[];
}

// Reads one reply into a LocatedPage, dropping anything out of range: a
// note outside the image is no use, and a block with no number cannot be
// tied to a line.
export function parseLocatedPage(raw: unknown, page: number, width: number, height: number): LocatedPage {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const blocksRaw = Array.isArray(o.blocks) ? (o.blocks as unknown[]) : [];
  const blocks: LocatedBlock[] = [];
  for (const b of blocksRaw) {
    if (!b || typeof b !== "object") continue;
    const r = b as Record<string, unknown>;
    const numbers = Array.isArray(r.numbers) ? r.numbers.map((n) => String(n ?? "").trim()).filter(Boolean) : [];
    const x = Number(r.note_x);
    const y = Number(r.note_y);
    if (numbers.length === 0 || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < 0 || y < 0 || x > width || y > height) continue;
    const w = Number(r.note_width);
    blocks.push({
      numbers,
      note_x: x,
      note_y: y,
      note_width: Number.isFinite(w) && w > 0 ? Math.min(w, width - x) : width - x,
    });
  }
  const year = Number(o.tax_year);
  return {
    page,
    width,
    height,
    is_statement: o.is_statement !== false,
    billing_key: typeof o.billing_key === "string" && o.billing_key.trim() ? o.billing_key.trim() : null,
    tax_year: Number.isInteger(year) && year > 1900 ? year : null,
    blocks,
  };
}

// ---------------------------------------------------------------- matching

export interface LocateLine {
  id: string;
  tax_statement_id: string;
  identifiers: Array<{ kind: string; value: string }>;
}

export interface LocateStatement {
  id: string;
  tax_year: number;
  account_number: string | null;
}

// Where a line's name goes, as saved on the line (migration 0057):
// fractions of the page, so it holds whatever size the page is drawn at.
export interface LinePlacement {
  lineId: string;
  page: number;
  x: number; // 0..1 from the left edge
  y: number; // 0..1 from the top edge
  width: number; // 0..1, blank width available
}

// Numbers that tie a block to one parcel. An account number repeats on
// every block of a whole-account bill, so it never decides a match.
const WEAK_KINDS = new Set(["account_number", "receipt_number", "bill_number", "duplicate_number", "other"]);

function strongValues(ids: Array<{ kind: string; value: string }>): string[] {
  return ids.filter((i) => i.value && !WEAK_KINDS.has(String(i.kind))).map((i) => i.value);
}

// Ties each located block to a statement line by a printed number they
// share (parcel number, PPIN, key...). A line takes the first block that
// matches it; a block that matches no line, or a line already placed, is
// left out. Lines are the statements' lines whose bills are in this file.
export function matchBlocksToLines(pages: LocatedPage[], lines: LocateLine[]): LinePlacement[] {
  const out: LinePlacement[] = [];
  const taken = new Set<string>();
  for (const p of pages) {
    if (!p.is_statement || p.width <= 0 || p.height <= 0) continue;
    for (const b of p.blocks) {
      const hit = lines.find((l) => !taken.has(l.id) && strongValues(l.identifiers).some((v) => b.numbers.some((n) => identifiersEqual(v, n))));
      if (!hit) continue;
      taken.add(hit.id);
      out.push({
        lineId: hit.id,
        page: p.page,
        x: clamp01(b.note_x / p.width),
        y: clamp01(b.note_y / p.height),
        width: clamp01(b.note_width / p.width),
      });
    }
  }
  return out;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

// Which pages of the file belong to each statement: a page whose printed
// account or bill number is the statement's (same tax year when the page
// prints one), plus any page that holds one of its lines. Pages are
// returned in file order.
export function pagesByStatement(
  pages: LocatedPage[],
  statements: LocateStatement[],
  placements: LinePlacement[],
  lines: LocateLine[]
): Map<string, number[]> {
  const out = new Map<string, Set<number>>();
  const add = (sid: string, page: number) => {
    const set = out.get(sid) ?? new Set<number>();
    set.add(page);
    out.set(sid, set);
  };
  const statementOfLine = new Map(lines.map((l) => [l.id, l.tax_statement_id]));
  for (const pl of placements) {
    const sid = statementOfLine.get(pl.lineId);
    if (sid) add(sid, pl.page);
  }
  for (const p of pages) {
    if (!p.is_statement || !p.billing_key) continue;
    const hits = statements.filter(
      (s) => s.account_number && identifiersEqual(s.account_number, p.billing_key) && (p.tax_year === null || p.tax_year === s.tax_year)
    );
    // Two statements on one account and year cannot be told apart by the
    // page header; the lines decide those.
    if (hits.length === 1) add(hits[0].id, p.page);
  }
  return new Map([...out].map(([sid, set]) => [sid, [...set].sort((a, b) => a - b)]));
}

// ---------------------------------------------------------------- what gets written

// The short number that says which row a note is for, used when two
// notes on a page sit too close to tell apart by position (a county that
// lists parcels as rows of a table): the PPIN or key when the line has
// one, else the end of the parcel number.
export function shortNumber(identifiers: Array<{ kind: string; value: string }>): string | null {
  const pick = (kinds: string[]) => identifiers.find((i) => kinds.includes(String(i.kind)) && i.value)?.value ?? null;
  const short = pick(["ppin", "pin", "key_number"]);
  if (short) return short.trim();
  const parcel = pick(["parcel_number", "apn"]);
  if (!parcel) return null;
  const parts = parcel.trim().split(/[\s-]+/).filter(Boolean);
  return parts.length > 2 ? parts.slice(-2).join("-") : parcel.trim();
}

// Notes on one page closer together than this (as a fraction of the page
// height) would sit on top of each other: they are spread a line apart
// and told apart by their number. A note is about 0.0135 of the page
// tall, so rows of a table a normal line apart keep their own places.
export const CROWDED_GAP = 0.014;

export interface NoteToDraw {
  lineId: string;
  page: number;
  x: number;
  y: number;
  width: number;
  text: string;
}

// The notes for one statement's pages. Each placed line with a name gets
// its name at its place; where two notes on a page crowd each other,
// every note on that page leads with its short number ("2471: Cottontown")
// and they are spread a line apart so none sits on another.
export function notesToDraw(
  placements: LinePlacement[],
  lineInfo: Map<string, { name: string | null; identifiers: Array<{ kind: string; value: string }> }>,
  lineHeight: number = 0.016
): NoteToDraw[] {
  const byPage = new Map<number, LinePlacement[]>();
  for (const p of placements) {
    const info = lineInfo.get(p.lineId);
    if (!info || !(info.name ?? "").trim()) continue;
    byPage.set(p.page, [...(byPage.get(p.page) ?? []), p]);
  }
  const out: NoteToDraw[] = [];
  for (const [page, list] of byPage) {
    const sorted = list.slice().sort((a, b) => a.y - b.y || a.x - b.x);
    // Side by side is fine; one on top of another is not.
    const crowded = sorted.some((p, i) => i > 0 && p.y - sorted[i - 1].y < CROWDED_GAP && Math.abs(p.x - sorted[i - 1].x) < 0.25);
    let lastY = -1;
    for (const p of sorted) {
      const info = lineInfo.get(p.lineId)!;
      const name = (info.name ?? "").trim();
      const num = crowded ? shortNumber(info.identifiers) : null;
      // Crowded notes step down a line at a time from the first.
      const y = crowded && lastY >= 0 && p.y - lastY < lineHeight ? lastY + lineHeight : p.y;
      lastY = y;
      out.push({ lineId: p.lineId, page, x: p.x, y: Math.min(y, 0.985), width: p.width, text: num ? `${num}: ${name}` : name });
    }
  }
  return out;
}

// ---------------------------------------------------------------- onto the PDF page

// A place on the page AS IT IS SEEN (fractions from the top left corner)
// in the PDF's own coordinates, which start at the bottom left of the
// page as it was stored and know nothing of a /Rotate entry. A scan
// stored sideways with Rotate 90 is seen upright, so what is seen and
// what is stored differ by that turn. box is the page's crop box;
// rotation is its /Rotate in degrees clockwise. Text drawn at the result
// must be turned by the same angle to read level.
export function viewToPdf(
  x: number,
  y: number,
  box: { x: number; y: number; width: number; height: number },
  rotation: number
): { x: number; y: number } {
  const r = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
  const W = box.width;
  const H = box.height;
  if (r === 90) return { x: box.x + y * W, y: box.y + x * H };
  if (r === 180) return { x: box.x + W - x * W, y: box.y + y * H };
  if (r === 270) return { x: box.x + W - y * W, y: box.y + H - x * H };
  return { x: box.x + x * W, y: box.y + H - y * H };
}

// The size of the page as it is seen, in points.
export function viewSize(box: { width: number; height: number }, rotation: number): { width: number; height: number } {
  const r = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
  return r === 90 || r === 270 ? { width: box.height, height: box.width } : { width: box.width, height: box.height };
}

// The PDF's built-in fonts can only write Latin text; anything else
// makes the write fail. Curly quotes and long dashes become plain ones
// and whatever is still outside the font is dropped.
export function plainText(text: string): string {
  return text
    .replace(/[‘’′]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/[‐-―]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, "")
    .trim();
}

// Type size for a note: about a hand's writing on a letter page, smaller
// when the blank space beside the parcel is narrow, never unreadable.
// widthOf(size) is the text's width at that size, in points.
export function noteFontSize(viewHeightPt: number, availablePt: number, widthOf: (size: number) => number): number {
  let size = Math.min(12, Math.max(7.5, viewHeightPt * 0.0135));
  while (size > 6.5 && availablePt > 0 && widthOf(size) > availablePt) size -= 0.5;
  return size;
}
