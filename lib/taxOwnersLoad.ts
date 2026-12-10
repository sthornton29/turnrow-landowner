// Loads what the owner pages read (Owners and shares, Reimbursements,
// Paid personally): the owners and their shares, every payment with its
// statement and lines, and the reimbursements between owners
// (migration 0057). Server side, under the caller's session.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { OwnerTaxInput } from "@/lib/taxOwners";

export interface OwnerTaxData extends OwnerTaxInput {
  properties: Array<{ id: string; name: string; entity_id: string | null }>;
  entities: Array<{ id: string; name: string }>;
}

export type OwnerTaxLoad = { ok: true; data: OwnerTaxData } | { ok: false; notSetUp: boolean };

// The tables are new: a page opened before the database has them says
// so plainly instead of failing.
function missingTable(error: { code?: string | null; message?: string | null } | null): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message ?? "");
}

export async function loadOwnerTax(supabase: SupabaseClient): Promise<OwnerTaxLoad> {
  const [owners, shares, payments, statements, lines, parcels, properties, reimbursements, entities] = await Promise.all([
    supabase.from("owners").select("id, name, notes").order("name"),
    supabase.from("property_owners").select("id, property_id, owner_id, share_pct"),
    supabase.from("tax_payments").select("id, tax_statement_id, paid_date, amount, method, memo, paid_by_owner_id, receipt_document_id").order("paid_date"),
    supabase.from("tax_statements").select("id, tax_year, county, account_number, account_kind, taxpayer_name_printed, amount_due, line_total, label"),
    supabase.from("tax_statement_lines").select("id, tax_statement_id, line_type, parcel_id, tax_due"),
    supabase.from("parcels").select("id, property_id"),
    supabase.from("properties").select("id, name, entity_id").order("name"),
    supabase.from("tax_reimbursements").select("id, tax_payment_id, owner_id, amount, paid_date, method, memo").order("paid_date"),
    supabase.from("entities").select("id, name").order("name"),
  ]);
  const failed = [owners, shares, payments, statements, lines, parcels, properties, reimbursements].find((r) => r.error);
  if (failed?.error) {
    const notSetUp = [owners, shares, payments, reimbursements].some((r) => missingTable(r.error) || /paid_by_owner_id|receipt_document_id/.test(r.error?.message ?? ""));
    if (!notSetUp) console.error("owner tax load failed:", failed.error.message);
    return { ok: false, notSetUp };
  }
  return {
    ok: true,
    data: {
      owners: owners.data ?? [],
      shares: (shares.data ?? []).map((s) => ({ ...s, share_pct: Number(s.share_pct) })),
      payments: (payments.data ?? []).map((p) => ({ ...p, amount: Number(p.amount) })),
      statements: (statements.data ?? []).map((s) => ({ ...s, amount_due: Number(s.amount_due) })),
      lines: (lines.data ?? []).map((l) => ({ ...l, tax_due: Number(l.tax_due) })),
      parcels: parcels.data ?? [],
      properties: properties.data ?? [],
      reimbursements: (reimbursements.data ?? []).map((r) => ({ ...r, amount: Number(r.amount) })),
      entities: entities.data ?? [],
    },
  };
}

// What a page shows when the load failed.
export function ownerTaxLoadMessage(notSetUp: boolean): string {
  return notSetUp
    ? "This page needs a database update that has not been applied to this account yet. Use Contact support under the ? button."
    : "Could not load the tax records, so nothing is shown. Reload the page to try again. Nothing was changed.";
}
