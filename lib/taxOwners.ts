// WHO OWNS A TRACT, WHO PAID ITS TAX, AND WHO OWES WHOM.
//
// Some tracts are owned by several people, each with a share, and one of
// them pays the county out of their own pocket. Two reports come from
// that (migration 0057):
//   * the reimbursement report: what each co-owner owes the one who paid;
//   * the accountant's report: for each person and calendar year, what
//     they paid the county, what part of it was the co-owners', and their
//     own share of tax a co-owner paid, with the receipts.
//
// A payment is recorded on a statement. It is spread over the statement's
// lines by tax (as everywhere else), each line follows its parcel to its
// property, and the property's owners split it by their shares. A line
// that is personal property, or not matched to a parcel, or on a property
// with no owners listed, is not split: it stays with whoever paid.
// Pure; unit tested in taxOwners.test.ts.

import { allocationBasis } from "@/lib/tax";

export interface OwnerRow {
  id: string;
  name: string;
  notes?: string | null;
}

export interface PropertyOwnerRow {
  id: string;
  property_id: string;
  owner_id: string;
  share_pct: number;
}

export interface TaxReimbursementRow {
  id: string;
  tax_payment_id: string;
  owner_id: string; // the co-owner who paid their share back
  amount: number;
  paid_date: string;
  method: string | null;
  memo: string | null;
}

export interface OwnerPayment {
  id: string;
  tax_statement_id: string;
  paid_date: string;
  amount: number;
  method: string | null;
  memo?: string | null;
  paid_by_owner_id?: string | null;
  receipt_document_id?: string | null;
}

export interface OwnerStatement {
  id: string;
  tax_year: number;
  county: string | null;
  account_number: string | null;
  account_kind?: string | null;
  taxpayer_name_printed?: string | null;
  amount_due: number;
  line_total?: number | null;
  label?: string | null;
}

export interface OwnerLine {
  id: string;
  tax_statement_id: string;
  line_type: string;
  parcel_id: string | null;
  tax_due: number;
}

