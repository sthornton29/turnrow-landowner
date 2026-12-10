import { requireAdmin } from "@/lib/auth";
import { loadOwnerTax, ownerTaxLoadMessage } from "@/lib/taxOwnersLoad";
import AccountantClient from "./AccountantClient";

export const metadata = { title: "Property tax paid personally" };

// PAID PERSONALLY, FOR THE ACCOUNTANT: for each owner and calendar year,
// the property tax they paid the county out of their own pocket, the
// co-owners' part of it, their own share of tax a co-owner paid, and the
// receipts (lib/taxOwners.ts accountantReport). Admins only.
export default async function AccountantPage({ searchParams }: { searchParams: Promise<{ year?: string; owner?: string }> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin("/taxes");
  const load = await loadOwnerTax(supabase);
  if (!load.ok) {
    return (
      <div className="mx-auto max-w-5xl space-y-3 p-4 md:p-6">
        <h1 className="text-xl font-semibold text-gray-900">Property tax paid personally</h1>
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{ownerTaxLoadMessage(load.notSetUp)}</p>
      </div>
    );
  }
  // The receipt files the payments point at.
  const receiptIds = [...new Set(load.data.payments.map((p) => p.receipt_document_id).filter((x): x is string => !!x))];
  const { data: receipts } = receiptIds.length
    ? await supabase.from("documents").select("id, title, file_name, content_type, storage_path").in("id", receiptIds)
    : { data: [] };
  const asked = Number(sp.year);
  return (
    <AccountantClient
      data={load.data}
      receipts={(receipts ?? []).map((r) => ({ ...r, title: (r.title as string | null) ?? (r.file_name as string) }))}
      initialYear={asked > 1900 ? asked : null}
      initialOwner={sp.owner ?? ""}
    />
  );
}
