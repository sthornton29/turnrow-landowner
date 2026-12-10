import { describe, expect, it } from "vitest";
import { accountantReport, billName, reimbursementReport, shareTotal, sharesComplete, splitPayment, type OwnerTaxInput } from "@/lib/taxOwners";

// Mitchell Place: Ann 50, Dee 50. Rockhouse: Ann, Dee and Cal at 33.3 /
// 33.3 / 33. Redd Farm: Ann alone. Homeplace has no owners listed.
function base(): OwnerTaxInput {
  return {
    owners: [
      { id: "ann", name: "Ann" },
      { id: "dee", name: "Dee" },
      { id: "cal", name: "Cal" },
    ],
    shares: [
      { id: "1", property_id: "mitchell", owner_id: "ann", share_pct: 50 },
      { id: "2", property_id: "mitchell", owner_id: "dee", share_pct: 50 },
      { id: "3", property_id: "rock", owner_id: "ann", share_pct: 33.3 },
      { id: "4", property_id: "rock", owner_id: "dee", share_pct: 33.3 },
      { id: "5", property_id: "rock", owner_id: "cal", share_pct: 33 },
      { id: "6", property_id: "redd", owner_id: "ann", share_pct: 100 },
    ],
    properties: [
      { id: "mitchell", name: "Mitchell Place" },
      { id: "rock", name: "Rockhouse" },
      { id: "redd", name: "Redd Farm" },
      { id: "home", name: "Homeplace" },
    ],
    parcels: [
      { id: "m1", property_id: "mitchell" },
      { id: "m2", property_id: "mitchell" },
      { id: "k1", property_id: "rock" },
      { id: "d1", property_id: "redd" },
      { id: "h1", property_id: "home" },
    ],
    statements: [
      { id: "s1", tax_year: 2026, county: "Lawrence", account_number: "8060", account_kind: "account_number", amount_due: 1000, line_total: 1000 },
      { id: "s2", tax_year: 2026, county: "Morgan", account_number: "678", account_kind: "key_number", amount_due: 300, line_total: 300 },
      { id: "s3", tax_year: 2025, county: "Lawrence", account_number: "8060", account_kind: "account_number", amount_due: 900, line_total: 900 },
    ],
    lines: [
      { id: "a", tax_statement_id: "s1", line_type: "real_property", parcel_id: "m1", tax_due: 400 },
      { id: "b", tax_statement_id: "s1", line_type: "real_property", parcel_id: "m2", tax_due: 200 },
      { id: "c", tax_statement_id: "s1", line_type: "real_property", parcel_id: "d1", tax_due: 400 },
      { id: "d", tax_statement_id: "s2", line_type: "real_property", parcel_id: "k1", tax_due: 300 },
      { id: "e", tax_statement_id: "s3", line_type: "real_property", parcel_id: "m1", tax_due: 900 },
    ],
    payments: [],
    reimbursements: [],
  };
}

describe("shares", () => {
  it("adds a property's shares and says when they are not 100", () => {
    const inp = base();
    expect(shareTotal(inp.shares, "mitchell")).toBe(100);
    expect(shareTotal(inp.shares, "rock")).toBe(99.6);
    expect(sharesComplete(100)).toBe(true);
    expect(sharesComplete(99.6)).toBe(false);
    expect(shareTotal(inp.shares, "home")).toBe(0);
  });

  it("names a bill by county and number", () => {
    expect(billName(base().statements[0])).toBe("Lawrence · Account 8060");
    expect(billName({ id: "x", tax_year: 2026, county: null, account_number: null, taxpayer_name_printed: "MARTIN ANN", amount_due: 1 })).toBe("MARTIN ANN");
  });
});

describe("splitPayment", () => {
  it("spreads a payment over the bill's properties and splits each by its owners", () => {
    const inp = base();
    const parts = splitPayment(inp, { id: "p1", tax_statement_id: "s1", paid_date: "2026-12-01", amount: 1000, method: null, paid_by_owner_id: "ann" });
    expect(parts.map((p) => [p.propertyName, p.amount])).toEqual([
      ["Mitchell Place", 600],
      ["Redd Farm", 400],
    ]);
    expect(parts[0].shares).toEqual([
      { ownerId: "ann", pct: 50, amount: 300 },
      { ownerId: "dee", pct: 50, amount: 300 },
    ]);
    expect(parts[1].shares).toEqual([{ ownerId: "ann", pct: 100, amount: 400 }]);
  });

  it("splits a part payment in the same proportions", () => {
    const parts = splitPayment(base(), { id: "p1", tax_statement_id: "s1", paid_date: "2026-12-01", amount: 500, method: null });
    expect(parts.map((p) => p.amount)).toEqual([300, 200]);
    expect(parts[0].shares.map((s) => s.amount)).toEqual([150, 150]);
  });

  it("does not split personal property, an unmatched line, or a property with no owners", () => {
    const inp = base();
    inp.statements.push({ id: "s9", tax_year: 2026, county: "Lawrence", account_number: "77", amount_due: 300, line_total: 300 });
    inp.lines.push(
      { id: "x", tax_statement_id: "s9", line_type: "personal_property", parcel_id: null, tax_due: 100 },
      { id: "y", tax_statement_id: "s9", line_type: "real_property", parcel_id: null, tax_due: 100 },
      { id: "z", tax_statement_id: "s9", line_type: "real_property", parcel_id: "h1", tax_due: 100 }
    );
    const parts = splitPayment(inp, { id: "p", tax_statement_id: "s9", paid_date: "2026-12-01", amount: 300, method: null });
    expect(parts.map((p) => [p.kind, p.propertyName, p.amount, p.shares.length])).toEqual([
      ["property", "Homeplace", 100, 0],
      ["personal", "Personal property", 100, 0],
      ["unmatched", "Not tied to a parcel", 100, 0],
    ]);
  });
});