export interface OwnerTaxInput {
  owners: OwnerRow[];
  shares: PropertyOwnerRow[];
  payments: OwnerPayment[];
  statements: OwnerStatement[];
  lines: OwnerLine[];
  parcels: Array<{ id: string; property_id: string }>;
  properties: Array<{ id: string; name: string }>;
  reimbursements: TaxReimbursementRow[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

const ACCOUNT_KIND: Record<string, string> = {
  account_number: "Account",
  receipt_number: "Receipt",
  key_number: "Key",
  parcel_number: "Parcel",
  bill_number: "Bill",
  other: "Number",
};

// How a bill is named in a row: "Lawrence · Account 8060".
export function billName(s: OwnerStatement): string {
  const number = s.account_number
    ? `${ACCOUNT_KIND[s.account_kind ?? "other"] ?? "Number"} ${s.account_number}`
    : (s.taxpayer_name_printed ?? "Statement");
  return [s.county, number].filter(Boolean).join(" · ");
}

// ---------------------------------------------------------------- shares

// The shares on a property and what they add to. Shares are entered in
// percent; three owners at 33.3, 33.3 and 33 add to 99.6, and the report
// says so instead of quietly stretching them to 100.
export function shareTotal(shares: PropertyOwnerRow[], propertyId: string): number {
  return r2(shares.filter((s) => s.property_id === propertyId).reduce((a, s) => a + Number(s.share_pct), 0));
}

export function sharesComplete(total: number): boolean {
  return Math.abs(total - 100) < 0.005;
}

// ---------------------------------------------------------------- one payment, split

export interface PaymentPart {
  kind: "property" | "personal" | "unmatched";
  propertyId: string | null;
  propertyName: string;
  amount: number; // the part of the payment that falls here
  shares: Array<{ ownerId: string; pct: number; amount: number }>;
  sharePctTotal: number; // 0 when the property has no owners listed
}

interface Index {
  statementById: Map<string, OwnerStatement>;
  linesByStatement: Map<string, OwnerLine[]>;
  propertyOfParcel: Map<string, string>;
  propertyName: Map<string, string>;
  sharesByProperty: Map<string, PropertyOwnerRow[]>;
  ownerName: Map<string, string>;
}

function index(inp: OwnerTaxInput): Index {
  const linesByStatement = new Map<string, OwnerLine[]>();
  for (const l of inp.lines) linesByStatement.set(l.tax_statement_id, [...(linesByStatement.get(l.tax_statement_id) ?? []), l]);
  const sharesByProperty = new Map<string, PropertyOwnerRow[]>();
  for (const s of inp.shares) sharesByProperty.set(s.property_id, [...(sharesByProperty.get(s.property_id) ?? []), s]);
  return {
    statementById: new Map(inp.statements.map((s) => [s.id, s])),
    linesByStatement,
    propertyOfParcel: new Map(inp.parcels.map((p) => [p.id, p.property_id])),
    propertyName: new Map(inp.properties.map((p) => [p.id, p.name])),
    sharesByProperty,
    ownerName: new Map(inp.owners.map((o) => [o.id, o.name])),
  };
}

function splitWith(ix: Index, payment: OwnerPayment): PaymentPart[] {
  const lines = ix.linesByStatement.get(payment.tax_statement_id) ?? [];
  const lineTotal = lines.reduce((a, l) => a + (Number(l.tax_due) || 0), 0);
  const basis = allocationBasis(ix.statementById.get(payment.tax_statement_id), lineTotal);
  const amount = Number(payment.amount) || 0;
  const parts = new Map<string, PaymentPart>();
  for (const l of lines) {
    const share = lineTotal > 0 ? (amount * (Number(l.tax_due) || 0)) / basis : amount / lines.length;
    const propertyId = l.line_type === "real_property" && l.parcel_id ? (ix.propertyOfParcel.get(l.parcel_id) ?? null) : null;
    const kind: PaymentPart["kind"] = l.line_type === "personal_property" ? "personal" : propertyId ? "property" : "unmatched";
    const key = kind === "property" ? propertyId! : kind;
    const part =
      parts.get(key) ??
      ({
        kind,
        propertyId: kind === "property" ? propertyId : null,
        propertyName: kind === "property" ? (ix.propertyName.get(propertyId!) ?? "Property") : kind === "personal" ? "Personal property" : "Not tied to a parcel",
        amount: 0,
        shares: [],
        sharePctTotal: 0,
      } as PaymentPart);
    part.amount += share;
    parts.set(key, part);
  }
  // A payment on a statement with no lines at all is one undivided part.
  if (lines.length === 0 && amount > 0) {
    parts.set("unmatched", { kind: "unmatched", propertyId: null, propertyName: "Not tied to a parcel", amount, shares: [], sharePctTotal: 0 });
  }
  const order = { property: 0, personal: 1, unmatched: 2 } as const;
  return [...parts.values()]
    .map((p) => {
      const amountR = r2(p.amount);
      const owners = p.propertyId ? (ix.sharesByProperty.get(p.propertyId) ?? []) : [];
      return {
        ...p,
        amount: amountR,
        shares: owners.map((o) => ({ ownerId: o.owner_id, pct: Number(o.share_pct), amount: r2((amountR * Number(o.share_pct)) / 100) })),
        sharePctTotal: r2(owners.reduce((a, o) => a + Number(o.share_pct), 0)),
      };
    })
    .sort((a, b) => order[a.kind] - order[b.kind] || a.propertyName.localeCompare(b.propertyName));
}

// One payment split into the properties it paid for, each with its
// owners' shares.
export function splitPayment(inp: OwnerTaxInput, payment: OwnerPayment): PaymentPart[] {
  return splitWith(index(inp), payment);
}

// ---------------------------------------------------------------- reimbursements

export interface OwedLine {
  paymentId: string;
  statementId: string;
  taxYear: number;
  bill: string;
  paidDate: string;
  method: string | null;
  propertyId: string;
  propertyName: string;
  propertyTax: number; // the part of the payment on this property
  pct: number;
  owed: number;
}

export interface OwedGroup {
  key: string; // payer|ower
  payerId: string;
  owerId: string;
  lines: OwedLine[];
  owed: number;
  reimbursed: number;
  balance: number;
  reimbursements: TaxReimbursementRow[];
  // What is still owed on each payment, for recording a reimbursement.
  byPayment: Array<{ paymentId: string; owed: number; reimbursed: number; balance: number }>;
}

export interface ReimbursementReport {
  groups: OwedGroup[];
  notes: string[];
  taxYears: number[]; // tax years that have a personally paid bill
}

const pctText = (n: number) => `${Number(n.toFixed(4))}%`;

// What each co-owner owes the owner who paid the county. taxYear narrows
// it to one tax year's bills; null is every year.
export function reimbursementReport(inp: OwnerTaxInput, taxYear: number | null = null): ReimbursementReport {
  const ix = index(inp);
  const groups = new Map<string, OwedGroup>();
  const notes = new Set<string>();
  const years = new Set<number>();
  const reimbursedOn = new Map<string, TaxReimbursementRow[]>(); // payment|owner
  for (const r of inp.reimbursements) {
    const k = `${r.tax_payment_id}|${r.owner_id}`;
    reimbursedOn.set(k, [...(reimbursedOn.get(k) ?? []), r]);
  }
  const personal = inp.payments
    .filter((p) => p.paid_by_owner_id)
    .slice()
    .sort((a, b) => a.paid_date.localeCompare(b.paid_date));
  for (const p of personal) {
    const s = ix.statementById.get(p.tax_statement_id);
    if (!s) continue;
    years.add(s.tax_year);
    if (taxYear !== null && s.tax_year !== taxYear) continue;
    const payer = p.paid_by_owner_id!;
    for (const part of splitWith(ix, p)) {
      if (part.kind !== "property" || !part.propertyId) continue;
      if (part.shares.length === 0) {
        notes.add(`${part.propertyName} has no owners listed, so what ${ix.ownerName.get(payer) ?? "an owner"} paid on it is not split.`);
        continue;
      }
      if (!sharesComplete(part.sharePctTotal)) {
        notes.add(
          `The shares on ${part.propertyName} add to ${pctText(part.sharePctTotal)}, not 100%, so ${pctText(Math.abs(r2(100 - part.sharePctTotal)))} of its tax is ${part.sharePctTotal < 100 ? "not assigned to anyone" : "assigned twice"}.`
        );
      }
      for (const sh of part.shares) {
        if (sh.ownerId === payer || sh.amount <= 0) continue;
        const key = `${payer}|${sh.ownerId}`;
        const g =
          groups.get(key) ??
          ({ key, payerId: payer, owerId: sh.ownerId, lines: [], owed: 0, reimbursed: 0, balance: 0, reimbursements: [], byPayment: [] } as OwedGroup);
        g.lines.push({
          paymentId: p.id,
          statementId: s.id,
          taxYear: s.tax_year,
          bill: billName(s),
          paidDate: p.paid_date,
          method: p.method,
          propertyId: part.propertyId,
          propertyName: part.propertyName,
          propertyTax: part.amount,
          pct: sh.pct,
          owed: sh.amount,
        });
        groups.set(key, g);
      }
    }
  }
  for (const g of groups.values()) {
    const paymentIds = [...new Set(g.lines.map((l) => l.paymentId))];
    g.byPayment = paymentIds.map((paymentId) => {
      const owed = r2(g.lines.filter((l) => l.paymentId === paymentId).reduce((a, l) => a + l.owed, 0));
      const rows = reimbursedOn.get(`${paymentId}|${g.owerId}`) ?? [];
      g.reimbursements.push(...rows);
      const reimbursed = r2(rows.reduce((a, r) => a + Number(r.amount), 0));
      return { paymentId, owed, reimbursed, balance: r2(Math.max(owed - reimbursed, 0)) };
    });
    g.reimbursements.sort((a, b) => a.paid_date.localeCompare(b.paid_date));
    g.owed = r2(g.byPayment.reduce((a, b) => a + b.owed, 0));
    g.reimbursed = r2(g.byPayment.reduce((a, b) => a + b.reimbursed, 0));
    g.balance = r2(g.byPayment.reduce((a, b) => a + b.balance, 0));
  }
  const name = (id: string) => ix.ownerName.get(id) ?? "";
  return {
    groups: [...groups.values()].sort((a, b) => name(a.owerId).localeCompare(name(b.owerId)) || name(a.payerId).localeCompare(name(b.payerId))),
    notes: [...notes].sort(),
    taxYears: [...years].sort((a, b) => b - a),
  };
}

// ---------------------------------------------------------------- the accountant's report

export interface AccountantPaidRow {
  paymentId: string;
  statementId: string;
  paidDate: string;
  taxYear: number;
  bill: string;
  covers: string | null; // "What it covers" on the bill, if set
  method: string | null;
  receiptDocumentId: string | null;
  amount: number; // paid to the county
  ownAmount: number; // this owner's share of it
  othersAmount: number; // the co-owners' shares of it
  receivedBack: number; // what the co-owners have paid back on it
  parts: Array<{ propertyName: string; amount: number; ownPct: number | null; ownAmount: number; othersAmount: number }>;
}

export interface AccountantShareRow {
  paymentId: string;
  statementId: string;
  paidDate: string; // when the co-owner paid the county
  payerId: string;
  taxYear: number;
  bill: string;
  propertyName: string;
  receiptDocumentId: string | null;
  pct: number;
  amount: number; // this owner's share
  paidBack: number; // what this owner has paid the co-owner on it
  paidBackDates: string[];
}

export interface AccountantOwner {
  ownerId: string;
  name: string;
  paid: AccountantPaidRow[];
  shares: AccountantShareRow[];
  totals: {
    paidToCounty: number;
    coOwnersShare: number;
    receivedBack: number;
    shareOfOthers: number;
    paidBack: number;
    // Paid to the county, less the co-owners' shares, plus this owner's
    // share of what a co-owner paid.
    borne: number;
  };
  receiptIds: string[];
  missingReceipts: number; // payments this owner made with no receipt on file
}

export interface AccountantReport {
  year: number;
  owners: AccountantOwner[];
  years: number[]; // calendar years with a personally paid bill
  notes: string[];
}

// For each owner: the county tax they paid personally in a calendar year
// (the year the money went out), and their share of tax a co-owner paid
// that year. ownerId narrows it to one person.
export function accountantReport(inp: OwnerTaxInput, year: number, ownerId: string | null = null): AccountantReport {
  const ix = index(inp);
  const notes = new Set<string>();
  const personal = inp.payments.filter((p) => p.paid_by_owner_id);
  const years = [...new Set(personal.map((p) => Number(p.paid_date.slice(0, 4))))].filter((y) => y > 1900).sort((a, b) => b - a);
  const inYear = personal
    .filter((p) => Number(p.paid_date.slice(0, 4)) === year)
    .slice()
    .sort((a, b) => a.paid_date.localeCompare(b.paid_date));
  const reimbursedOn = new Map<string, TaxReimbursementRow[]>();
  for (const r of inp.reimbursements) reimbursedOn.set(r.tax_payment_id, [...(reimbursedOn.get(r.tax_payment_id) ?? []), r]);

  const byOwner = new Map<string, AccountantOwner>();
  const get = (id: string) => {
    let o = byOwner.get(id);
    if (!o) {
      o = {
        ownerId: id,
        name: ix.ownerName.get(id) ?? "Owner",
        paid: [],
        shares: [],
        totals: { paidToCounty: 0, coOwnersShare: 0, receivedBack: 0, shareOfOthers: 0, paidBack: 0, borne: 0 },
        receiptIds: [],
        missingReceipts: 0,
      };
      byOwner.set(id, o);
    }
    return o;
  };

  for (const p of inYear) {
    const s = ix.statementById.get(p.tax_statement_id);
    if (!s) continue;
    const payer = p.paid_by_owner_id!;
    const parts = splitWith(ix, p);
    const back = reimbursedOn.get(p.id) ?? [];
    const row: AccountantPaidRow = {
      paymentId: p.id,
      statementId: s.id,
      paidDate: p.paid_date,
      taxYear: s.tax_year,
      bill: billName(s),
      covers: (s.label ?? "").trim() || null,
      method: p.method,
      receiptDocumentId: p.receipt_document_id ?? null,
      amount: r2(Number(p.amount)),
      ownAmount: 0,
      othersAmount: 0,
      receivedBack: r2(back.reduce((a, r) => a + Number(r.amount), 0)),
      parts: [],
    };
    for (const part of parts) {
      const others = r2(part.shares.filter((sh) => sh.ownerId !== payer).reduce((a, sh) => a + sh.amount, 0));
      const mine = part.shares.find((sh) => sh.ownerId === payer) ?? null;
      // Whatever is not a co-owner's stays with the one who paid: their
      // own share, a property with no owners listed, personal property.
      row.parts.push({ propertyName: part.propertyName, amount: part.amount, ownPct: mine ? mine.pct : part.shares.length ? 0 : null, ownAmount: r2(part.amount - others), othersAmount: others });
      if (part.kind === "property" && part.shares.length > 0 && !sharesComplete(part.sharePctTotal)) {
        notes.add(`The shares on ${part.propertyName} add to ${pctText(part.sharePctTotal)}, not 100%. Whatever is not assigned to a co-owner is counted to the owner who paid.`);
      }
      // The co-owners' side of the same payment.
      for (const sh of part.shares) {
        if (sh.ownerId === payer || sh.amount <= 0) continue;
        const mineBack = back.filter((r) => r.owner_id === sh.ownerId);
        // A co-owner's repayment is recorded per payment; where a payment
        // covers two properties they share, it is counted on the first.
        const firstForOwner = !get(sh.ownerId).shares.some((x) => x.paymentId === p.id);
        get(sh.ownerId).shares.push({
          paymentId: p.id,
          statementId: s.id,
          paidDate: p.paid_date,
          payerId: payer,
          taxYear: s.tax_year,
          bill: billName(s),
          propertyName: part.propertyName,
          receiptDocumentId: p.receipt_document_id ?? null,
          pct: sh.pct,
          amount: sh.amount,
          paidBack: firstForOwner ? r2(mineBack.reduce((a, r) => a + Number(r.amount), 0)) : 0,
          paidBackDates: firstForOwner ? mineBack.map((r) => r.paid_date).sort() : [],
        });
      }
    }
    row.othersAmount = r2(row.parts.reduce((a, x) => a + x.othersAmount, 0));
    row.ownAmount = r2(row.amount - row.othersAmount);
    get(payer).paid.push(row);
  }

  for (const o of byOwner.values()) {
    const t = o.totals;
    t.paidToCounty = r2(o.paid.reduce((a, x) => a + x.amount, 0));
    t.coOwnersShare = r2(o.paid.reduce((a, x) => a + x.othersAmount, 0));
    t.receivedBack = r2(o.paid.reduce((a, x) => a + x.receivedBack, 0));
    t.shareOfOthers = r2(o.shares.reduce((a, x) => a + x.amount, 0));
    t.paidBack = r2(o.shares.reduce((a, x) => a + x.paidBack, 0));
    t.borne = r2(t.paidToCounty - t.coOwnersShare + t.shareOfOthers);
    o.receiptIds = [...new Set([...o.paid.map((x) => x.receiptDocumentId), ...o.shares.map((x) => x.receiptDocumentId)].filter((x): x is string => !!x))];
    o.missingReceipts = o.paid.filter((x) => !x.receiptDocumentId).length;
  }
  return {
    year,
    owners: [...byOwner.values()].filter((o) => !ownerId || o.ownerId === ownerId).sort((a, b) => a.name.localeCompare(b.name)),
    years,
    notes: [...notes].sort(),
  };
}
