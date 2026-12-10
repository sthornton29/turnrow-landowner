// PDFs for tax an owner paid personally: the reimbursement request a
// co-owner is handed, and the accountant's report with the receipts
// behind it. Every figure comes from lib/taxOwners.ts; nothing is worked
// out here.
import { PDFDocument } from "pdf-lib";
import { formatDate, formatDollars } from "@/lib/format";
import type { AccountantOwner, AccountantReport, OwedGroup } from "@/lib/taxOwners";
import { Sheet } from "./pdfSheet";

const pct = (n: number) => `${Number(Number(n).toFixed(4))}%`;

// What one co-owner owes the owner who paid the county.
export function reimbursementRequestPdf(args: {
  group: OwedGroup;
  payer: string;
  ower: string;
  scope: string; // "Tax year 2026" or "All tax years"
  preparedOn: string;
}): ArrayBuffer {
  const { group: g, payer, ower } = args;
  const sheet = new Sheet();
  const scope = `${ower} to ${payer} · ${args.scope}`;
  sheet.title("Property tax reimbursement", `Prepared ${formatDate(args.preparedOn)}`, scope);
  sheet.para(
    `${payer} paid the county the property tax on the land below. ${ower}'s share of each payment, by ownership share of the property, is listed.`
  );
  sheet.table(
    [
      { label: "Paid", w: 23 },
      { label: "Tax year", w: 15 },
      { label: "Bill", w: 44 },
      { label: "Property", w: 40 },
      { label: "Tax paid on it", w: 26, right: true },
      { label: "Share", w: 16, right: true },
      { label: "Amount", w: 23.9, right: true },
    ],
    [
      ...g.lines.map((l) => ({
        cells: [
          formatDate(l.paidDate),
          String(l.taxYear),
          [l.bill, l.method].filter(Boolean).join(", "),
          l.propertyName,
          formatDollars(l.propertyTax),
          pct(l.pct),
          formatDollars(l.owed),
        ],
      })),
      { cells: [`${ower}'s share`, "", "", "", "", "", formatDollars(g.owed)], bold: true, ruleAbove: true },
    ]
  );
  if (g.reimbursements.length > 0) {
    sheet.heading("Paid back so far");
    sheet.table(
      [
        { label: "Date", w: 30 },
        { label: "How", w: 127.9 },
        { label: "Amount", w: 30, right: true },
      ],
      g.reimbursements.map((r) => ({ cells: [formatDate(r.paid_date), [r.method, r.memo].filter(Boolean).join(" · "), formatDollars(r.amount)] }))
    );
  }
  sheet.gap(2);
  sheet.totals(
    g.reimbursed > 0.005
      ? [
          ["Share of tax paid", formatDollars(g.owed)],
          ["Paid back so far", formatDollars(g.reimbursed)],
          [`Balance due to ${payer}`, formatDollars(g.balance)],
        ]
      : [[`Due to ${payer}`, formatDollars(g.balance)]]
  );
  return sheet.finish(scope);
}

export interface ReceiptFile {
  id: string;
  title: string; // how it is listed in the report
  file_name: string;
  content_type: string | null;
  storage_path: string;
}

function ownerSection(sheet: Sheet, o: AccountantOwner, year: number, ownerName: (id: string) => string, receiptNo: Map<string, number>) {
  sheet.heading(o.name);
  const t = o.totals;
  const receipt = (id: string | null) => (id ? (receiptNo.has(id) ? `Receipt ${receiptNo.get(id)}` : "On file") : "None on file");
  if (o.paid.length > 0) {
    sheet.para(`Paid to the county by ${o.name} in ${year}`, { bold: true });
    sheet.table(
      [
        { label: "Paid", w: 21 },
        { label: "Bill", w: 42 },
        { label: "Property", w: 36 },
        { label: "Paid", w: 22, right: true },
        { label: "Own share", w: 22, right: true },
        { label: "Co-owners'", w: 22, right: true },
        { label: "Receipt", w: 22.9, right: true },
      ],
      [
        ...o.paid.flatMap((p) =>
          p.parts.map((part, i) => ({
            cells: [
              i === 0 ? formatDate(p.paidDate) : "",
              i === 0 ? [`${p.bill}, ${p.taxYear} tax`, p.covers, p.method].filter(Boolean).join(", ") : "",
              part.ownPct !== null ? `${part.propertyName} (${pct(part.ownPct)})` : part.propertyName,
              formatDollars(part.amount),
              formatDollars(part.ownAmount),
              part.othersAmount > 0.005 ? formatDollars(part.othersAmount) : "",
              i === 0 ? receipt(p.receiptDocumentId) : "",
            ],
          }))
        ),
        { cells: ["Total", "", "", formatDollars(t.paidToCounty), formatDollars(t.paidToCounty - t.coOwnersShare), formatDollars(t.coOwnersShare), ""], bold: true, ruleAbove: true },
      ]
    );
  }
  if (o.shares.length > 0) {
    sheet.para(`${o.name}'s share of tax a co-owner paid in ${year}`, { bold: true });
    sheet.table(
      [
        { label: "Paid", w: 21 },
        { label: "Paid by", w: 32 },
        { label: "Bill", w: 40 },
        { label: "Property", w: 34 },
        { label: "Share", w: 22, right: true },
        { label: "Paid back", w: 38.9, right: true },
      ],
      [
        ...o.shares.map((s) => ({
          cells: [
            formatDate(s.paidDate),
            ownerName(s.payerId),
            `${s.bill}, ${s.taxYear} tax`,
            `${s.propertyName} (${pct(s.pct)})`,
            formatDollars(s.amount),
            s.paidBack > 0.005 ? `${formatDollars(s.paidBack)} on ${s.paidBackDates.map((d) => formatDate(d)).join(", ")}` : "",
          ],
        })),
        { cells: ["Total", "", "", "", formatDollars(t.shareOfOthers), t.paidBack > 0.005 ? formatDollars(t.paidBack) : ""], bold: true, ruleAbove: true },
      ]
    );
  }
  sheet.totals([
    ["Paid to the county", formatDollars(t.paidToCounty)],
    ["Less the co-owners' share of it", formatDollars(-t.coOwnersShare).replace("-$0.00", "$0.00")],
    ["Plus own share of tax a co-owner paid", formatDollars(t.shareOfOthers)],
    [`Property tax borne by ${o.name}`, formatDollars(t.borne)],
  ]);
  if (o.missingReceipts > 0) {
    sheet.para(`${o.missingReceipts} payment${o.missingReceipts === 1 ? " has" : "s have"} no receipt on file.`, { gray: true });
  }
}

