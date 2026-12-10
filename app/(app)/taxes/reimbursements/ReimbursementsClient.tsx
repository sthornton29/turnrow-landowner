"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { friendlyDbError } from "@/lib/dbErrors";
import { formatDate, formatDollars, plural, todayISO } from "@/lib/format";
import { reimbursementReport, type OwedGroup } from "@/lib/taxOwners";
import type { OwnerTaxData } from "@/lib/taxOwnersLoad";
import { reimbursementRequestPdf } from "@/components/taxes/ownerTaxPdf";
import { downloadPdf, safeFileName } from "@/components/taxes/pdfSheet";

// REIMBURSEMENTS BETWEEN OWNERS. One card per pair: what a co-owner owes
// the owner who paid the county, line by line, what has been paid back,
// and the balance. Recording a reimbursement settles the oldest payment
// first. The figures are lib/taxOwners.ts reimbursementReport.

const inputClass = "rounded-lg border border-gray-300 px-2 py-1.5 text-sm";
const pct = (n: number) => `${Number(Number(n).toFixed(4))}%`;

export default function ReimbursementsClient({ orgId, data }: { orgId: string; data: OwnerTaxData }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [taxYear, setTaxYear] = useState<number | null>(null);
  const [showSettled, setShowSettled] = useState(false);
  const [recording, setRecording] = useState<string | null>(null); // group key
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const report = useMemo(() => reimbursementReport(data, taxYear), [data, taxYear]);
  const ownerName = (id: string) => data.owners.find((o) => o.id === id)?.name ?? "Owner";
  const open = report.groups.filter((g) => g.balance > 0.005);
  const settled = report.groups.filter((g) => g.balance <= 0.005);
  const shown = showSettled ? report.groups : open;
  const totalOpen = open.reduce((a, g) => a + g.balance, 0);
  const personalPayments = data.payments.filter((p) => p.paid_by_owner_id).length;
  const scope = taxYear ? `Tax year ${taxYear}` : "All tax years";

  // The amount is applied to the oldest payment first; each payment gets
  // its own row, so the accountant's report can say which payment a
  // reimbursement was for.
  async function record(g: OwedGroup, form: FormData) {
    if (saving) return;
    setFormError(null);
    const amount = Math.round(Number(form.get("amount") ?? 0) * 100) / 100;
    const paidDate = String(form.get("paid_date") ?? "");
    if (!Number.isFinite(amount) || amount <= 0) return setFormError("Enter the amount paid back, more than zero.");
    if (amount > g.balance + 0.005) return setFormError(`That is more than the ${formatDollars(g.balance)} still owed.`);
    if (!paidDate) return setFormError("Enter the date it was paid back.");
    let left = amount;
    const rows = [];
    for (const b of g.byPayment) {
      if (left <= 0.005) break;
      const part = Math.min(b.balance, left);
      if (part <= 0.005) continue;
      rows.push({
        organization_id: orgId,
        tax_payment_id: b.paymentId,
        owner_id: g.owerId,
        amount: Math.round(part * 100) / 100,
        paid_date: paidDate,
        method: String(form.get("method") ?? "").trim() || null,
        memo: String(form.get("memo") ?? "").trim() || null,
      });
      left -= part;
    }
    setSaving(true);
    const { error: err } = await supabase.from("tax_reimbursements").insert(rows);
    setSaving(false);
    if (err) return setFormError(friendlyDbError(err, "Could not record the reimbursement. Please try again."));
    setRecording(null);
    router.refresh();
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this recorded reimbursement?")) return;
    setError(null);
    const { error: err } = await supabase.from("tax_reimbursements").delete().eq("id", id);
    if (err) setError(friendlyDbError(err, "Could not delete the reimbursement. Please try again."));
    router.refresh();
  }

  function requestPdf(g: OwedGroup) {
    const bytes = reimbursementRequestPdf({ group: g, payer: ownerName(g.payerId), ower: ownerName(g.owerId), scope, preparedOn: todayISO() });
    downloadPdf(bytes, safeFileName(`Property tax reimbursement - ${ownerName(g.owerId)} to ${ownerName(g.payerId)} - ${taxYear ?? "all years"}.pdf`));
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <div className="print:hidden">
        <Link href="/taxes" className="text-sm font-medium text-kelly-700 hover:underline">
          &lsaquo; Property Taxes
        </Link>
      </div>
      <div>
        <h1 className="text-xl font-semibold text-gray-900">Reimbursements</h1>
        <p className="mt-0.5 text-sm text-gray-600">
          When one owner pays the county for a tract several people own, this is what each of the others owes them. A payment is spread over the
          bill&apos;s parcels by tax, and each property&apos;s part is split by its owners&apos; shares.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <select value={taxYear ?? ""} onChange={(e) => setTaxYear(e.target.value ? Number(e.target.value) : null)} className={inputClass}>
          <option value="">All tax years</option>
          {report.taxYears.map((y) => (
            <option key={y} value={y}>
              Tax year {y}
            </option>
          ))}
        </select>
        {settled.length > 0 ? (
          <label className="flex items-center gap-1.5 text-sm text-gray-700">
            <input type="checkbox" checked={showSettled} onChange={(e) => setShowSettled(e.target.checked)} className="h-4 w-4 accent-kelly-500" />
            Show the {plural(settled.length, "settled one")}
          </label>
        ) : null}
        <button onClick={() => window.print()} className="ml-auto rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-semibold text-gray-700 hover:bg-gray-50">
          Print
        </button>
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      {data.owners.length === 0 || personalPayments === 0 ? (
        <section className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-700">
          <h2 className="text-base font-semibold text-gray-900">Two things to set up</h2>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5">
            <li>
              <span className={data.owners.length > 0 ? "text-gray-500 line-through" : ""}>
                Add the owners and give each shared tract its owners and their shares, under{" "}
                <Link href="/taxes/owners" className="font-medium text-kelly-700 hover:underline">
                  Owners and shares
                </Link>
                .
              </span>
            </li>
            <li>
              On the{" "}
              <Link href="/taxes" className="font-medium text-kelly-700 hover:underline">
                Property Taxes
              </Link>{" "}
              page, when you record a payment an owner made out of their own pocket, pick <span className="font-medium">Paid personally by</span> and their
              name. A payment already on file can be changed under the statement&apos;s Details.
            </li>
          </ol>
        </section>
      ) : report.groups.length === 0 ? (
        <p className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-600">
          Nothing to reimburse{taxYear ? ` for tax year ${taxYear}` : ""}: no personally paid bill falls on a tract with another owner.
        </p>
      ) : (
        <p className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-800">
          {open.length === 0 ? (
            <span className="font-medium text-pine-900">Everything is settled{taxYear ? ` for tax year ${taxYear}` : ""}.</span>
          ) : (
            <>
              <span className="text-lg font-semibold tabular-nums text-gray-900">{formatDollars(totalOpen)}</span> still owed between owners, across{" "}
              {plural(open.length, "pair")}.
            </>
          )}
        </p>
      )}

      {report.notes.length > 0 ? (
        <ul className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {report.notes.map((n, i) => (
            <li key={i}>
              {n}{" "}
              <Link href="/taxes/owners" className="font-medium underline print:hidden">
                Owners and shares
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      {shown.map((g) => {
        const payer = ownerName(g.payerId);
        const ower = ownerName(g.owerId);
        const isOpen = g.balance > 0.005;
        return (
          <section key={g.key} className="break-inside-avoid rounded-xl border border-gray-200 bg-white">
            <h2 className="flex flex-wrap items-baseline gap-x-3 border-b border-gray-200 px-4 py-3 text-base font-semibold text-gray-900">
              {ower} owes {payer}
              <span className={"ml-auto tabular-nums " + (isOpen ? "text-red-700" : "text-pine-900")}>{isOpen ? formatDollars(g.balance) : "Settled"}</span>
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
                    <th className="px-4 py-2">Paid</th>
                    <th className="px-4 py-2">Bill</th>
                    <th className="px-4 py-2">Property</th>
                    <th className="px-4 py-2 text-right">Tax paid on it</th>
                    <th className="px-4 py-2 text-right">Share</th>
                    <th className="px-4 py-2 text-right">Owes</th>
                  </tr>
                </thead>
                <tbody>
                  {g.lines.map((l) => (
                    <tr key={`${l.paymentId}|${l.propertyId}`} className="border-b border-gray-100">
                      <td className="whitespace-nowrap px-4 py-1.5">{formatDate(l.paidDate)}</td>
                      <td className="px-4 py-1.5">
                        <Link href={`/taxes?year=${l.taxYear}&statement=${l.statementId}`} className="text-kelly-700 hover:underline print:text-gray-900">
                          {l.bill}
                        </Link>
                        <span className="text-gray-500">
                          {" "}
                          · {l.taxYear} tax{l.method ? ` · ${l.method}` : ""}
                        </span>
                      </td>
                      <td className="px-4 py-1.5">{l.propertyName}</td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{formatDollars(l.propertyTax)}</td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{pct(l.pct)}</td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{formatDollars(l.owed)}</td>
                    </tr>
                  ))}
                  <tr className="font-semibold">
                    <td className="px-4 py-1.5" colSpan={5}>
                      {ower}&apos;s share
                    </td>
                    <td className="px-4 py-1.5 text-right tabular-nums">{formatDollars(g.owed)}</td>
                  </tr>
                  {g.reimbursements.map((r) => (
                    <tr key={r.id} className="text-gray-700">
                      <td className="whitespace-nowrap px-4 py-1.5">{formatDate(r.paid_date)}</td>
                      <td className="px-4 py-1.5" colSpan={4}>
                        Paid back{[r.method, r.memo].filter(Boolean).length ? ` · ${[r.method, r.memo].filter(Boolean).join(" · ")}` : ""}
                        <button onClick={() => remove(r.id)} className="ml-2 text-xs font-medium text-red-600 hover:underline print:hidden">
                          Delete
                        </button>
                      </td>
                      <td className="px-4 py-1.5 text-right tabular-nums">-{formatDollars(r.amount)}</td>
                    </tr>
                  ))}
                  {g.reimbursed > 0.005 ? (
                    <tr className="border-t border-gray-200 font-semibold">
                      <td className="px-4 py-1.5" colSpan={5}>
                        Balance due to {payer}
                      </td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{formatDollars(g.balance)}</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 px-4 py-2.5 print:hidden">
              {isOpen ? (
                <button
                  onClick={() => {
                    setFormError(null);
                    setRecording(recording === g.key ? null : g.key);
                  }}
                  className="text-sm font-medium text-kelly-700 hover:underline"
                >
                  Record a reimbursement
                </button>
              ) : null}
              <button onClick={() => requestPdf(g)} className="text-sm font-medium text-kelly-700 hover:underline">
                PDF for {ower}
              </button>
            </div>
            {recording === g.key ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  record(g, new FormData(e.currentTarget));
                }}
                className="flex flex-wrap items-center gap-2 border-t border-gray-100 bg-gray-50 px-4 py-2.5 print:hidden"
              >
                <input name="paid_date" type="date" required defaultValue={todayISO()} className={inputClass} />
                <input name="amount" type="number" step="0.01" min="0.01" required defaultValue={g.balance} className={`${inputClass} w-28`} aria-label="Amount paid back" />
                <input name="method" placeholder="Check # / method" className={`${inputClass} w-36`} />
                <input name="memo" placeholder="Memo" className={`${inputClass} min-w-20 flex-1`} />
                <button type="submit" disabled={saving} className="rounded-lg bg-kelly-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-kelly-600 disabled:opacity-50">
                  {saving ? "Saving..." : "Save"}
                </button>
                <button type="button" onClick={() => setRecording(null)} className="text-sm text-gray-500 hover:underline">
                  Cancel
                </button>
                {formError ? <p className="basis-full text-sm text-red-600">{formError}</p> : null}
              </form>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
