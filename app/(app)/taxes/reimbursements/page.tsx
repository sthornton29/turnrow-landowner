import { requireAdmin } from "@/lib/auth";
import { loadOwnerTax, ownerTaxLoadMessage } from "@/lib/taxOwnersLoad";
import ReimbursementsClient from "./ReimbursementsClient";

export const metadata = { title: "Tax reimbursements" };

// REIMBURSEMENTS: when one owner pays the county for a tract several
// people own, what each of the others owes them (lib/taxOwners.ts).
// Admins only: it is money between family members.
export default async function ReimbursementsPage() {
  const { supabase, profile } = await requireAdmin("/taxes");
  const load = await loadOwnerTax(supabase);
  if (!load.ok) {
    return (
      <div className="mx-auto max-w-5xl space-y-3 p-4 md:p-6">
        <h1 className="text-xl font-semibold text-gray-900">Reimbursements</h1>
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{ownerTaxLoadMessage(load.notSetUp)}</p>
      </div>
    );
  }
  return <ReimbursementsClient orgId={profile.organization_id!} data={load.data} />;
}