export const ACCOUNTANT_NOTE =
  "This report shows who paid the county, each owner's share of the land, and what has been paid back between owners. How much is deductible, by whom and in which year, is for the accountant to decide.";

// The accountant's report, with each receipt file added after it in the
// order the report numbers them.
export async function accountantReportPdf(args: {
  report: AccountantReport;
  ownerName: (id: string) => string;
  receipts: ReceiptFile[]; // every receipt the owners in view point at
  preparedOn: string;
  fetchFile: (storagePath: string) => Promise<ArrayBuffer | null>;
}): Promise<{ bytes: Uint8Array; warnings: string[]; receiptsAdded: number }> {
  const { report } = args;
  const wanted = [...new Set(report.owners.flatMap((o) => o.receiptIds))];
  const receipts = wanted.map((id) => args.receipts.find((r) => r.id === id)).filter((r): r is ReceiptFile => !!r);
  const receiptNo = new Map(receipts.map((r, i) => [r.id, i + 1]));

  const sheet = new Sheet();
  const scope = `${report.owners.length === 1 ? report.owners[0].name : "All owners"} · Paid in ${report.year}`;
  sheet.title("Property tax paid personally", `Prepared ${formatDate(args.preparedOn)}`, scope);
  sheet.para(ACCOUNTANT_NOTE, { gray: true });
  if (report.owners.length === 0) sheet.para(`No property tax was recorded as paid personally in ${report.year}.`);
  for (const o of report.owners) ownerSection(sheet, o, report.year, args.ownerName, receiptNo);
  for (const n of report.notes) sheet.para(n, { gray: true });
  if (receipts.length > 0) {
    sheet.heading("Receipts attached");
    sheet.table(
      [
        { label: "No.", w: 14 },
        { label: "Receipt", w: 173.9 },
      ],
      receipts.map((r, i) => ({ cells: [String(i + 1), r.title || r.file_name] }))
    );
  }

  const warnings: string[] = [];
  const out = await PDFDocument.load(sheet.finish(scope));
  out.setTitle(`Property tax paid personally, ${report.year}`);
  let added = 0;
  for (const r of receipts) {
    const label = `Receipt ${receiptNo.get(r.id)} (${r.file_name})`;
    const bytes = await args.fetchFile(r.storage_path);
    if (!bytes) {
      warnings.push(`${label} could not be opened, so it is not attached.`);
      continue;
    }
    const name = r.file_name.toLowerCase();
    try {
      if ((r.content_type ?? "").includes("pdf") || name.endsWith(".pdf")) {
        const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
        for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p);
      } else {
        const image = (r.content_type ?? "").includes("png") || name.endsWith(".png") ? await out.embedPng(bytes) : await out.embedJpg(bytes);
        const landscape = image.width > image.height;
        const pw = landscape ? 792 : 612;
        const ph = landscape ? 612 : 792;
        const scale = Math.min((pw - 36) / image.width, (ph - 36) / image.height, 1.5);
        const w = image.width * scale;
        const h = image.height * scale;
        out.addPage([pw, ph]).drawImage(image, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
      }
      added++;
    } catch {
      warnings.push(`${label} is not a PDF, JPEG or PNG, so it is not attached.`);
    }
  }
  return { bytes: await out.save(), warnings, receiptsAdded: added };
}
