"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { friendlyDbError } from "@/lib/dbErrors";
import { formatDate, formatDollars, formatNumber, plural, todayISO } from "@/lib/format";
import {
  TAX_STATUS_CLASSES,
  TAX_STATUS_LABELS,
  taxStatus,
  type TaxPaymentRow,
  type TaxStatementLineRow,
  type TaxStatementRow,
} from "@/lib/tax";
import { IDENTIFIER_KIND_LABELS, type IdentifierKind, type PrintedIdentifier } from "@/lib/taxIdentifiers";
import { confirmLineParcel, countyLookup, importParcelHref, loadStoredIdentifiers, reassignStatementEntity } from "@/components/taxes/taxLearn";
import { matchLineViaCounty, type CountyLineMatch } from "@/lib/taxMatch";
import { isPersonalPropertyStatement, labelForAccount, personalPropertyAccounts, statementsToRelabel } from "@/lib/personalProperty";
import TaxChangeReport from "@/components/taxes/TaxChangeReport";
import EntityDocuments from "@/components/documents/EntityDocuments";
import { uploadDocument } from "@/components/documents/classify";
import { taxRollup, type PropertyRollupRow } from "@/lib/taxByProperty";
import type { OwnerRow } from "@/lib/taxOwners";
import { NO_ENTITY } from "@/lib/entities";
import {
  coveredCount,
  coveredParcelIds as parcelsOnAStatement,
  entityMismatches,
  groupDetail,
  parcelLabel,
  parcelName,
  statementLand,
} from "@/lib/statementLand";

interface Parcel {
  id: string;
  parcel_number: string;
  county: string | null;
  property_id: string;
  acres: number | null;
  name?: string | null; // the owner's name for the parcel (migration 0056)
}

const inputClass = "rounded-lg border border-gray-300 px-2 py-1.5 text-sm";

const ACCOUNT_KIND_LABEL: Record<string, string> = {
  account_number: "Account",
  receipt_number: "Receipt",
  key_number: "Key",
  parcel_number: "Parcel",
  bill_number: "Bill",
  other: "Number",
};

