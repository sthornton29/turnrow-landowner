// The courthouse packet as one PDF: the parcel summary, then the scanned
// statements with the owner's name for each parcel written beside it.
// What is in the packet comes from lib/taxPacket.ts; where each name
// goes comes from the positions saved on the statement lines
// (lib/taxLocate.ts). Nothing printed on a statement is covered: a name
// is plain text with no box behind it, on paper the reader found blank.
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { formatAcres, formatDate, formatDollars } from "@/lib/format";
import { noteFontSize, notesToDraw, plainText, viewSize, viewToPdf, type NoteToDraw } from "@/lib/taxLocate";
import { packetPageOrder, type Packet, type PacketFile } from "@/lib/taxPacket";
import { Sheet, type SheetColumn, type SheetRow } from "./pdfSheet";

export interface PacketHeading {
  entity: string; // "Albemarle Corporation", or "All entities"
  county: string; // "Lawrence", or "" for every county
  year: number;
  preparedOn: string; // YYYY-MM-DD
}

export interface PacketPdfResult {
  bytes: Uint8Array;
  namesWritten: number;
  pages: number;
  warnings: string[];
}

// The pen: a red a clerk reads as written on, not printed.
const PEN = rgb(0.78, 0.05, 0.12);

const COLS: SheetColumn[] = [
  { label: "Parcel number", w: 50 },
  { label: "Our name", w: 50 },
  { label: "Property", w: 32 },
  { label: "Acres", w: 15, right: true },
  { label: "Appraised", w: 20, right: true },
  { label: "Tax", w: 20.9, right: true },
];

// The summary: every bill in the packet with its parcels, then the
// totals and any parcel that is on no bill.
export function packetSummaryPdf(packet: Packet, h: PacketHeading): ArrayBuffer {
  const sheet = new Sheet();
  const scope = [h.entity, h.county ? `${h.county} County` : "All counties", `Tax year ${h.year}`].join(" · ");
  sheet.title("Property tax summary", `Prepared ${formatDate(h.preparedOn)}`, scope);
  sheet.para(
    `${packet.statements.length} statement${packet.statements.length === 1 ? "" : "s"}, ${packet.totals.parcels} parcel${packet.totals.parcels === 1 ? "" : "s"}, ${formatAcres(packet.totals.acres)} acres. The statements follow this summary, in the same order.`,
    { gray: true }
  );
  for (const s of packet.statements) {
    sheet.heading([s.bill, s.taxpayer, s.covers].filter(Boolean).join(" · "));
    const rows: SheetRow[] = s.rows.map((r) => ({
      cells: [
        r.parcelNumber,
        r.kind === "unmatched" ? "(not matched to a parcel)" : r.name,
        r.property,
        r.acres !== null && r.kind === "parcel" ? formatAcres(r.acres) : "",
        r.appraised !== null ? formatDollars(r.appraised).replace(/\.00$/, "") : "",
        formatDollars(r.taxDue),
      ],
    }));
    rows.push({ cells: ["Statement total", "", "", "", "", formatDollars(s.amountDue)], bold: true, ruleAbove: true });
    if (s.paid > 0.005) {
      rows.push({ cells: [s.balance > 0.005 ? "Paid so far" : "Paid", "", "", "", "", formatDollars(s.paid)], gray: true });
    }
    sheet.table(COLS, rows);
  }
  if (packet.statements.length === 0) sheet.para("No statements are on file for this entity, county and year.");
  sheet.gap(2);
  sheet.totals(
    packet.totals.paid > 0.005
      ? [
          ["Total tax", formatDollars(packet.totals.due)],
          ["Paid so far", formatDollars(packet.totals.paid)],
          ["Balance due", formatDollars(packet.totals.balance)],
        ]
      : [["Total tax due", formatDollars(packet.totals.due)]]
  );
  if (packet.missing.length > 0) {
    sheet.heading(`Parcels with no ${h.year} statement on file`);
    sheet.table(
      [
        { label: "Parcel number", w: 60 },
        { label: "Our name", w: 60 },
        { label: "Property", w: 40 },
        { label: "County", w: 27.9 },
      ],
      packet.missing.map((m) => ({ cells: [m.parcelNumber, m.name, m.property, m.county ?? ""] }))
    );
  }
  return sheet.finish(scope);
}

function drawNote(page: PDFPage, font: PDFFont, note: NoteToDraw, box: { x: number; y: number; width: number; height: number }, rotation: number) {
  const text = plainText(note.text);
  if (!text) return false;
  const view = viewSize(box, rotation);
  const size = noteFontSize(view.height, note.width * view.width, (s) => font.widthOfTextAtSize(text, s));
  // note.y is the middle of the line; the baseline sits a third of the
  // type size below it.
  const at = viewToPdf(note.x, note.y + (size * 0.35) / view.height, box, rotation);
  page.drawText(text, { x: at.x, y: at.y, size, font, color: PEN, rotate: degrees(rotation) });
  return true;
}

