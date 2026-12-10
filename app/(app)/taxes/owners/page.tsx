import { requireAdmin } from "@/lib/auth";
import { loadOwnerTax, ownerTaxLoadMessage } from "@/lib/taxOwnersLoad";
import OwnersClient from "./OwnersClient";

export const metadata = { title: "Owners and shares" };

// OWNERS AND SHARES: the people who own a share of a tract and may pay
// its tax themselves (migration 0057). Admins only: it decides how money
// between family members is split.
export default async function OwnersPage() {
  const { supabase, profile } = await requireAdmin("/taxes");
  const load = await loadOwnerTax(supabase);
  if (!load.ok) {
    return (
      <div className="mx-auto max-w-4xl space-y-3 p-4 md:p-6">
        <h1 className="text-xl font-semibold text-gray-900">Owners and shares</h1>
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{ownerTaxLoadMessage(load.notSetUp)}</p>
      </div>
    );
  }
  const { owners, shares, properties, entities, payments } = load.data;
  return (
    <OwnersClient
      orgId={profile.organization_id!}
      initialOwners={owners}
      initialShares={shares}
      properties={properties}
      entities={entities}
      paidCounts={Object.fromEntries(owners.map((o) => [o.id, payments.filter((p) => p.paid_by_owner_id === o.id).length]))}
    />
  );
}
