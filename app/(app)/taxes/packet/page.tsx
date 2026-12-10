import { requireOrg } from "@/lib/auth";
import PacketClient from "./PacketClient";

export const metadata = { title: "Courthouse packet" };

// THE COURTHOUSE PACKET: for one entity, county and tax year, a summary
// of every parcel on the bills and the scanned statements with the
// owner's parcel names written on them (lib/taxPacket.ts). The page
// loads the tax records; the PDF is put together in the browser.
export default async function PacketPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; entity?: string; county?: string }>;
}) {
  const sp = await searchParams;
  const { supabase, isAdmin } = await requireOrg();
  const [
    { data: statements, error: statementsErr },
    { data: lines, error: linesErr },
    { data: parcels, error: parcelsErr },
    { data: properties, error: propertiesErr },
    { data: entities },
    { data: payments, error: paymentsErr },
    { data: docs, error: docsErr },
  ] = await Promise.all([
    supabase.from("tax_statements").select("*").order("tax_year", { ascending: false }),
    supabase.from("tax_statement_lines").select("*").order("line_no"),
    supabase.from("parcels").select("id, parcel_number, county, property_id, acres, name").order("parcel_number"),
    supabase.from("properties").select("id, name, entity_id").order("name"),
    supabase.from("entities").select("id, name").order("name"),
    supabase.from("tax_payments").select("tax_statement_id, amount"),
    supabase.from("documents").select("id, entity_id, storage_path, file_name, content_type").eq("entity_type", "tax_statement"),
  ]);

  // A failed read must not look like "nothing to turn in".
  if (statementsErr || linesErr || parcelsErr || propertiesErr || paymentsErr || docsErr) {
    return (
      <div className="mx-auto max-w-5xl space-y-3 p-4 md:p-6">
        <h1 className="text-xl font-semibold text-gray-900">Courthouse packet</h1>
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load the tax records, so nothing is shown. Reload the page to try again. Nothing was changed.
        </p>
      </div>
    );
  }

  const years = [...new Set((statements ?? []).map((s) => s.tax_year as number))].sort((a, b) => b - a);
  const asked = Number(sp.year);
  return (
    <PacketClient
      isAdmin={isAdmin}
      year={asked > 1900 ? asked : (years[0] ?? new Date().getFullYear())}
      years={years}
      entity={sp.entity ?? ""}
      county={sp.county ?? ""}
      statements={statements ?? []}
      lines={lines ?? []}
      parcels={parcels ?? []}
      properties={properties ?? []}
      entities={entities ?? []}
      payments={payments ?? []}
      docs={docs ?? []}
    />
  );
}