// Statements are HEADERS (how the county billed) with LINES (the
// parcels on the bill). Coverage, rollups, and the entity filter key
// off lines; payments apply to the statement; matching a line here
// teaches the parcel every number printed on that line.
export default function TaxStatusClient({
  orgId,
  parcels,
  properties,
  initialStatements,
  initialLines,
  initialPayments,
  entities,
  owners = [],
  canUpload = true,
}: {
  orgId: string;
  parcels: Parcel[];
  properties: Array<{ id: string; name: string; entity_id: string | null }>;
  initialStatements: TaxStatementRow[];
  initialLines: TaxStatementLineRow[];
  initialPayments: TaxPaymentRow[];
  entities: Array<{ id: string; name: string }>;
  // The people who own shares of tracts and may pay a bill personally
  // (migration 0057). Empty until some are added under Owners and shares.
  owners?: OwnerRow[];
  // The viewer is an admin. Cosmetic gate: statement creation is admin
  // work (RLS enforces), and Delete is shown to admins only.
  canUpload?: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const searchParams = useSearchParams();
  const [statements, setStatements] = useState(initialStatements);
  const [lines, setLines] = useState(initialLines);
  const [payments, setPayments] = useState(initialPayments);
  // Today in Central time, the same on the server and in the browser.
  const todayIso = todayISO();
  const currentYear = Number(todayIso.slice(0, 4));
  const years = useMemo(() => {
    const set = new Set(statements.map((s) => s.tax_year));
    set.add(currentYear);
    return Array.from(set).sort((a, b) => b - a);
  }, [statements, currentYear]);
  const urlYear = Number(searchParams.get("year"));
  // Opens on the latest tax year that has statements, not the calendar
  // year: from January to September the calendar year has no bills yet,
  // and the page read "Total due $0.00" while last year's unpaid bills
  // (already delinquent) were out of view.
  const latestStatementYear = initialStatements.reduce((max, s) => Math.max(max, s.tax_year), 0);
  const [year, setYear] = useState(urlYear > 1900 ? urlYear : latestStatementYear || currentYear);
  useEffect(() => {
    if (urlYear > 1900) setYear(urlYear);
  }, [urlYear]);
  // A documents-page deep link (?statement=<id>) opens that statement
  // and scrolls it into view once.
  const urlStatement = searchParams.get("statement");
  const [expanded, setExpanded] = useState<string | null>(urlStatement);
  const scrolledToStatement = useRef(false);
  const statementScrollRef = useCallback((el: HTMLLIElement | null) => {
    if (el && !scrolledToStatement.current) {
      scrolledToStatement.current = true;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, []);
  const [recordingFor, setRecordingFor] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchDate, setBatchDate] = useState(todayIso);
  const [batchMethod, setBatchMethod] = useState("");
  // Who paid the selected bills personally ("" = the entity) and the one
  // receipt that covers them all (a county master receipt).
  const [batchPaidBy, setBatchPaidBy] = useState("");
  const [batchReceipt, setBatchReceipt] = useState<File | null>(null);
  // The payment a receipt is being uploaded to.
  const [uploadingReceipt, setUploadingReceipt] = useState<string | null>(null);
  // Entities opened to their properties in the by-entity table.
  const [openEntities, setOpenEntities] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  // A payment being saved: its button is off until the save answers, so
  // a double click cannot record it twice.
  const [savingPayment, setSavingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null); // shown in the payment form
  const [batchError, setBatchError] = useState<string | null>(null); // shown in the batch bar
  const [deleting, setDeleting] = useState<string | null>(null); // the statement being deleted
  const [resolveParcelId, setResolveParcelId] = useState<Record<string, string>>({});
  const [editingEntity, setEditingEntity] = useState<string | null>(null);
  // "What it covers" being edited on one statement (migration 0055).
  const [editingLabel, setEditingLabel] = useState<string | null>(null);
  const [labelDraft, setLabelDraft] = useState("");
  const [savingLabel, setSavingLabel] = useState(false);
  // The live county lookup tier (migration 0042) for the Unmatched
  // section: what the county's GIS answered for each line's numbers,
  // a note when it could not be asked, and the manual match's
  // "also save the printed numbers" choice (default on).
  const [countySuggest, setCountySuggest] = useState<Record<string, CountyLineMatch>>({});
  const [countyNote, setCountyNote] = useState<Record<string, string>>({});
  const [learnPrinted, setLearnPrinted] = useState<Record<string, boolean>>({});
  const lookedUp = useRef(new Set<string>());

  const reload = useCallback(async () => {
    const [s, l, p] = await Promise.all([
      supabase.from("tax_statements").select("*").order("tax_year", { ascending: false }),
      supabase.from("tax_statement_lines").select("*").order("line_no"),
      supabase.from("tax_payments").select("*").order("paid_date"),
    ]);
    // A failed refresh keeps what is on screen (it used to blank the page
    // to "no statements") and says the page may be out of date.
    if (s.error || l.error || p.error) {
      setError("Could not load the latest tax records, so what is shown may be out of date. Reload the page to try again.");
      return;
    }
    setStatements((s.data as TaxStatementRow[]) ?? []);
    setLines((l.data as TaxStatementLineRow[]) ?? []);
    setPayments((p.data as TaxPaymentRow[]) ?? []);
  }, [supabase]);

  const propertyName = new Map(properties.map((p) => [p.id, p.name]));
  const propertyById = new Map(properties.map((p) => [p.id, p]));
  const parcelById = new Map(parcels.map((p) => [p.id, p]));
  const entityName = (id: string | null | undefined) =>
    id ? (entities.find((e) => e.id === id)?.name ?? "Entity") : null;

  // Entity of a line: the statement's matched entity, else the parcel's
  // property's entity for real-property lines, else No entity.
  const [entityFilter, setEntityFilter] = useState("");
  const entityOfProperty = new Map(properties.map((p) => [p.id, p.entity_id ?? NO_ENTITY]));
  const entityOfParcel = (parcel: Parcel) => entityOfProperty.get(parcel.property_id) ?? NO_ENTITY;
  const statementById = new Map(statements.map((s) => [s.id, s]));
  const entityOfLine = (l: TaxStatementLineRow): string => {
    const header = statementById.get(l.tax_statement_id);
    if (header?.entity_id) return header.entity_id;
    const parcel = l.parcel_id ? parcelById.get(l.parcel_id) : null;
    return parcel ? entityOfParcel(parcel) : NO_ENTITY;
  };
  const visibleParcels = entityFilter ? parcels.filter((p) => entityOfParcel(p) === entityFilter) : parcels;

  const paidByStatement = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of payments) map.set(p.tax_statement_id, (map.get(p.tax_statement_id) ?? 0) + p.amount);
    return map;
  }, [payments]);

  const yearLines = lines.filter((l) => l.tax_year === year);
  const linesByStatement = useMemo(() => {
    const m = new Map<string, TaxStatementLineRow[]>();
    for (const l of lines) m.set(l.tax_statement_id, [...(m.get(l.tax_statement_id) ?? []), l]);
    return m;
  }, [lines]);
  const allYearStatements = statements.filter((s) => s.tax_year === year);
  // A statement belongs to an entity view when any of its lines does.
  const yearStatements = entityFilter
    ? allYearStatements.filter((s) => (linesByStatement.get(s.id) ?? []).some((l) => entityOfLine(l) === entityFilter))
    : allYearStatements;
  const visibleLines = entityFilter ? yearLines.filter((l) => entityOfLine(l) === entityFilter) : yearLines;
  // Personal property (business contents, equipment) is billed by
  // account with no parcel, so it is followed by account: what each bill
  // covers, this year against the last year billed, and the account that
  // was billed last year with nothing on file for this one. Parcel
  // coverage below can never catch that missing bill.
  const labelOf = (s: TaxStatementRow) => (s.label ?? "").trim() || labelForAccount(statements, s);
  const personalRows = personalPropertyAccounts(statements, lines, year).filter(
    (r) => !entityFilter || (r.entity_id ?? NO_ENTITY) === entityFilter
  );
  const personalMissing = personalRows.filter((r) => r.missing);
  // A parcel is covered when any statement this year has a line for it,
  // whatever entity the bill is filed under: a parcel with a bill is not
  // missing, and an entity's count is only its own parcels (it read
  // "7 of 6" when a bill was filed under another entity's name).
  const coveredParcelIds = parcelsOnAStatement(yearLines);
  const missingParcels = visibleParcels.filter((p) => !coveredParcelIds.has(p.id));
  // The missing list grouped by property (name order), so 80 parcels
  // read as 20 properties, each with one upload link.
  const missingByProperty = (() => {
    const groups = new Map<string, { key: string; name: string; county: string | null; parcels: typeof missingParcels }>();
    for (const p of missingParcels) {
      const key = p.property_id ?? "none";
      let g = groups.get(key);
      if (!g) {
        g = { key, name: propertyName.get(p.property_id) ?? "No property", county: p.county ?? null, parcels: [] };
        groups.set(key, g);
      }
      g.parcels.push(p);
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  })();
  // Unmatched = real-property lines with no parcel (personal property
  // never needs one).
  const unmatchedLines = visibleLines.filter((l) => l.line_type === "real_property" && !l.parcel_id);

  // Ask the county once per unmatched line (per page load); a line
  // that resolves to one of the account's parcels preselects it in the
  // match control, a parcel outside the account offers an import, and
  // a county that cannot be reached leaves a note and is retried on the
  // next visit.
  const unmatchedKey = unmatchedLines.map((l) => l.id).join(",");
  useEffect(() => {
    const todo = unmatchedLines.filter((l) => !lookedUp.current.has(l.id) && (l.identifiers ?? []).some((i) => i.kind !== "other"));
    if (todo.length === 0) return;
    for (const l of todo) lookedUp.current.add(l.id);
    const groups = new Map<string, { county: string; state: string | null; lines: TaxStatementLineRow[] }>();
    for (const l of todo) {
      const s = statementById.get(l.tax_statement_id);
      if (!s?.county) continue;
      const key = `${s.county}|${s.state ?? ""}`.toLowerCase();
      const g = groups.get(key) ?? { county: s.county, state: s.state ?? null, lines: [] };
      g.lines.push(l);
      groups.set(key, g);
    }
    const refs = parcels.map((p) => ({ id: p.id, parcel_number: p.parcel_number, property_id: p.property_id, property_name: propertyName.get(p.property_id) ?? null, county: p.county }));
    for (const g of groups.values()) {
      countyLookup({ county: g.county, state: g.state, lines: g.lines.map((l) => ({ key: l.id, identifiers: (l.identifiers ?? []) as PrintedIdentifier[] })) }).then((res) => {
        if (res.error || res.reason === "no_mapping") {
          const note = res.error
            ? `County GIS lookup unavailable (${res.error}); tried again next time.`
            : // Setting this up is platform administrator work, so the note
              // says what to do here and who to ask, not where to click.
              `${res.service?.display_name ?? "This county's records"} cannot be searched by the numbers printed on a bill yet, so match this line by hand. To have that set up, use Contact support under the ? button.`;
          setCountyNote((m) => ({ ...m, ...Object.fromEntries(g.lines.map((l) => [l.id, note])) }));
          if (res.error) for (const l of g.lines) lookedUp.current.delete(l.id);
          return;
        }
        if (res.reason === "no_service") return;
        const byKey = new Map(res.results.map((r) => [r.key, r.hits]));
        const next: Record<string, CountyLineMatch> = {};
        const pre: Record<string, string> = {};
        for (const l of g.lines) {
          const m = matchLineViaCounty({ line_type: l.line_type }, byKey.get(l.id) ?? [], refs, g.county);
          if (m.parcelId || m.notInAccount.length > 0 || m.candidates.length > 0) next[l.id] = m;
          if (m.parcelId) pre[l.id] = m.parcelId;
        }
        setCountySuggest((m) => ({ ...m, ...next }));
        setResolveParcelId((m) => ({ ...pre, ...m }));
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unmatchedKey]);

  const totalDue = yearStatements.reduce((s, x) => s + x.amount_due, 0);
  const totalPaid = yearStatements.reduce((s, x) => s + (paidByStatement.get(x.id) ?? 0), 0);
  // Outstanding is each statement's own balance, added up. Total due
  // minus total paid would let an overpayment on one statement hide an
  // unpaid balance on another.
  const totalOutstanding = yearStatements.reduce((s, x) => s + Math.max(x.amount_due - (paidByStatement.get(x.id) ?? 0), 0), 0);

  // The year by entity, and each entity by property, from one function
  // (lib/taxByProperty.ts) so an entity's line and its properties always
  // agree. Payments spread by each line's share of its WHOLE statement,
  // so a member who cannot see every line gets the same paid figures as
  // an admin; outstanding is added up line by line.
  const rollup = useMemo(
    () =>
      entities.length === 0
        ? []
        : taxRollup({
            entityKeys: [...entities.map((e) => e.id), NO_ENTITY],
            parcels,
            properties,
            yearLines,
            linesByStatement,
            statementById,
            paidByStatement,
            covered: coveredParcelIds,
          }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entities, parcels, properties, lines, statements, paidByStatement, linesByStatement, year]
  );
  const entityLabel = (key: string) => (key === NO_ENTITY ? "No entity" : (entities.find((e) => e.id === key)?.name ?? "Entity"));
  const money = (r: { due: number; paid: number; outstanding: number }) => ({
    due: formatDollars(r.due),
    paid: formatDollars(r.paid),
    outstanding: formatDollars(r.outstanding),
    outstandingClass: r.outstanding > 0.005 ? "font-medium text-red-700" : "",
  });
  const coverage = (r: { covered: number; parcels: number }) => ({
    coverage: `${formatNumber(r.covered)} of ${formatNumber(r.parcels)}`,
    coverageClass: r.covered < r.parcels ? "font-medium text-amber-700" : "",
  });
  const propertyRow = (p: PropertyRollupRow) => ({
    key: p.key,
    name: p.name,
    propertyId: p.propertyId,
    // A bill filed under one entity for land another holds shows on both:
    // the tax where it is billed, the parcels where they are held.
    note: [
      p.heldBy ? `held by ${entityLabel(p.heldBy)}, billed here` : null,
      ...p.billedElsewhere.map((b) => `${formatDollars(b.due)} billed under ${entityLabel(b.entityKey)}`),
    ]
      .filter(Boolean)
      .join("; "),
    ...(p.parcels > 0 ? coverage(p) : { coverage: "", coverageClass: "" }),
    ...money(p),
  });
  // Each rollup row formatted once, for both the table (md and up) and
  // the phone list below md, so the two can never show different figures.
  const rollupRows = rollup.map((r) => ({
    key: r.key,
    name: entityLabel(r.key),
    nameClass: r.key === NO_ENTITY ? "text-gray-500" : "text-gray-900",
    ...coverage(r),
    ...money(r),
    properties: r.properties.map(propertyRow),
  }));
  // One entity in view: its properties are the table.
  const filteredRollup = entityFilter ? (rollupRows.find((r) => r.key === entityFilter) ?? null) : null;
  const toggleEntity = (key: string) =>
    setOpenEntities((set) => {
      const next = new Set(set);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const ownerName = (id: string | null | undefined) => (id ? (owners.find((o) => o.id === id)?.name ?? "an owner") : null);

  // Midnight of today's Central date: the delinquent date itself counts
  // as delinquent, and the server and the browser agree on which day it is.
  const today = new Date(`${todayIso}T00:00:00`);
  const statusOf = (s: TaxStatementRow) => taxStatus(s, paidByStatement.get(s.id) ?? 0, today);
  // Statements from ANY tax year that still have a balance and are past
  // their delinquent date: listed above the year view, so last year's
  // late bill is never out of sight behind the year picker.
  const pastDue = statements
    .filter((s) => statusOf(s) === "delinquent")
    .sort((a, b) => a.tax_year - b.tax_year || (a.county ?? "").localeCompare(b.county ?? ""));

  // A receipt is a Documents file (type Tax receipt) attached to the
  // statement it was uploaded on; every payment it covers points at it
  // (tax_payments.receipt_document_id), so one county master receipt can
  // stand behind many bills.
  async function saveReceipt(file: File, statement: TaxStatementRow, paymentIds: string[], paidDate: string): Promise<string | null> {
    const saved = await uploadDocument(supabase, {
      orgId,
      entityType: "tax_statement",
      entityId: statement.id,
      file,
      docType: "tax_receipt",
      title: `Property tax receipt, ${statement.county ? `${statement.county} County ` : ""}${statement.tax_year}, paid ${formatDate(paidDate)}`,
      aiSuggestedType: null,
    });
    if ("error" in saved) return saved.error;
    const { error: err } = await supabase.from("tax_payments").update({ receipt_document_id: saved.id }).in("id", paymentIds);
    return err ? friendlyDbError(err, "The receipt was saved to Documents but could not be tied to the payment. Add it again from the payment.") : null;
  }

  async function addReceipt(payment: TaxPaymentRow, statement: TaxStatementRow, file: File) {
    if (uploadingReceipt) return;
    setError(null);
    // The same check often pays several bills: offer the receipt to them.
    const method = (payment.method ?? "").trim().toLowerCase();
    const sameCheck = method
      ? payments.filter((x) => x.id !== payment.id && !x.receipt_document_id && x.paid_date === payment.paid_date && (x.method ?? "").trim().toLowerCase() === method)
      : [];
    const also =
      sameCheck.length > 0 &&
      window.confirm(
        `${plural(sameCheck.length, "other payment")} ${sameCheck.length === 1 ? "was" : "were"} made on ${formatDate(payment.paid_date)} with ${payment.method}. Use this receipt for ${sameCheck.length === 1 ? "it" : "them"} too?`
      );
    setUploadingReceipt(payment.id);
    const err = await saveReceipt(file, statement, [payment.id, ...(also ? sameCheck.map((x) => x.id) : [])], payment.paid_date);
    setUploadingReceipt(null);
    if (err) setError(err);
    reload();
  }

  async function removeReceipt(payment: TaxPaymentRow) {
    if (!window.confirm("Take this receipt off the payment? The file stays in Documents.")) return;
    setError(null);
    const { error: err } = await supabase.from("tax_payments").update({ receipt_document_id: null }).eq("id", payment.id);
    if (err) setError(friendlyDbError(err, "Could not change the payment. Please try again."));
    reload();
  }

  async function setPaidBy(payment: TaxPaymentRow, ownerId: string) {
    setError(null);
    const { error: err } = await supabase.from("tax_payments").update({ paid_by_owner_id: ownerId || null }).eq("id", payment.id);
    if (err) setError(friendlyDbError(err, "Could not change who paid. Please try again."));
    reload();
  }

  async function recordPayment(statement: TaxStatementRow, formData: FormData) {
    if (savingPayment) return;
    setPaymentError(null);
    const amount = Number(formData.get("amount") ?? 0);
    const paidDate = String(formData.get("paid_date") ?? "");
    if (!Number.isFinite(amount) || amount <= 0) {
      setPaymentError("Enter the amount paid, more than zero.");
      return;
    }
    if (!paidDate) {
      setPaymentError("Enter the date it was paid.");
      return;
    }
    const alreadyPaid = paidByStatement.get(statement.id) ?? 0;
    if (
      alreadyPaid + amount > statement.amount_due + 0.005 &&
      !window.confirm(
        `This would bring the total paid to ${formatDollars(alreadyPaid + amount)}, more than the ${formatDollars(statement.amount_due)} on the statement. Record it anyway?`
      )
    ) {
      return;
    }
    const paidBy = String(formData.get("paid_by") ?? "");
    const receipt = formData.get("receipt");
    setSavingPayment(true);
    const { data: saved, error: err } = await supabase
      .from("tax_payments")
      .insert({
        organization_id: orgId,
        tax_statement_id: statement.id,
        paid_date: paidDate,
        amount,
        method: String(formData.get("method") ?? "").trim() || null,
        memo: String(formData.get("memo") ?? "").trim() || null,
        ...(paidBy ? { paid_by_owner_id: paidBy } : {}),
      })
      .select("id")
      .single();
    if (err || !saved) {
      setSavingPayment(false);
      setPaymentError(friendlyDbError(err, "Could not record the payment. Please try again."));
      return;
    }
    // The payment is on file; a receipt that fails to save says so and
    // can be added again from the payment under Details.
    const receiptErr = receipt instanceof File && receipt.size > 0 ? await saveReceipt(receipt, statement, [saved.id as string], paidDate) : null;
    setSavingPayment(false);
    if (receiptErr) setError(`The payment was recorded, but the receipt was not saved. ${receiptErr}`);
    setRecordingFor(null);
    reload();
  }

  async function recordBatch() {
    if (savingPayment) return;
    setBatchError(null);
    const rows = Array.from(selected)
      .map((id) => yearStatements.find((s) => s.id === id))
      .filter((s): s is TaxStatementRow => !!s)
      .map((s) => ({
        organization_id: orgId,
        tax_statement_id: s.id,
        paid_date: batchDate,
        amount: Math.max(s.amount_due - (paidByStatement.get(s.id) ?? 0), 0),
        method: batchMethod.trim() || null,
        memo: null,
        ...(batchPaidBy ? { paid_by_owner_id: batchPaidBy } : {}),
      }))
      .filter((r) => r.amount > 0);
    if (rows.length === 0) {
      setBatchError("Nothing selected with a balance remaining.");
      return;
    }
    if (!batchDate) {
      setBatchError("Enter the date they were paid.");
      return;
    }
    setSavingPayment(true);
    const { data: saved, error: err } = await supabase.from("tax_payments").insert(rows).select("id, tax_statement_id");
    if (err || !saved) {
      setSavingPayment(false);
      setBatchError(friendlyDbError(err, "Could not record the payments. Please try again."));
      return;
    }
    // One receipt for the lot: filed on the first bill, tied to them all.
    const first = statementById.get(rows[0].tax_statement_id);
    const receiptErr =
      batchReceipt && first ? await saveReceipt(batchReceipt, first, saved.map((x) => x.id as string), batchDate) : null;
    setSavingPayment(false);
    if (receiptErr) setError(`The payments were recorded, but the receipt was not saved. ${receiptErr}`);
    setSelected(new Set());
    setBatchMethod("");
    setBatchPaidBy("");
    setBatchReceipt(null);
    reload();
  }

  // Match a line by hand: links it and teaches the parcel every number
  // printed on the line (the self-learning loop).
  async function resolveLine(line: TaxStatementLineRow) {
    const parcelId = resolveParcelId[line.id];
    if (!parcelId) return;
    setError(null);
    const parcel = parcelById.get(parcelId);
    const stored = await loadStoredIdentifiers(supabase);
    // The county's own resolution, when the user kept the parcel it
    // proposed; any other pick is a hand match.
    const suggestion = countySuggest[line.id];
    const viaCounty = suggestion && suggestion.parcelId === parcelId && suggestion.source ? suggestion : null;
    const err = await confirmLineParcel(supabase, {
      orgId,
      lineId: line.id,
      parcelId,
      identifiers: (line.identifiers ?? []) as PrintedIdentifier[],
      source: viaCounty?.source ?? "manual",
      evidence: viaCounty?.evidence ?? (parcel ? `Matched by hand to parcel ${parcel.parcel_number}` : "Matched by hand"),
      stored,
      learn: viaCounty ? true : learnPrinted[line.id] !== false,
      county: viaCounty && viaCounty.serviceId ? { serviceId: viaCounty.serviceId, serviceLabel: viaCounty.serviceLabel ?? "county GIS", identifiers: viaCounty.learn, attributes: viaCounty.attributes } : null,
    });
    if (err) {
      setError(
        err.includes("duplicate") || err.includes("23505")
          ? `That parcel already has a ${line.tax_year} statement line.`
          : friendlyDbError(err, "Could not match that line. Please try again.")
      );
      return;
    }
    reload();
  }

  // The account and the printed spelling follow the entity chosen here,
  // so next year's bill on the account arrives under it
  // (reassignStatementEntity).
  async function setStatementEntity(statement: TaxStatementRow, entityId: string) {
    setError(null);
    const err = await reassignStatementEntity(supabase, {
      orgId,
      statementId: statement.id,
      fromEntityId: statement.entity_id ?? null,
      toEntityId: entityId || null,
      county: statement.county ?? null,
      state: statement.state ?? null,
      accountNumber: statement.account_number ?? null,
      taxpayerPrinted: statement.taxpayer_name_printed ?? null,
    });
    if (err) {
      // The picker stays open; reload shows what was saved.
      setError(friendlyDbError(err, "Could not change the entity. Please try again."));
      reload();
      return;
    }
    setEditingEntity(null);
    reload();
  }

  // What a bill covers, in the owner's words. One label per county
  // account: saving it here writes it to every year's statement on the
  // account, and next year's upload starts with it filled in.
  async function saveLabel(statement: TaxStatementRow) {
    if (savingLabel) return;
    setError(null);
    setSavingLabel(true);
    const label = labelDraft.trim() || null;
    const ids = [statement.id, ...statementsToRelabel(statements, statement, label)];
    const { error: err } = await supabase.from("tax_statements").update({ label }).in("id", ids);
    setSavingLabel(false);
    if (err) {
      setError(friendlyDbError(err, "Could not save what the bill covers. Please try again."));
      return;
    }
    setEditingLabel(null);
    reload();
  }

  // Opens a statement in the list below and brings it into view.
  function showStatement(id: string) {
    setExpanded(id);
    window.setTimeout(() => document.getElementById(`statement-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  }

  // Deletes the statement, its lines and payments (cascade), and the
  // documents attached to it (rows and files). A shared multi-statement
  // source PDF stays in Documents. The statement goes FIRST: if that
  // fails nothing else is touched, so a statement is never left on file
  // with its bill already deleted.
  async function deleteStatement(statement: TaxStatementRow) {
    if (deleting) return;
    // The question names the bill and what goes with it, so the right
    // one is deleted from a long list.
    const own = payments.filter((p) => p.tax_statement_id === statement.id);
    const paidTotal = own.reduce((sum, p) => sum + p.amount, 0);
    const label = statementLabel(statement);
    const which = [
      `${statement.tax_year}`,
      statement.county ? `${statement.county} County` : null,
      statement.account_number ? label.charAt(0).toLowerCase() + label.slice(1) : label,
    ]
      .filter(Boolean)
      .join(" ");
    const withPayments =
      own.length > 0
        ? ` Its ${own.length === 1 ? "recorded payment" : `${own.length} recorded payments`} (${formatDollars(paidTotal)}) will be deleted with it.`
        : "";
    if (
      !window.confirm(
        `Delete the ${which} statement for ${formatDollars(statement.amount_due)}?${withPayments} Its tax amounts for each parcel and the files attached to it are deleted too; the parcels themselves stay. This cannot be undone.`
      )
    ) {
      return;
    }
    setError(null);
    setDeleting(statement.id);
    // Which files belong to it has to be read before it is gone.
    const { data: docs, error: docsErr } = await supabase
      .from("documents")
      .select("id, storage_path")
      .eq("entity_type", "tax_statement")
      .eq("entity_id", statement.id);
    if (docsErr) {
      setDeleting(null);
      setError(friendlyDbError(docsErr, "Could not delete the statement. Nothing was changed; please try again."));
      return;
    }
    // A receipt filed here that also stands behind payments on OTHER
    // bills (a master receipt) moves to one of those bills instead of
    // being deleted with this one.
    const kept = new Set<string>();
    for (const d of docs ?? []) {
      const other = payments.find((x) => x.receipt_document_id === d.id && x.tax_statement_id !== statement.id);
      if (!other) continue;
      const { error: moveErr } = await supabase.from("documents").update({ entity_id: other.tax_statement_id }).eq("id", d.id as string);
      if (moveErr) {
        setDeleting(null);
        setError(friendlyDbError(moveErr, "Could not delete the statement. Nothing was changed; please try again."));
        return;
      }
      kept.add(d.id as string);
    }
    const { error: delErr } = await supabase.from("tax_statements").delete().eq("id", statement.id);
    if (delErr) {
      setDeleting(null);
      setError(friendlyDbError(delErr, "Could not delete the statement. Nothing was changed; please try again."));
      return;
    }
    const ownDocs = (docs ?? []).filter((d) => !kept.has(d.id as string));
    if (ownDocs.length > 0) {
      // A multi-statement source PDF shares ONE storage object across the
      // sibling statements' documents rows; only remove paths no other
      // row (any entity) still references.
      const ids = ownDocs.map((d) => d.id as string);
      const paths = Array.from(new Set(ownDocs.map((d) => d.storage_path as string)));
      const { data: others, error: othersErr } = await supabase
        .from("documents")
        .select("storage_path")
        .in("storage_path", paths)
        .not("id", "in", `(${ids.join(",")})`);
      const { error: rowsErr } = othersErr ? { error: othersErr } : await supabase.from("documents").delete().in("id", ids);
      if (rowsErr) {
        setError("The statement was deleted, but its file could not be removed and is still in Documents. You can delete it there.");
      } else {
        // The stored file goes last, once nothing points at it. If this
        // step fails the leftover is out of sight and harmless.
        const stillReferenced = new Set((others ?? []).map((o) => o.storage_path as string));
        const removable = paths.filter((p) => !stillReferenced.has(p));
        if (removable.length > 0) {
          const { error: fileErr } = await supabase.storage.from("documents").remove(removable);
          if (fileErr) console.warn("tax statement file not removed from storage", removable);
        }
      }
    }
    setDeleting(null);
    setSelected((prev) => {
      if (!prev.has(statement.id)) return prev;
      const next = new Set(prev);
      next.delete(statement.id);
      return next;
    });
    if (expanded === statement.id) setExpanded(null);
    if (recordingFor === statement.id) setRecordingFor(null);
    reload();
  }

  async function deleteTaxPayment(id: string) {
    if (!window.confirm("Delete this recorded payment?")) return;
    setError(null);
    const { error: err } = await supabase.from("tax_payments").delete().eq("id", id);
    if (err) {
      setError(friendlyDbError(err, "Could not delete the payment. Please try again."));
      return;
    }
    reload();
  }

  function toggleSelected(id: string) {
    setSelected((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function paymentForm(statement: TaxStatementRow) {
    const remaining = Math.max(statement.amount_due - (paidByStatement.get(statement.id) ?? 0), 0);
    return (
      // onSubmit, not a form action: a form action clears the fields when
      // it finishes, and what was typed has to stay if the save fails.
      <form
        onSubmit={(e) => {
          e.preventDefault();
          recordPayment(statement, new FormData(e.currentTarget));
        }}
        className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 p-2"
      >
        <input name="paid_date" type="date" required defaultValue={todayIso} className={inputClass} />
        <input name="amount" type="number" step="0.01" min="0.01" required defaultValue={remaining || ""} placeholder="Amount" className={`${inputClass} w-28`} />
        <input name="method" placeholder="Check # / method" className={`${inputClass} w-36`} />
        <input name="memo" placeholder="Memo" className={`${inputClass} min-w-20 flex-1`} />
        {owners.length > 0 ? (
          <select name="paid_by" defaultValue="" className={inputClass} title="Who paid the county">
            <option value="">Paid by the entity</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                Paid personally by {o.name}
              </option>
            ))}
          </select>
        ) : null}
        <label className="flex items-center gap-1.5 text-xs text-gray-600">
          Receipt
          <input name="receipt" type="file" accept="application/pdf,image/jpeg,image/png" className="max-w-52 text-xs" />
        </label>
        <button
          type="submit"
          disabled={savingPayment}
          className="rounded-lg bg-kelly-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-kelly-600 disabled:opacity-50"
        >
          {savingPayment ? "Saving..." : "Save"}
        </button>
        <button type="button" onClick={() => setRecordingFor(null)} className="text-sm text-gray-500 hover:underline">
          Cancel
        </button>
        {paymentError ? <p className="basis-full text-sm text-red-600">{paymentError}</p> : null}
      </form>
    );
  }

  function matchControl(line: TaxStatementLineRow) {
    const suggestion = countySuggest[line.id];
    const chosen = resolveParcelId[line.id] ?? "";
    const keptSuggestion = !!suggestion?.parcelId && suggestion.parcelId === chosen;
    return (
      <span className="flex flex-col items-end gap-1">
        {suggestion?.parcelId && suggestion.evidence ? (
          <span className="max-w-md text-right text-xs text-pine-900">{suggestion.evidence}</span>
        ) : suggestion && suggestion.candidates.length > 1 ? (
          <span className="max-w-md text-right text-xs text-amber-900">The county resolved these numbers to several of your parcels; pick one.</span>
        ) : null}
        {(suggestion?.notInAccount ?? []).map((c) => (
          <span key={`${c.kind}|${c.value}|${c.parcel_number}`} className="max-w-md text-right text-xs text-pine-900">
            {IDENTIFIER_KIND_LABELS[c.kind]} {c.value} resolved via {c.service_label} to parcel {c.parcel_number}, which is not in your account.{" "}
            <Link href={importParcelHref(c.service_id, c.parcel_number, year)} className="font-medium text-kelly-700 hover:underline">
              Import this parcel
            </Link>
          </span>
        ))}
        {countyNote[line.id] && !suggestion ? <span className="max-w-md text-right text-xs text-gray-500">{countyNote[line.id]}</span> : null}
        <span className="flex flex-wrap items-center justify-end gap-2">
        <select
          value={resolveParcelId[line.id] ?? ""}
          onChange={(e) => setResolveParcelId((m) => ({ ...m, [line.id]: e.target.value }))}
          className={inputClass}
        >
          <option value="">Match to parcel...</option>
          {parcels.map((p) => (
            <option key={p.id} value={p.id}>
              {p.parcel_number}
              {parcelName(p) ? ` · ${parcelName(p)}` : ""} · {propertyName.get(p.property_id) ?? ""}
            </option>
          ))}
        </select>
        <button
          onClick={() => resolveLine(line)}
          disabled={!resolveParcelId[line.id]}
          className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          Match
        </button>
        </span>
        {chosen && !keptSuggestion ? (
          <label className="flex items-center gap-1.5 text-xs text-gray-700">
            <input
              type="checkbox"
              checked={learnPrinted[line.id] !== false}
              onChange={(e) => setLearnPrinted((m) => ({ ...m, [line.id]: e.target.checked }))}
              className="h-3.5 w-3.5 accent-kelly-500"
            />
            Also save the printed numbers to this parcel
          </label>
        ) : null}
      </span>
    );
  }

  function identifierChips(line: TaxStatementLineRow) {
    const ids = (line.identifiers ?? []) as PrintedIdentifier[];
    if (ids.length === 0) return <span className="text-xs text-gray-400">No numbers printed</span>;
    return (
      <span className="flex flex-wrap gap-1">
        {ids.map((i, idx) => (
          <span key={idx} className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">
            <span className="text-gray-500">{i.label ?? IDENTIFIER_KIND_LABELS[i.kind as IdentifierKind] ?? i.kind}:</span> {i.value}
          </span>
        ))}
      </span>
    );
  }

  // The properties a statement is for, by name ("Betts Place, Trinity
  // Mountain"), for one-line mentions such as the Past due list.
  function landNames(s: TaxStatementRow): string {
    return statementLand(linesByStatement.get(s.id) ?? [], parcelById, propertyById)
      .map((g) => g.propertyName)
      .join(", ");
  }

  function statementLabel(s: TaxStatementRow) {
    const kind = ACCOUNT_KIND_LABEL[s.account_kind ?? "other"] ?? "Number";
    return s.account_number ? `${kind} ${s.account_number}` : (s.taxpayer_name_printed ?? "Statement");
  }

  // One property of an entity, as a table row and as a phone row; the
  // same formatted figures feed both.
  type PropertyRow = (typeof rollupRows)[number]["properties"][number];
  function propertyNameCell(p: PropertyRow) {
    return (
      <>
        {p.propertyId ? (
          <Link href={`/properties/${p.propertyId}`} className="font-medium text-pine-900 hover:underline">
            {p.name}
          </Link>
        ) : (
          <span className="text-gray-700">{p.name}</span>
        )}
        {p.note ? <span className="block text-xs text-amber-800">{p.note}</span> : null}
      </>
    );
  }
  function propertyTableRow(p: PropertyRow, namePad: string, keyPrefix = "", rowClass = "") {
    return (
      <tr key={keyPrefix + p.key} className={"border-b border-gray-100 last:border-0 " + rowClass}>
        <td className={`${namePad} py-1.5`}>{propertyNameCell(p)}</td>
        <td className="px-4 py-1.5 text-right tabular-nums">
          <span className={p.coverageClass}>{p.coverage}</span>
        </td>
        <td className="px-4 py-1.5 text-right tabular-nums">{p.due}</td>
        <td className="px-4 py-1.5 text-right tabular-nums">{p.paid}</td>
        <td className="px-4 py-1.5 text-right tabular-nums">
          <span className={p.outstandingClass}>{p.outstanding}</span>
        </td>
      </tr>
    );
  }
  function figureGrid(r: { coverage: string; coverageClass: string; due: string; paid: string; outstanding: string; outstandingClass: string }) {
    return (
      <span className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1.5 font-normal">
        {[
          { label: "Parcels covered", value: r.coverage, cls: r.coverageClass },
          { label: "Due", value: r.due, cls: "" },
          { label: "Paid", value: r.paid, cls: "" },
          { label: "Outstanding", value: r.outstanding, cls: r.outstandingClass },
        ]
          .filter((f) => f.value)
          .map((f) => (
            <span key={f.label} className="block min-w-0">
              <span className="block text-xs text-gray-500">{f.label}</span>
              <span className={"block tabular-nums " + f.cls}>{f.value}</span>
            </span>
          ))}
      </span>
    );
  }
  function propertyPhoneRow(p: PropertyRow) {
    return (
      <>
        <span className="block">{propertyNameCell(p)}</span>
        {figureGrid(p)}
      </>
    );
  }

  function linesTable(s: TaxStatementRow) {
    const sLines = (linesByStatement.get(s.id) ?? []).slice().sort((a, b) => a.line_no - b.line_no);
    if (sLines.length === 0) return <p className="text-xs text-gray-500">No lines on this statement.</p>;
    return (
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
              <th className="px-2 py-1.5">Numbers printed</th>
              <th className="px-2 py-1.5 text-right">Appraised</th>
              <th className="px-2 py-1.5 text-right">Assessed</th>
              <th className="px-2 py-1.5 text-right">Tax</th>
              <th className="px-2 py-1.5">Parcel</th>
            </tr>
          </thead>
          <tbody>
            {sLines.map((l) => {
              const parcel = l.parcel_id ? parcelById.get(l.parcel_id) : null;
              return (
                <tr key={l.id} className="border-b border-gray-100 align-top last:border-0">
                  <td className="px-2 py-1.5">
                    {identifierChips(l)}
                    {l.exemptions ? <p className="mt-0.5 text-xs text-gray-500">Exemptions: {l.exemptions}</p> : null}
                    {l.property_address ? <p className="text-xs text-gray-500">{l.property_address}</p> : null}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{l.appraised_value !== null ? formatDollars(l.appraised_value) : ""}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{l.assessed_value !== null ? formatDollars(l.assessed_value) : ""}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{formatDollars(l.tax_due)}</td>
                  <td className="px-2 py-1.5">
                    {l.line_type === "personal_property" ? (
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600" title="Business contents or equipment: taxed to the owner, not to a parcel">
                        Personal property, no parcel
                      </span>
                    ) : parcel ? (
                      <span>
                        {parcelName(parcel) ? <span className="block font-medium text-gray-900">{parcelName(parcel)}</span> : null}
                        <Link href={`/parcels/${parcel.id}`} className="font-medium text-kelly-700 hover:underline">
                          {parcel.parcel_number}
                        </Link>
                        <span className="text-gray-500"> · {propertyName.get(parcel.property_id) ?? ""}</span>
                        {l.match_evidence ? <p className="text-xs text-gray-500">{l.match_evidence}</p> : null}
                      </span>
                    ) : (
                      <span className="space-y-1">
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">Unmatched</span>
                        {matchControl(l)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Property Taxes</h1>
          <p className="mt-0.5 text-sm text-gray-600">
            Every parcel should be on a statement each year; a missing one is how a parcel quietly goes delinquent.
          </p>
        </div>
        {/* On a phone the controls take their own lines and wrap (they
            used to push the page 125px wider than the screen); from the
            sm breakpoint up this is the same single row as before. */}
        <span className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto sm:flex-nowrap">
          <Link
            href={`/taxes/report?year=${year}${entityFilter ? `&entity=${entityFilter}` : ""}`}
            className="rounded-lg bg-kelly-500 px-4 py-2 text-sm font-semibold text-white hover:bg-kelly-600"
          >
            Tax report
          </Link>
          {entities.length > 0 ? (
            <select value={entityFilter} onChange={(e) => setEntityFilter(e.target.value)} className={`${inputClass} max-w-full`}>
              <option value="">All entities</option>
              {entities.map((entity) => (
                <option key={entity.id} value={entity.id}>
                  {entity.name}
                </option>
              ))}
              <option value={NO_ENTITY}>No entity</option>
            </select>
          ) : null}
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className={inputClass}>
            {years.map((y) => (
              <option key={y} value={y}>
                Tax year {y}
              </option>
            ))}
          </select>
          {canUpload ? (
            <Link href="/taxes/upload" className="rounded-lg bg-kelly-500 px-4 py-2 text-sm font-semibold text-white hover:bg-kelly-600">
              + Upload statements
            </Link>
          ) : null}
        </span>
      </div>

      <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <Link
          href={`/taxes/packet?year=${year}${entityFilter && entityFilter !== NO_ENTITY ? `&entity=${entityFilter}` : ""}`}
          className="font-medium text-kelly-700 hover:underline"
        >
          Courthouse packet
        </Link>
        {canUpload ? (
          <>
            <Link href="/taxes/owners" className="font-medium text-kelly-700 hover:underline">
              Owners and shares
            </Link>
            <Link href="/taxes/reimbursements" className="font-medium text-kelly-700 hover:underline">
              Reimbursements
            </Link>
            <Link href="/taxes/accountant" className="font-medium text-kelly-700 hover:underline">
              Paid personally, for the accountant
            </Link>
          </>
        ) : null}
      </nav>

      {/* Past due, any year */}
      {pastDue.length > 0 ? (
        <section className="rounded-xl border border-red-200 bg-red-50 p-3">
          <h2 className="text-sm font-semibold text-red-800">
            Past due: {plural(pastDue.length, "statement")} still {pastDue.length === 1 ? "has" : "have"} a balance after the delinquent date
          </h2>
          <ul className="mt-1 space-y-1 text-sm text-red-900">
            {pastDue.map((s) => (
              <li key={s.id} className="flex flex-wrap items-baseline gap-x-2">
                <span>
                  {s.tax_year} · {s.county ? `${s.county} · ` : ""}
                  {statementLabel(s)}
                  {labelOf(s) ? ` (${labelOf(s)})` : ""}
                  {landNames(s) ? ` · ${landNames(s)}` : ""}: {formatDollars(Math.max(s.amount_due - (paidByStatement.get(s.id) ?? 0), 0))} unpaid, delinquent since{" "}
                  {formatDate(s.delinquent_date)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    // Its year, with the statement open; the entity
                    // filter is cleared so it cannot be hidden.
                    setEntityFilter("");
                    setYear(s.tax_year);
                    setExpanded(s.id);
                    window.setTimeout(() => document.getElementById(`statement-${s.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
                  }}
                  className="font-medium text-red-800 underline hover:text-red-950"
                >
                  Show in tax year {s.tax_year}
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-red-800">If one of these was paid, record the payment on its statement.</p>
        </section>
      ) : null}

      {/* The page opens on the latest year WITH statements; once this
          year's bills are out, say so if none has been uploaded, so that
          default never hides a whole missing year. */}
      {year !== currentYear && todayIso >= `${currentYear}-10-01` && !statements.some((s) => s.tax_year === currentYear) ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          No {currentYear} statements are on file yet. Counties usually mail {currentYear} bills by Oct 1.{" "}
          <button type="button" onClick={() => setYear(currentYear)} className="font-medium underline">
            Show tax year {currentYear}
          </button>
        </p>
      ) : null}

      {/* Summary tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: "Parcels", value: formatNumber(visibleParcels.length) },
          { label: "Parcels on a statement", value: `${formatNumber(coveredCount(visibleParcels, coveredParcelIds))} of ${formatNumber(visibleParcels.length)}` },
          { label: "Total due", value: formatDollars(totalDue) },
          { label: "Total paid", value: formatDollars(totalPaid) },
          { label: "Outstanding", value: formatDollars(totalOutstanding) },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-gray-200 bg-white p-3">
            <p className="text-lg font-semibold tabular-nums text-gray-900">{s.value}</p>
            <p className="text-xs text-gray-500">{s.label}</p>
          </div>
        ))}
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      {/* Multi-year change analysis: appraisals, effective rates, the
          decomposition of every tax change, and the flags worth a call
          to the revenue commissioner. Collapsed by default; all years'
          lines are already loaded. */}
      <details className="rounded-xl border border-gray-200 bg-white">
        <summary className="cursor-pointer px-4 py-3 text-base font-semibold text-gray-900">
          Tax change report
          <span className="ml-2 text-sm font-normal text-gray-500">
            year over year values, rates, and flags
          </span>
        </summary>
        <div className="border-t border-gray-200">
          <TaxChangeReport
            lines={lines}
            parcels={parcels}
            properties={properties}
            entities={entities}
          />
        </div>
      </details>

      {filteredRollup ? (
        <section className="rounded-xl border border-gray-200 bg-white">
          <h2 className="flex flex-wrap items-baseline gap-x-3 border-b border-gray-200 px-4 py-3 text-base font-semibold text-gray-900">
            {year} by property
            <span className="text-sm font-normal text-gray-500">{filteredRollup.name}</span>
            <button type="button" onClick={() => setEntityFilter("")} className="ml-auto text-sm font-medium text-kelly-700 hover:underline">
              All entities
            </button>
          </h2>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
                  <th className="px-4 py-2">Property</th>
                  <th className="px-4 py-2 text-right">Parcels covered</th>
                  <th className="px-4 py-2 text-right">Due</th>
                  <th className="px-4 py-2 text-right">Paid</th>
                  <th className="px-4 py-2 text-right">Outstanding</th>
                </tr>
              </thead>
              <tbody>
                {filteredRollup.properties.map((p) => propertyTableRow(p, "px-4"))}
                <tr className="border-t border-gray-200 font-semibold">
                  <td className="px-4 py-2">Total</td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    <span className={filteredRollup.coverageClass}>{filteredRollup.coverage}</span>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{filteredRollup.due}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{filteredRollup.paid}</td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    <span className={filteredRollup.outstandingClass}>{filteredRollup.outstanding}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-gray-100 overflow-hidden rounded-b-xl text-sm md:hidden">
            {filteredRollup.properties.map((p) => (
              <li key={p.key} className="px-4 py-3">
                {propertyPhoneRow(p)}
              </li>
            ))}
            <li className="px-4 py-3 font-semibold">
              <span className="block">Total</span>
              {figureGrid(filteredRollup)}
            </li>
          </ul>
        </section>
      ) : !entityFilter && rollupRows.length > 0 ? (
        <section className="rounded-xl border border-gray-200 bg-white">
          <h2 className="flex flex-wrap items-baseline gap-x-3 border-b border-gray-200 px-4 py-3 text-base font-semibold text-gray-900">
            {year} by entity
            <span className="text-sm font-normal text-gray-500">open an entity to see it by property</span>
            <button
              type="button"
              onClick={() => setOpenEntities(openEntities.size >= rollupRows.length ? new Set() : new Set(rollupRows.map((r) => r.key)))}
              className="ml-auto text-sm font-medium text-kelly-700 hover:underline"
            >
              {openEntities.size >= rollupRows.length ? "Hide properties" : "Show every property"}
            </button>
          </h2>
          {/* md and up: the table. */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
                  <th className="px-4 py-2">Entity</th>
                  <th className="px-4 py-2 text-right">Parcels covered</th>
                  <th className="px-4 py-2 text-right">Due</th>
                  <th className="px-4 py-2 text-right">Paid</th>
                  <th className="px-4 py-2 text-right">Outstanding</th>
                </tr>
              </thead>
              <tbody>
                {rollupRows.map((row) => {
                  const open = openEntities.has(row.key);
                  return [
                    <tr key={row.key} className="border-b border-gray-100 last:border-0">
                      <td className="px-4 py-2">
                        <span className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleEntity(row.key)}
                            aria-expanded={open}
                            aria-label={`${open ? "Hide" : "Show"} the properties of ${row.name}`}
                            className="-m-1 p-1 text-gray-400 hover:text-gray-700"
                          >
                            <span aria-hidden="true" className={"inline-block transition " + (open ? "rotate-90" : "")}>
                              &#9656;
                            </span>
                          </button>
                          <button onClick={() => setEntityFilter(row.key)} className={"text-left font-medium hover:underline " + row.nameClass}>
                            {row.name}
                          </button>
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        <span className={row.coverageClass}>{row.coverage}</span>
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{row.due}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{row.paid}</td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        <span className={row.outstandingClass}>{row.outstanding}</span>
                      </td>
                    </tr>,
                    ...(open ? row.properties.map((p) => propertyTableRow(p, "pl-11 pr-4", `${row.key}|`, "bg-gray-50")) : []),
                  ];
                })}
              </tbody>
            </table>
          </div>
          {/* Phones: one row per entity, the name on its own line and the
              same figures as label/value pairs, so nothing scrolls
              sideways. Tapping the name shows that entity only, as it
              does in the table; the arrow opens its properties. */}
          <ul className="divide-y divide-gray-100 overflow-hidden rounded-b-xl text-sm md:hidden">
            {rollupRows.map((row) => {
              const open = openEntities.has(row.key);
              return (
                <li key={row.key}>
                  <div className="px-4 py-3">
                    <span className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleEntity(row.key)}
                        aria-expanded={open}
                        aria-label={`${open ? "Hide" : "Show"} the properties of ${row.name}`}
                        className="-m-2 p-2 text-gray-400"
                      >
                        <span aria-hidden="true" className={"inline-block transition " + (open ? "rotate-90" : "")}>
                          &#9656;
                        </span>
                      </button>
                      <button type="button" onClick={() => setEntityFilter(row.key)} className={"min-w-0 flex-1 truncate text-left font-medium " + row.nameClass}>
                        {row.name}
                      </button>
                    </span>
                    {figureGrid(row)}
                  </div>
                  {open ? (
                    <ul className="divide-y divide-gray-100 border-t border-gray-100 bg-gray-50">
                      {row.properties.map((p) => (
                        <li key={p.key} className="py-2.5 pl-9 pr-4">
                          {propertyPhoneRow(p)}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {missingParcels.length > 0 ? (
        <section className="rounded-xl border border-amber-200 bg-white">
          <h2 className="border-b border-amber-100 bg-amber-50 px-4 py-3 text-base font-semibold text-amber-900">
            Not on any {year} statement: {formatNumber(missingParcels.length)} parcel{missingParcels.length === 1 ? "" : "s"}
          </h2>
          <p className="border-b border-gray-100 px-4 py-2 text-xs text-gray-500">
            Grouped by property. A statement usually covers every parcel on a property, so one upload
            clears a whole row. Expand a property to see its parcels.
          </p>
          <ul className="divide-y divide-gray-100">
            {missingByProperty.map((g) => (
              <li key={g.key}>
                <details className="group">
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-2.5 text-sm hover:bg-gray-50">
                    <span className="text-gray-400 transition group-open:rotate-90">&#9656;</span>
                    <span className="font-medium text-gray-900">{g.name}</span>
                    <span className="text-gray-500">
                      {formatNumber(g.parcels.length)} parcel{g.parcels.length === 1 ? "" : "s"}
                      {g.county ? ` · ${g.county}` : ""}
                    </span>
                    {canUpload ? (
                      <Link
                        href="/taxes/upload"
                        onClick={(e) => e.stopPropagation()}
                        className="ml-auto text-sm font-medium text-kelly-700 hover:underline"
                      >
                        Upload statement
                      </Link>
                    ) : null}
                  </summary>
                  <ul className="bg-gray-50 px-4 pb-2 pl-10 text-sm text-gray-700">
                    {g.parcels.map((p) => (
                      <li key={p.id} className="py-1">
                        <Link href={`/parcels/${p.id}`} className="hover:underline">
                          {parcelLabel(p)}
                        </Link>
                        {p.county && p.county !== g.county ? ` · ${p.county}` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </section>
      ) : visibleParcels.length > 0 ? (
        <p className="rounded-xl border border-kelly-100 bg-kelly-50 p-3 text-sm font-medium text-pine-900">Every parcel is on a {year} statement.</p>
      ) : null}

      {unmatchedLines.length > 0 ? (
        <section className="rounded-xl border border-gray-200 bg-white">
          <h2 className="border-b border-gray-200 px-4 py-3 text-base font-semibold text-gray-900">
            Unmatched lines ({unmatchedLines.length})
          </h2>
          <p className="px-4 pt-2 text-xs text-gray-500">
            Matching a line teaches the parcel every number printed on it, so next year's statement matches on its own.
          </p>
          <ul className="divide-y divide-gray-100">
            {unmatchedLines.map((l) => {
              const s = statementById.get(l.tax_statement_id);
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                  <span className="min-w-0 space-y-0.5">
                    {identifierChips(l)}
                    <span className="block text-xs text-gray-500">
                      {s ? [s.county, statementLabel(s), s.taxpayer_name_printed].filter(Boolean).join(" · ") : ""}
                      {" · "}
                      {formatDollars(l.tax_due)}
                    </span>
                  </span>
                  <span className="ml-auto">{matchControl(l)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* Personal property: bills with no parcel, followed by account. */}
      {personalRows.length > 0 ? (
        <section className="rounded-xl border border-gray-200 bg-white">
          <h2 className="border-b border-gray-200 px-4 py-3 text-base font-semibold text-gray-900">
            Personal property
            <span className="ml-2 text-sm font-normal text-gray-500">business contents and equipment, billed by account with no parcel</span>
          </h2>
          {personalMissing.length > 0 ? (
            <p className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900">
              {plural(personalMissing.length, "personal property bill")} from {year - 1} {personalMissing.length === 1 ? "has" : "have"} no {year} bill on
              file.
            </p>
          ) : null}
          <ul className="divide-y divide-gray-100">
            {personalRows.map((r) => {
              const st = r.statementId ? statementById.get(r.statementId) : null;
              const status = st ? statusOf(st) : null;
              const diff = r.tax !== null && r.priorTax !== null ? Math.round((r.tax - r.priorTax) * 100) / 100 : null;
              const change =
                diff === null
                  ? null
                  : diff === 0
                    ? `Same as ${r.priorYear}`
                    : `${diff > 0 ? "Up" : "Down"} ${formatDollars(Math.abs(diff))}${r.priorTax ? ` (${Math.round((Math.abs(diff) / r.priorTax) * 100)}%)` : ""} from ${r.priorYear}`;
              return (
                <li key={r.key} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 text-sm">
                  <span className="min-w-0 flex-1 basis-56">
                    <span className={"block font-medium " + (r.label ? "text-gray-900" : "text-gray-500")}>{r.label ?? "Not labeled yet"}</span>
                    <span className="block text-xs text-gray-500">
                      {[r.county, r.account_number ? `${ACCOUNT_KIND_LABEL[r.account_kind ?? "other"] ?? "Number"} ${r.account_number}` : null, r.taxpayer]
                        .filter(Boolean)
                        .join(" · ")}
                      {r.entity_id ? (
                        <span className="ml-1 rounded-full bg-kelly-50 px-2 py-0.5 font-medium text-pine-900">{entityName(r.entity_id)}</span>
                      ) : null}
                    </span>
                  </span>
                  <span className="grid grid-cols-3 gap-x-5 tabular-nums">
                    <span>
                      <span className="block text-xs text-gray-500">{r.priorYear ?? year - 1} tax</span>
                      {r.priorTax !== null ? formatDollars(r.priorTax) : <span className="text-gray-400">none</span>}
                    </span>
                    <span>
                      <span className="block text-xs text-gray-500">{year} tax</span>
                      {r.tax !== null ? formatDollars(r.tax) : <span className="font-medium text-amber-900">Not on file</span>}
                    </span>
                    <span>
                      <span className="block text-xs text-gray-500">{year} value</span>
                      {r.appraised !== null ? formatDollars(r.appraised) : <span className="text-gray-400">not printed</span>}
                    </span>
                  </span>
                  <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
                    {change ? <span className="text-xs text-gray-600">{change}</span> : null}
                    {st && status ? (
                      <>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TAX_STATUS_CLASSES[status]}`}>{TAX_STATUS_LABELS[status]}</span>
                        <button type="button" onClick={() => showStatement(st.id)} className="text-sm text-gray-500 hover:underline">
                          Details
                        </button>
                      </>
                    ) : canUpload ? (
                      <Link href="/taxes/upload" className="text-sm font-medium text-kelly-700 hover:underline">
                        Upload the {year} bill
                      </Link>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {selected.size > 0 ? (
        <div className="sticky top-16 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-kelly-100 bg-kelly-50 p-3 shadow-md">
          <span className="text-sm font-medium text-pine-900">{selected.size} selected</span>
          <input type="date" value={batchDate} onChange={(e) => setBatchDate(e.target.value)} className={inputClass} />
          <input value={batchMethod} onChange={(e) => setBatchMethod(e.target.value)} placeholder="Check # / method" className={`${inputClass} w-40`} />
          {owners.length > 0 ? (
            <select value={batchPaidBy} onChange={(e) => setBatchPaidBy(e.target.value)} className={inputClass} title="Who paid the county">
              <option value="">Paid by the entity</option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  Paid personally by {o.name}
                </option>
              ))}
            </select>
          ) : null}
          <label className="flex items-center gap-1.5 text-xs text-pine-900" title="One receipt that covers every selected bill, such as a county master receipt">
            Receipt for all
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              onChange={(e) => setBatchReceipt(e.target.files?.[0] ?? null)}
              className="max-w-52 text-xs"
            />
          </label>
          <button
            onClick={recordBatch}
            disabled={savingPayment}
            className="rounded-lg bg-kelly-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-kelly-600 disabled:opacity-50"
          >
            {savingPayment ? "Saving..." : "Record payment for selected"}
          </button>
          <button onClick={() => setSelected(new Set())} className="text-sm text-gray-600 hover:underline">
            Clear
          </button>
          {batchError ? <p className="basis-full text-sm text-red-600">{batchError}</p> : null}
        </div>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold text-gray-900">Statements on file for {year}</h2>
        {yearStatements.length === 0 ? (
          <p className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-500">
            No statements yet for {year}.
            {canUpload ? (
              <>
                {" "}
                <Link href="/taxes/upload" className="font-medium text-kelly-700 hover:underline">
                  Upload the first one
                </Link>
                .
              </>
            ) : null}
          </p>
        ) : (
          <ul className="space-y-2">
            {yearStatements.map((s) => {
              const paid = paidByStatement.get(s.id) ?? 0;
              const status = statusOf(s);
              const sLines = linesByStatement.get(s.id) ?? [];
              const parcelCount = new Set(sLines.filter((l) => l.parcel_id).map((l) => l.parcel_id)).size;
              const unmatched = sLines.filter((l) => l.line_type === "real_property" && !l.parcel_id).length;
              const personal = isPersonalPropertyStatement(sLines);
              const covers = labelOf(s);
              // The land on the bill: each property, then the owner's
              // names for its parcels (migration 0056).
              const land = statementLand(sLines, parcelById, propertyById);
              const mismatched = entityMismatches(s.entity_id, land);
              const statementPayments = payments.filter((p) => p.tax_statement_id === s.id);
              return (
                <li
                  key={s.id}
                  id={`statement-${s.id}`}
                  ref={s.id === urlStatement ? statementScrollRef : undefined}
                  className="rounded-xl border border-gray-200 bg-white p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {status !== "paid" ? (
                      <input
                        type="checkbox"
                        checked={selected.has(s.id)}
                        onChange={() => toggleSelected(s.id)}
                        className="h-4 w-4 accent-kelly-500"
                        title="Select for batch payment"
                      />
                    ) : (
                      <span className="w-4" />
                    )}
                    <span className="min-w-0">
                      <span className="font-medium text-gray-900">
                        {s.county ? `${s.county} · ` : ""}
                        {statementLabel(s)}
                        {covers ? <span className="font-normal text-gray-700"> · {covers}</span> : null}
                        {personal ? (
                          <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">Personal property</span>
                        ) : null}
                      </span>
                      {land.length > 0 ? (
                        <span className="block text-sm text-gray-700">
                          {land.map((g, i) => {
                            const detail = groupDetail(g);
                            return (
                              <span key={g.propertyId}>
                                {i > 0 ? <span className="text-gray-400"> · </span> : null}
                                <Link href={`/properties/${g.propertyId}`} className="font-semibold text-pine-900 hover:underline">
                                  {g.propertyName}
                                </Link>
                                {detail ? `: ${detail}` : null}
                              </span>
                            );
                          })}
                        </span>
                      ) : null}
                      {mismatched.length > 0 ? (
                        <span className="block text-xs font-medium text-amber-800">
                          {mismatched.map((g) => `${g.propertyName} is under ${entityName(g.entityId) ?? "another entity"}`).join("; ")}, but this bill is
                          filed under {entityName(s.entity_id)}. If the bill is right, change the property&apos;s entity; if not, change the entity under Details.
                        </span>
                      ) : null}
                      <span className="block text-xs text-gray-500">
                        {s.taxpayer_name_printed ?? ""}
                        {s.entity_id ? (
                          <span className="ml-1 rounded-full bg-kelly-50 px-2 py-0.5 font-medium text-pine-900" title={s.entity_evidence ?? ""}>
                            {entityName(s.entity_id)}
                          </span>
                        ) : null}
                        {personal ? " · no parcel" : ` · ${sLines.length} line${sLines.length === 1 ? "" : "s"}`}
                        {parcelCount > 0 ? `, ${parcelCount} parcel${parcelCount === 1 ? "" : "s"}` : ""}
                        {unmatched > 0 ? <span className="ml-1 text-amber-800">{unmatched} unmatched</span> : null}
                        {s.due_date ? ` · due ${formatDate(s.due_date)}` : ""}
                      </span>
                    </span>
                    <span className="ml-auto flex flex-wrap items-center gap-2">
                      {!s.reconciled ? (
                        <span
                          className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900"
                          title="The lines do not add up to the statement total"
                        >
                          Lines {formatDollars(s.line_total ?? 0)} vs total {formatDollars(s.amount_due)}
                        </span>
                      ) : null}
                      <span className="text-sm font-medium tabular-nums text-gray-900">{formatDollars(s.amount_due)}</span>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TAX_STATUS_CLASSES[status]}`}>
                        {TAX_STATUS_LABELS[status]}
                        {status === "partial" ? ` (${formatDollars(paid)})` : ""}
                      </span>
                      {paid > s.amount_due + 0.005 ? (
                        <span
                          className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900"
                          title="More has been recorded as paid than the statement total. Check the payments under Details."
                        >
                          Overpaid by {formatDollars(paid - s.amount_due)}
                        </span>
                      ) : null}
                      {status !== "paid" ? (
                        <button
                          onClick={() => {
                            setPaymentError(null);
                            setRecordingFor(recordingFor === s.id ? null : s.id);
                          }}
                          className="text-sm font-medium text-kelly-700 hover:underline"
                        >
                          Record payment
                        </button>
                      ) : null}
                      <button onClick={() => setExpanded(expanded === s.id ? null : s.id)} className="text-sm text-gray-500 hover:underline">
                        {expanded === s.id ? "Close" : "Details"}
                      </button>
                      {/* Admins only: deleting takes the statement's payments
                          with it, and only an admin can upload the bill
                          again to replace it. On the row, not under
                          Details, so it can be found. */}
                      {canUpload ? (
                        <button
                          onClick={() => deleteStatement(s)}
                          disabled={deleting !== null}
                          className="text-sm font-medium text-red-600 hover:underline disabled:opacity-50"
                        >
                          {deleting === s.id ? "Deleting..." : "Delete"}
                        </button>
                      ) : null}
                    </span>
                  </div>

                  {recordingFor === s.id ? paymentForm(s) : null}

                  {expanded === s.id ? (
                    <div className="mt-3 space-y-3 border-t border-gray-100 pt-3 text-sm">
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
                        {[
                          ["Authority", s.authority_name],
                          ["Taxpayer as printed", s.taxpayer_name_printed],
                          ["C/O", s.care_of_printed],
                          ["Delinquent date", formatDate(s.delinquent_date)],
                          ["Entity evidence", s.entity_evidence],
                          ["Notes", s.notes],
                        ]
                          .filter(([, v]) => v)
                          .map(([label, value]) => (
                            <div key={label as string}>
                              <dt className="text-xs text-gray-500">{label}</dt>
                              <dd className="text-gray-900">{value}</dd>
                            </div>
                          ))}
                        <div>
                          <dt className="text-xs text-gray-500">What it covers</dt>
                          <dd className="text-gray-900">
                            {editingLabel === s.id ? (
                              <span className="flex flex-wrap items-center gap-1.5">
                                <input
                                  value={labelDraft}
                                  onChange={(e) => setLabelDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") saveLabel(s);
                                    if (e.key === "Escape") setEditingLabel(null);
                                  }}
                                  placeholder="e.g. Contents within business"
                                  maxLength={120}
                                  autoFocus
                                  className={`${inputClass} min-w-0 flex-1`}
                                />
                                <button onClick={() => saveLabel(s)} disabled={savingLabel} className="text-xs font-medium text-kelly-700 hover:underline disabled:opacity-50">
                                  {savingLabel ? "Saving..." : "Save"}
                                </button>
                                <button onClick={() => setEditingLabel(null)} className="text-xs text-gray-500 hover:underline">
                                  Cancel
                                </button>
                                {s.account_number ? (
                                  <span className="basis-full text-xs text-gray-500">Saved for every year of this account.</span>
                                ) : null}
                              </span>
                            ) : (
                              <>
                                {covers ?? <span className="text-gray-500">Not set</span>}{" "}
                                <button
                                  onClick={() => {
                                    setLabelDraft(covers ?? "");
                                    setEditingLabel(s.id);
                                  }}
                                  className="text-xs font-medium text-kelly-700 hover:underline"
                                >
                                  {covers ? "Change" : "Add"}
                                </button>
                              </>
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-gray-500">Entity</dt>
                          <dd className="text-gray-900">
                            {editingEntity === s.id ? (
                              <select
                                defaultValue={s.entity_id ?? ""}
                                onChange={(e) => setStatementEntity(s, e.target.value)}
                                className={inputClass}
                              >
                                <option value="">No entity</option>
                                {entities.map((e) => (
                                  <option key={e.id} value={e.id}>
                                    {e.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <>
                                {entityName(s.entity_id) ?? "None"}{" "}
                                <button onClick={() => setEditingEntity(s.id)} className="text-xs font-medium text-kelly-700 hover:underline">
                                  Change
                                </button>
                              </>
                            )}
                          </dd>
                        </div>
                      </dl>

                      <div>
                        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Lines</p>
                        {linesTable(s)}
                      </div>

                      {statementPayments.length > 0 ? (
                        <div>
                          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Payments</p>
                          <ul className="space-y-1">
                            {statementPayments.map((p) => (
                              <li key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span>{formatDate(p.paid_date)}</span>
                                <span className="font-medium">{formatDollars(p.amount)}</span>
                                <span className="text-gray-500">{[p.method, p.memo].filter(Boolean).join(" · ")}</span>
                                {/* Who paid: the entity, or an owner out of
                                    their own pocket (the reimbursement and
                                    accountant reports read this). */}
                                {owners.length > 0 && canUpload ? (
                                  <select
                                    value={p.paid_by_owner_id ?? ""}
                                    onChange={(e) => setPaidBy(p, e.target.value)}
                                    className="rounded-lg border border-gray-300 px-1.5 py-0.5 text-xs text-gray-700"
                                    title="Who paid the county"
                                  >
                                    <option value="">Paid by the entity</option>
                                    {owners.map((o) => (
                                      <option key={o.id} value={o.id}>
                                        Paid personally by {o.name}
                                      </option>
                                    ))}
                                  </select>
                                ) : p.paid_by_owner_id ? (
                                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">Paid personally by {ownerName(p.paid_by_owner_id)}</span>
                                ) : null}
                                {p.receipt_document_id ? (
                                  <span className="flex items-center gap-1.5 text-xs">
                                    <Link href={`/documents/${p.receipt_document_id}`} className="font-medium text-kelly-700 hover:underline">
                                      Receipt
                                    </Link>
                                    <button onClick={() => removeReceipt(p)} className="text-gray-500 hover:underline">
                                      Remove
                                    </button>
                                  </span>
                                ) : (
                                  <label className="cursor-pointer text-xs font-medium text-kelly-700 hover:underline">
                                    {uploadingReceipt === p.id ? "Saving the receipt..." : "Add receipt"}
                                    <input
                                      type="file"
                                      accept="application/pdf,image/jpeg,image/png"
                                      disabled={uploadingReceipt !== null}
                                      onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        e.target.value = "";
                                        if (file) addReceipt(p, s, file);
                                      }}
                                      className="sr-only"
                                    />
                                  </label>
                                )}
                                <button onClick={() => deleteTaxPayment(p.id)} className="ml-auto text-xs font-medium text-red-600 hover:underline">
                                  Delete
                                </button>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}

                      <div>
                        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Statement document</p>
                        {s.source_document_id ? (
                          <Link href={`/documents/${s.source_document_id}`} className="text-sm font-medium text-kelly-700 hover:underline">
                            Open the uploaded statement
                          </Link>
                        ) : null}
                        <EntityDocuments orgId={orgId} entityType="tax_statement" entityId={s.id} />
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
