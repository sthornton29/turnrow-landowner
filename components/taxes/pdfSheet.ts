// A letter page to write on: the title block, headings, paragraphs and
// tables the tax PDFs share (courthouse packet summary, reimbursement
// request, accountant's report), in the print system's style (pine
// headings, letter portrait). jsPDF direct-draw; no figures are worked
// out here.
import { jsPDF } from "jspdf";

export const PAGE = { w: 215.9, h: 279.4 }; // Letter portrait, mm
export const MARGIN = 14;
export const CONTENT_W = PAGE.w - MARGIN * 2;
const PINE: [number, number, number] = [20, 83, 45];
const GRAY: [number, number, number] = [95, 95, 95];
const INK: [number, number, number] = [30, 30, 30];
const TOP = 18;
const BOTTOM = PAGE.h - 18;

export interface SheetColumn {
  label: string;
  w: number; // mm
  right?: boolean;
}

export interface SheetRow {
  cells: string[];
  bold?: boolean; // a subtotal or total
  gray?: boolean; // a note row
  ruleAbove?: boolean;
}

export class Sheet {
  readonly pdf: jsPDF;
  y = TOP;

  constructor() {
    this.pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "letter" });
  }

  ensureRoom(needed: number): boolean {
    if (this.y + needed <= BOTTOM) return false;
    this.pdf.addPage();
    this.y = TOP;
    return true;
  }

  // Title on the left, a short note (the date) on the right, then the
  // scope line under it.
  title(text: string, right: string, scope: string) {
    const { pdf } = this;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(16);
    pdf.setTextColor(...PINE);
    pdf.text(text, MARGIN, this.y);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(...GRAY);
    pdf.text(right, PAGE.w - MARGIN, this.y, { align: "right" });
    this.y += 6.5;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(11);
    pdf.setTextColor(...INK);
    const lines = pdf.splitTextToSize(scope, CONTENT_W) as string[];
    pdf.text(lines, MARGIN, this.y);
    this.y += lines.length * 4.8 + 3;
  }

  heading(text: string) {
    const { pdf } = this;
    this.ensureRoom(16);
    this.y += 2;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(11);
    pdf.setTextColor(...PINE);
    const lines = pdf.splitTextToSize(text, CONTENT_W) as string[];
    pdf.text(lines, MARGIN, this.y);
    this.y += lines.length * 4.6 + 1.2;
  }

  para(text: string, opts: { size?: number; bold?: boolean; gray?: boolean; indent?: number } = {}) {
    const { pdf } = this;
    const size = opts.size ?? 9;
    pdf.setFont("helvetica", opts.bold ? "bold" : "normal");
    pdf.setFontSize(size);
    const lh = size * 0.43;
    for (const chunk of text.split("\n")) {
      const lines = pdf.splitTextToSize(chunk, CONTENT_W - (opts.indent ?? 0)) as string[];
      for (const line of lines) {
        this.ensureRoom(lh + 1);
        pdf.setFont("helvetica", opts.bold ? "bold" : "normal");
        pdf.setFontSize(size);
        pdf.setTextColor(...(opts.gray ? GRAY : INK));
        pdf.text(line, MARGIN + (opts.indent ?? 0), this.y);
        this.y += lh;
      }
    }
    this.y += 1.8;
  }

  gap(mm: number) {
    this.y += mm;
  }

  // A table whose cells wrap inside their columns. The header repeats
  // when the table runs onto another page.
  table(cols: SheetColumn[], rows: SheetRow[]) {
    const { pdf } = this;
    const header = () => {
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(7);
      pdf.setTextColor(...GRAY);
      let x = MARGIN;
      for (const c of cols) {
        pdf.text(c.label.toUpperCase(), c.right ? x + c.w - 1 : x, this.y, c.right ? { align: "right" } : undefined);
        x += c.w;
      }
      this.y += 1.6;
      pdf.setDrawColor(200, 200, 200);
      pdf.setLineWidth(0.2);
      pdf.line(MARGIN, this.y, MARGIN + CONTENT_W, this.y);
      this.y += 3.6;
    };
    this.ensureRoom(14);
    header();
    for (const r of rows) {
      pdf.setFont("helvetica", r.bold ? "bold" : "normal");
      pdf.setFontSize(8.5);
      // A left-hand cell may run on into the empty cells after it, so a
      // total's label ("Ann's share") is not squeezed into one column.
      const room = (i: number) => {
        let w = cols[i].w;
        if (cols[i].right) return w;
        for (let k = i + 1; k < cols.length && !(r.cells[k] ?? ""); k++) w += cols[k].w;
        return w;
      };
      const wrapped = cols.map((c, i) => pdf.splitTextToSize(r.cells[i] ?? "", room(i) - 2) as string[]);
      const height = Math.max(1, ...wrapped.map((w) => w.length)) * 3.7 + 1;
      if (this.ensureRoom(height + (r.ruleAbove ? 2 : 0))) header();
      if (r.ruleAbove) {
        this.y += 1;
        pdf.setDrawColor(200, 200, 200);
        pdf.setLineWidth(0.2);
        pdf.line(MARGIN, this.y - 3.6, MARGIN + CONTENT_W, this.y - 3.6);
      }
      pdf.setFont("helvetica", r.bold ? "bold" : "normal");
      pdf.setFontSize(8.5);
      pdf.setTextColor(...(r.gray ? GRAY : INK));
      let x = MARGIN;
      cols.forEach((c, i) => {
        pdf.text(wrapped[i], c.right ? x + c.w - 1 : x, this.y, c.right ? { align: "right" } : undefined);
        x += c.w;
      });
      this.y += height;
    }
    this.y += 2;
  }

  // Label and amount pairs set to the right, the last one bold: the
  // totals under a table.
  totals(pairs: Array<[string, string]>) {
    const { pdf } = this;
    this.ensureRoom(pairs.length * 5 + 4);
    pairs.forEach(([label, value], i) => {
      const last = i === pairs.length - 1;
      pdf.setFont("helvetica", last ? "bold" : "normal");
      pdf.setFontSize(last ? 10.5 : 9.5);
      pdf.setTextColor(...INK);
      pdf.text(label, PAGE.w - MARGIN - 38, this.y, { align: "right" });
      pdf.text(value, PAGE.w - MARGIN - 1, this.y, { align: "right" });
      this.y += last ? 6 : 5;
    });
    this.y += 1;
  }

  // The footer on every page, written last so the page count is known.
  finish(footer: string): ArrayBuffer {
    const { pdf } = this;
    const pages = pdf.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      pdf.setPage(p);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(7.5);
      pdf.setTextColor(...GRAY);
      pdf.text(footer, MARGIN, PAGE.h - 9);
      pdf.text(`Page ${p} of ${pages}`, PAGE.w - MARGIN, PAGE.h - 9, { align: "right" });
    }
    return pdf.output("arraybuffer");
  }
}

// Hands a finished PDF to the browser as a download.
export function downloadPdf(bytes: Uint8Array | ArrayBuffer, fileName: string): string {
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return url;
}

// A file name the operating system takes, from words a person chose.
export function safeFileName(text: string): string {
  return text.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
}