describe("reimbursementReport", () => {
  it("lists what each co-owner owes the one who paid, and nothing for land the payer owns alone", () => {
    const inp = base();
    inp.payments = [{ id: "p1", tax_statement_id: "s1", paid_date: "2026-12-01", amount: 1000, method: "check 501", paid_by_owner_id: "ann" }];
    const r = reimbursementReport(inp);
    expect(r.groups).toHaveLength(1);
    const g = r.groups[0];
    expect(g).toMatchObject({ payerId: "ann", owerId: "dee", owed: 300, reimbursed: 0, balance: 300 });
    expect(g.lines).toEqual([
      expect.objectContaining({ propertyName: "Mitchell Place", propertyTax: 600, pct: 50, owed: 300, bill: "Lawrence · Account 8060", method: "check 501" }),
    ]);
    expect(r.notes).toEqual([]);
    expect(r.taxYears).toEqual([2026]);
  });

  it("ignores payments the entity made", () => {
    const inp = base();
    inp.payments = [{ id: "p1", tax_statement_id: "s1", paid_date: "2026-12-01", amount: 1000, method: null, paid_by_owner_id: null }];
    expect(reimbursementReport(inp).groups).toEqual([]);
  });

  it("takes recorded reimbursements off the balance, payment by payment", () => {
    const inp = base();
    inp.payments = [
      { id: "p1", tax_statement_id: "s1", paid_date: "2026-12-01", amount: 1000, method: null, paid_by_owner_id: "ann" },
      { id: "p3", tax_statement_id: "s3", paid_date: "2025-12-15", amount: 900, method: null, paid_by_owner_id: "ann" },
    ];
    inp.reimbursements = [{ id: "r1", tax_payment_id: "p1", owner_id: "dee", amount: 300, paid_date: "2026-12-20", method: "check 88", memo: null }];
    const g = reimbursementReport(inp).groups[0];
    expect(g).toMatchObject({ owed: 750, reimbursed: 300, balance: 450 });
    expect(g.byPayment).toEqual([
      { paymentId: "p3", owed: 450, reimbursed: 0, balance: 450 },
      { paymentId: "p1", owed: 300, reimbursed: 300, balance: 0 },
    ]);
    // One tax year only.
    const y = reimbursementReport(inp, 2025);
    expect(y.groups[0]).toMatchObject({ owed: 450, balance: 450 });
    expect(y.taxYears).toEqual([2026, 2025]);
  });

  it("splits three ways and says when the shares do not add to 100", () => {
    const inp = base();
    inp.payments = [{ id: "p2", tax_statement_id: "s2", paid_date: "2026-11-10", amount: 300, method: null, paid_by_owner_id: "cal" }];
    const r = reimbursementReport(inp);
    expect(r.groups.map((g) => [g.owerId, g.payerId, g.owed])).toEqual([
      ["ann", "cal", 99.9],
      ["dee", "cal", 99.9],
    ]);
    expect(r.notes).toEqual(["The shares on Rockhouse add to 99.6%, not 100%, so 0.4% of its tax is not assigned to anyone."]);
  });

  it("owes the whole share when the one who paid is not an owner of the tract", () => {
    const inp = base();
    // Cal pays the Mitchell Place bill; Cal owns none of it.
    inp.payments = [{ id: "p3", tax_statement_id: "s3", paid_date: "2025-12-15", amount: 900, method: null, paid_by_owner_id: "cal" }];
    const r = reimbursementReport(inp);
    expect(r.groups.map((g) => [g.owerId, g.owed])).toEqual([
      ["ann", 450],
      ["dee", 450],
    ]);
  });

  it("notes a property with no owners instead of splitting it", () => {
    const inp = base();
    inp.statements.push({ id: "s9", tax_year: 2026, county: "Lawrence", account_number: "77", amount_due: 100, line_total: 100 });
    inp.lines.push({ id: "z", tax_statement_id: "s9", line_type: "real_property", parcel_id: "h1", tax_due: 100 });
    inp.payments = [{ id: "p9", tax_statement_id: "s9", paid_date: "2026-12-01", amount: 100, method: null, paid_by_owner_id: "ann" }];
    const r = reimbursementReport(inp);
    expect(r.groups).toEqual([]);
    expect(r.notes).toEqual(["Homeplace has no owners listed, so what Ann paid on it is not split."]);
  });
});