// The names to write on one stored file, by page of that file.
function notesForFile(packet: Packet, file: PacketFile): Map<number, NoteToDraw[]> {
  const rows = packet.statements.filter((s) => file.statementIds.includes(s.id)).flatMap((s) => s.rows);
  const placements = rows.filter((r) => r.kind === "parcel" && r.placement && r.name).map((r) => r.placement!);
  const info = new Map(rows.map((r) => [r.lineId, { name: r.name, identifiers: r.identifiers }]));
  const byPage = new Map<number, NoteToDraw[]>();
  for (const n of notesToDraw(placements, info)) byPage.set(n.page, [...(byPage.get(n.page) ?? []), n]);
  return byPage;
}

const isPdfFile = (f: PacketFile) => (f.doc.content_type ?? "").includes("pdf") || f.doc.file_name.toLowerCase().endsWith(".pdf");

export async function buildPacketPdf(args: {
  packet: Packet;
  heading: PacketHeading;
  writeNames: boolean;
  fetchFile: (storagePath: string) => Promise<ArrayBuffer | null>;
}): Promise<PacketPdfResult> {
  const { packet } = args;
  const warnings: string[] = [];
  const out = await PDFDocument.create();
  out.setTitle(`Property tax packet, ${args.heading.entity}, ${args.heading.county || "all counties"}, ${args.heading.year}`);
  const font = await out.embedFont(StandardFonts.HelveticaBold);

  const summary = await PDFDocument.load(packetSummaryPdf(packet, args.heading));
  for (const p of await out.copyPages(summary, summary.getPageIndices())) out.addPage(p);

  // Each stored file is opened once and its pages copied in one pass.
  // They are then added statement by statement, as the summary lists
  // them, whatever order they were scanned in.
  type Source =
    | { pages: Map<number, PDFPage>; all: number[]; notes: Map<number, NoteToDraw[]> }
    | { image: PDFImage; placed: boolean; notes: Map<number, NoteToDraw[]> };
  const sources = new Map<string, Source>();
  for (const file of packet.files) {
    const bytes = await args.fetchFile(file.doc.storage_path);
    if (!bytes) {
      warnings.push(`${file.doc.file_name} could not be opened, so its statements are not in the packet.`);
      continue;
    }
    const notes = args.writeNames ? notesForFile(packet, file) : new Map<number, NoteToDraw[]>();
    if (isPdfFile(file)) {
      let src: PDFDocument;
      try {
        src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      } catch {
        warnings.push(`${file.doc.file_name} could not be read as a PDF, so its statements are not in the packet.`);
        continue;
      }
      const count = src.getPageCount();
      const wanted = (file.pages ?? Array.from({ length: count }, (_, i) => i + 1)).filter((n) => n >= 1 && n <= count);
      const copied = await out.copyPages(src, wanted.map((n) => n - 1));
      sources.set(file.doc.storage_path, { pages: new Map(wanted.map((n, i) => [n, copied[i]])), all: wanted, notes });
    } else {
      try {
        const png = (file.doc.content_type ?? "").includes("png") || file.doc.file_name.toLowerCase().endsWith(".png");
        sources.set(file.doc.storage_path, { image: png ? await out.embedPng(bytes) : await out.embedJpg(bytes), placed: false, notes });
      } catch {
        warnings.push(`${file.doc.file_name} is not a PDF, JPEG or PNG, so it is not in the packet.`);
      }
    }
  }

  let namesWritten = 0;
  for (const step of packetPageOrder(packet)) {
    const source = sources.get(step.file.doc.storage_path);
    if (!source) continue;
    if ("pages" in source) {
      for (const n of step.page === null ? source.all : [step.page]) {
        const page = source.pages.get(n);
        if (!page) continue;
        out.addPage(page);
        const box = page.getCropBox();
        const rotation = page.getRotation().angle;
        for (const note of source.notes.get(n) ?? []) if (drawNote(page, font, note, box, rotation)) namesWritten++;
      }
    } else if (!source.placed) {
      // A photo of a bill: set on a letter page, whole, and written on
      // the same way.
      source.placed = true;
      const { image } = source;
      const landscape = image.width > image.height;
      const pw = landscape ? 792 : 612;
      const ph = landscape ? 612 : 792;
      const scale = Math.min(pw / image.width, ph / image.height);
      const w = image.width * scale;
      const hgt = image.height * scale;
      const box = { x: (pw - w) / 2, y: (ph - hgt) / 2, width: w, height: hgt };
      const page = out.addPage([pw, ph]);
      page.drawImage(image, box);
      for (const note of source.notes.get(1) ?? []) if (drawNote(page, font, note, box, 0)) namesWritten++;
    }
  }
  if (packet.noFile > 0) {
    warnings.push(`${packet.noFile} statement${packet.noFile === 1 ? " has" : "s have"} no scan on file, so ${packet.noFile === 1 ? "it is" : "they are"} in the summary only.`);
  }
  return { bytes: await out.save(), namesWritten, pages: out.getPageCount(), warnings };
}
