"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { formatDate, formatDollars, plural, todayISO } from "@/lib/format";
import { accountantReport } from "@/lib/taxOwners";
import type { OwnerTaxData } from "@/lib/taxOwnersLoad";
import { ACCOUNTANT_NOTE, accountantReportPdf, type ReceiptFile } from "@/components/taxes/ownerTaxPdf";
import { downloadPdf, safeFileName } from "@/components/taxes/pdfSheet";

// PAID PERSONALLY, FOR THE ACCOUNTANT. Pick the calendar year the county
// was paid and, if wanted, one owner. Each owner's card shows what they
// paid, the co-owners' part of it, their own share of what a co-owner
// paid, and whether each payment has a receipt. The PDF is the same
// report with the receipt files added after it.

const inputClass = "rounded-lg border border-gray-300 px-3 py-1.5 text-sm";
const pct = (n: number) => `${Number(Number(n).toFixed(4))}%`;

export default function AccountantClient({
  data,
  receipts,
  initialYear,
  initialOwner,
}: {
  data: OwnerTaxData;
  receipts: ReceiptFile[];
  initialYear: number | null;
  initialOwner: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const currentYear = Number(todayISO().slice(0, 4));
  const years = useMemo(() => accountantReport(data, currentYear).years, [data, currentYear]);
  const [year, setYear] = useState(initialYear ?? years[0] ?? currentYear);
  const [owner, setOwner] = useState(initialOwner);
  const [building, setBuilding] = useState(false);
  const [message, setMessage] = useState<{ text: string; warnings: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const report = useMemo(() => accountantReport(data, year, owner || null), [data, year, owner]);
  const ownerName = (id: string) => data.owners.find((o) => o.id === id)?.name ?? "Owner";
  const yearOptions = years.includes(year) ? years : [year, ...years];
  const personalPayments = data.payments.filter((p) => p.paid_by_owner_id).length;

  async function pdf() {
    if (building) return;
    setBuilding(true);
    setError(null);
    setMessage(null);
    try {
      const res = await accountantReportPdf({
        report,
        ownerName,
        receipts,
        preparedOn: todayISO(),
        fetchFile: async (path) => {
          const { data: blob, error: dlErr } = await supabase.storage.from("documents").download(path);
          return dlErr || !blob ? null : blob.arrayBuffer();
        },
      });
      const who = report.owners.length === 1 ? report.owners[0].name : "all owners";
      const name = safeFileName(`Property tax paid personally - ${who} - ${year}.pdf`);
      downloadPdf(res.bytes, name);
      setMessage({ text: `Saved ${name} with ${plural(res.receiptsAdded, "receipt")} attached.`, warnings: res.warnings });
    } catch {
      setError("The PDF could not be put together. Reload the page and try again.");
    }
    setBuilding(false);
  }

  const receiptCell = (id: string | null) =>
    id ? (
      <Link href={`/documents/${id}`} className="font-medium text-kelly-700 hover:underline print:text-gray-900">
        On file
      </Link>
    ) : (
      <span className="font-medium text-amber-800">None</span>
    );

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <div className="print:hidden">
        <Link href="/taxes" className="text-sm font-medium text-kelly-700 hover:underline">
          &lsaquo; Property Taxes
        </Link>
      </div>
      <div>
        <h1 className="text-xl font-semibold text-gray-900">Property tax paid personally</h1>
        <p className="mt-0.5 text-sm text-gray-600">
          For the accountant: what each owner paid the county out of their own pocket in {year}, the co-owners&apos; part of it, and the receipts.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <select value={year} onChange={(e) => setYear(Number(e.target.value))} className={inputClass}>
          {yearOptions.map((y) => (
            <option key={y} value={y}>
              Paid in {y}
            </option>
          ))}
        </select>
        <select value={owner} onChange={(e) => setOwner(e.target.value)} className={`${inputClass} max-w-full`}>
          <option value="">All owners</option>
          {data.owners.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
        <button onClick={() => window.print()} className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-semibold text-gray-700 hover:bg-gray-50">
          Print
        </button>
        <button
          onClick={pdf}
          disabled={building || report.owners.length === 0}
          className="rounded-lg bg-kelly-500 px-4 py-1.5 text-sm font-semibold text-white hover:bg-kelly-600 disabled:opacity-50"
        >
          {building ? "Building..." : "Download PDF with receipts"}
        </button>
      </div>

      {error ? <p className="text-sm text-red-600 print:hidden">{error}</p> : null}
      {message ? (
        <div className="text-sm text-pine-900 print:hidden">
          <p>{message.text}</p>
          {message.warnings.length > 0 ? (
            <ul className="mt-1 list-disc pl-5 text-amber-800">
              {message.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <p className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">{ACCOUNTANT_NOTE}</p>

      {report.owners.length === 0 ? (
        <section className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-700">
          {personalPayments === 0 ? (
            <>
              <p className="font-medium text-gray-900">No payment is marked as paid personally yet.</p>
              <p className="mt-1">
                Add the owners under{" "}
                <Link href="/taxes/owners" className="font-medium text-kelly-700 hover:underline">
                  Owners and shares
                </Link>
                . Then on the{" "}
                <Link href="/taxes" className="font-medium text-kelly-700 hover:underline">
                  Property Taxes
                </Link>{" "}
                page, when you record a payment an owner made out of their own pocket, pick <span className="font-medium">Paid personally by</span> and their
                name, and add the county&apos;s receipt.
              </p>
            </>
          ) : (
            <p>
              No property tax is recorded as paid personally in {year}
              {owner ? ` by or for ${ownerName(owner)}` : ""}.
            </p>
          )}
        </section>
      ) : null}

      {report.owners.map((o) => {
        const t = o.totals;
        return (
          <section key={o.ownerId} className="break-inside-avoid rounded-xl border border-gray-200 bg-white">
            <h2 className="border-b border-gray-200 px-4 py-3 text-base font-semibold text-gray-900">{o.name}</h2>
            <div className="grid grid-cols-2 gap-3 border-b border-gray-100 p-4 sm:grid-cols-4">
              {[
                { label: "Paid to the county", value: formatDollars(t.paidToCounty) },
                { label: "Co-owners' share of it", value: formatDollars(t.coOwnersShare), sub: t.coOwnersShare > 0.005 ? `${formatDollars(t.receivedBack)} paid back` : "" },
                { label: "Own share of tax a co-owner paid", value: formatDollars(t.shareOfOthers), sub: t.shareOfOthers > 0.005 ? `${formatDollars(t.paidBack)} paid back` : "" },
                { label: "Property tax borne", value: formatDollars(t.borne), strong: true },
              ].map((x) => (
                <div key={x.label}>
                  <p className={"tabular-nums text-gray-900 " + (x.strong ? "text-lg font-semibold" : "text-base font-medium")}>{x.value}</p>
                  <p className="text-xs text-gray-500">{x.label}</p>
                  {x.sub ? <p className="text-xs text-gray-500">{x.sub}</p> : null}
                </div>
              ))}
            </div>

            {o.paid.length > 0 ? (
              <div className="overflow-x-auto">
                <p className="px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-gray-500">Paid to the county by {o.name}</p>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
                      <th className="px-4 py-2">Paid</th>
                      <th className="px-4 py-2">Bill</th>
                      <th className="px-4 py-2">Property</th>
                      <th className="px-4 py-2 text-right">Paid</th>
                      <th className="px-4 py-2 text-right">Own share</th>
                      <th className="px-4 py-2 text-right">Co-owners&apos;</th>
                      <th className="px-4 py-2">Receipt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.paid.flatMap((p) =>
                      p.parts.map((part, i) => (
                        <tr key={`${p.paymentId}|${i}`} className={i === p.parts.length - 1 ? "border-b border-gray-100" : ""}>
                          <td className="whitespace-nowrap px-4 py-1.5">{i === 0 ? formatDate(p.paidDate) : ""}</td>
                          <td className="px-4 py-1.5">
                            {i === 0 ? (
                              <>
                                <Link href={`/taxes?year=${p.taxYear}&statement=${p.statementId}`} className="text-kelly-700 hover:underline print:text-gray-900">
                                  {p.bill}
                                </Link>
                                <span className="text-gray-500">
                                  {" "}
                                  · {p.taxYear} tax{p.covers ? ` · ${p.covers}` : ""}
                                  {p.method ? ` · ${p.method}` : ""}
                                </span>
                              </>
                            ) : null}
                          </td>
                          <td className="px-4 py-1.5">
                            {part.propertyName}
                            {part.ownPct !== null ? <span className="text-gray-500"> ({pct(part.ownPct)})</span> : null}
                          </td>
                          <td className="px-4 py-1.5 text-right tabular-nums">{formatDollars(part.amount)}</td>
                          <td className="px-4 py-1.5 text-right tabular-nums">{formatDollars(part.ownAmount)}</td>
                          <td className="px-4 py-1.5 text-right tabular-nums">{part.othersAmount > 0.005 ? formatDollars(part.othersAmount) : ""}</td>
                          <td className="px-4 py-1.5">{i === 0 ? receiptCell(p.receiptDocumentId) : null}</td>
                        </tr>
                      ))
                    )}
                    <tr className="font-semibold">
                      <td className="px-4 py-1.5" colSpan={3}>
                        Total
                      </td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{formatDollars(t.paidToCounty)}</td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{formatDollars(t.paidToCounty - t.coOwnersShare)}</td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{formatDollars(t.coOwnersShare)}</td>
                      <td />
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : null}

            {o.shares.length > 0 ? (
              <div className="overflow-x-auto border-t border-gray-100">
                <p className="px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-gray-500">{o.name}&apos;s share of tax a co-owner paid</p>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
                      <th className="px-4 py-2">Paid</th>
                      <th className="px-4 py-2">Paid by</th>
                      <th className="px-4 py-2">Bill</th>
                      <th className="px-4 py-2">Property</th>
                      <th className="px-4 py-2 text-right">Share</th>
                      <th className="px-4 py-2">Paid back</th>
                      <th className="px-4 py-2">Receipt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.shares.map((s, i) => (
                      <tr key={`${s.paymentId}|${i}`} className="border-b border-gray-100">
                        <td className="whitespace-nowrap px-4 py-1.5">{formatDate(s.paidDate)}</td>
                        <td className="px-4 py-1.5">{ownerName(s.payerId)}</td>
                        <td className="px-4 py-1.5">
                          {s.bill}
                          <span className="text-gray-500"> · {s.taxYear} tax</span>
                        </td>
                        <td className="px-4 py-1.5">
                          {s.propertyName}
                          <span className="text-gray-500"> ({pct(s.pct)})</span>
                        </td>
                        <td className="px-4 py-1.5 text-right tabular-nums">{formatDollars(s.amount)}</td>
                        <td className="px-4 py-1.5">
                          {s.paidBack > 0.005 ? `${formatDollars(s.paidBack)} on ${s.paidBackDates.map((d) => formatDate(d)).join(", ")}` : <span className="text-gray-500">Not yet</span>}
                        </td>
                        <td className="px-4 py-1.5">{receiptCell(s.receiptDocumentId)}</td>
                      </tr>
                    ))}
                    <tr className="font-semibold">
                      <td className="px-4 py-1.5" colSpan={4}>
                        Total
                      </td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{formatDollars(t.shareOfOthers)}</td>
                      <td className="px-4 py-1.5 tabular-nums">{t.paidBack > 0.005 ? formatDollars(t.paidBack) : ""}</td>
                      <td />
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : null}

            {o.missingReceipts > 0 ? (
              <p className="border-t border-gray-100 px-4 py-2.5 text-sm text-amber-800">
                {plural(o.missingReceipts, "payment")} {o.missingReceipts === 1 ? "has" : "have"} no receipt on file. Add it from the payment, under the statement&apos;s Details on
                the Property Taxes page.
              </p>
            ) : null}
          </section>
        );
      })}

      {report.notes.length > 0 ? (
        <ul className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {report.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