describe("accountantReport", () => {
  it("shows the payer what they paid, the co-owners' part, and what came back", () => {
    const inp = base();
    inp.payments = [
      { id: "p1", tax_statement_id: "s1", paid_date: "2026-12-01", amount: 1000, method: "check 501", paid_by_owner_id: "ann", receipt_document_id: "doc1" },
      { id: "p0", tax_statement_id: "s3", paid_date: "2025-12-15", amount: 900, method: null, paid_by_owner_id: "ann" },
    ];
    inp.reimbursements = [{ id: "r1", tax_payment_id: "p1", owner_id: "dee", amount: 300, paid_date: "2027-01-05", method: null, memo: null }];
    const r = accountantReport(inp, 2026);
    expect(r.years).toEqual([2026, 2025]);
    const ann = r.owners.find((o) => o.ownerId === "ann")!;
    expect(ann.paid).toHaveLength(1);
    expect(ann.paid[0]).toMatchObject({ amount: 1000, ownAmount: 700, othersAmount: 300, receivedBack: 300, receiptDocumentId: "doc1" });
    expect(ann.paid[0].parts).toEqual([
      { propertyName: "Mitchell Place", amount: 600, ownPct: 50, ownAmount: 300, othersAmount: 300 },
      { propertyName: "Redd Farm", amount: 400, ownPct: 100, ownAmount: 400, othersAmount: 0 },
    ]);
    expect(ann.totals).toEqual({ paidToCounty: 1000, coOwnersShare: 300, receivedBack: 300, shareOfOthers: 0, paidBack: 0, borne: 700 });
    expect(ann.receiptIds).toEqual(["doc1"]);
    expect(ann.missingReceipts).toBe(0);
    // The co-owner's side of the same payment.
    const dee = r.owners.find((o) => o.ownerId === "dee")!;
    expect(dee.paid).toEqual([]);
    expect(dee.shares).toEqual([
      expect.objectContaining({ payerId: "ann", propertyName: "Mitchell Place", pct: 50, amount: 300, paidBack: 300, paidBackDates: ["2027-01-05"], receiptDocumentId: "doc1" }),
    ]);
    expect(dee.totals).toMatchObject({ paidToCounty: 0, shareOfOthers: 300, paidBack: 300, borne: 300 });
    // The two owners' tax adds back to what went to the county.
    expect(r.owners.reduce((s, o) => s + o.totals.borne, 0)).toBe(1000);
  });

  it("uses the calendar year the county was paid and can narrow to one owner", () => {
    const inp = base();
    inp.payments = [
      { id: "p1", tax_statement_id: "s1", paid_date: "2027-01-02", amount: 1000, method: null, paid_by_owner_id: "ann" },
      { id: "p2", tax_statement_id: "s2", paid_date: "2026-11-10", amount: 300, method: null, paid_by_owner_id: "cal" },
    ];
    const r = accountantReport(inp, 2026, "cal");
    expect(r.owners.map((o) => o.ownerId)).toEqual(["cal"]);
    const cal = r.owners[0];
    // 33% is Cal's; 0.4% is assigned to no one and stays with the payer.
    expect(cal.paid[0]).toMatchObject({ amount: 300, othersAmount: 199.8, ownAmount: 100.2 });
    expect(cal.missingReceipts).toBe(1);
    expect(r.notes).toHaveLength(1);
    expect(accountantReport(inp, 2027).owners.map((o) => o.ownerId)).toEqual(["ann", "dee"]);
  });

  it("counts a bill with nothing to split in full to the one who paid", () => {
    const inp = base();
    inp.statements.push({ id: "s9", tax_year: 2026, county: "Lawrence", account_number: "77", amount_due: 100, line_total: 100, label: "Shop contents" });
    inp.lines.push({ id: "x", tax_statement_id: "s9", line_type: "personal_property", parcel_id: null, tax_due: 100 });
    inp.payments = [{ id: "p9", tax_statement_id: "s9", paid_date: "2026-12-01", amount: 100, method: null, paid_by_owner_id: "dee" }];
    const dee = accountantReport(inp, 2026).owners[0];
    expect(dee.paid[0]).toMatchObject({ amount: 100, ownAmount: 100, othersAmount: 0, covers: "Shop contents" });
    expect(dee.paid[0].parts[0]).toMatchObject({ propertyName: "Personal property", ownPct: null });
    expect(dee.totals.borne).toBe(100);
  });
});
