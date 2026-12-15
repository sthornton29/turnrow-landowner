import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrg } from "@/lib/auth";
import { formatAcres, formatNumber, plural } from "@/lib/format";
import {
  ASSET_TYPES,
  ROAD_TYPE_LABELS,
  STAND_TYPE_LABELS,
} from "@/lib/assetTypes";
import { easementTypeLabel } from "@/lib/easements";
import { formatDollars } from "@/lib/format";
import { allocateToProperties, loadIncomeInputs } from "@/lib/income";
import type { AssetType } from "@/types/db";
import RowEditor from "@/components/lists/RowEditor";
import FsaNumbersCard from "@/components/properties/FsaNumbersCard";
import PropertyAliases from "@/components/properties/PropertyAliases";
import { MapThumb } from "@/components/summary/Summary";
import EntityPicker from "@/components/entities/EntityPicker";
import MoveChildren from "@/components/properties/MoveChildren";
import { propertyWithOwner } from "@/lib/moveParcels";
import DeletePropertyButton from "@/components/properties/DeletePropertyButton";
import GovPaymentsCard from "@/components/gov/GovPaymentsCard";

export const metadata = { title: "Property" };

export default async function PropertyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, profile, isAdmin } = await requireOrg();

  const { data: property } = await supabase
    .from("properties_geo")
    .select(
      "id, name, county, state, notes, acres, entity_id, fsa_numbers, boundary_geojson"
    )
    .eq("id", id)
    .single();
  if (!property) notFound();
  const aliasRows = await supabase
    .from("property_aliases")
    .select("id, alias")
    .eq("property_id", id)
    .order("alias");

  const [
    { data: parcels },
    { data: fields },
    { data: pastures },
    { data: wetlandRows },
    { data: habitatRows },
    { data: stands },
    { data: roads },
    { data: assets },
    { data: cemeteries },
    { data: easementRows },
  ] = await Promise.all([
    supabase
      .from("parcels")
      .select("id, parcel_number, county, notes, acres, deeded_acres, source, name")
      .eq("property_id", id)
      .order("parcel_number"),
    supabase
      .from("fields")
      .select("id, name, notes, acres, irrigated_acres")
      .eq("property_id", id)
      .order("name"),
    supabase
      .from("pastures")
      .select("id, name, notes, acres")
      .eq("property_id", id)
      .order("name"),
    supabase
      .from("wetlands")
      .select("id, name, notes, acres")
      .eq("property_id", id)
      .order("name"),
    supabase
      .from("pollinator_habitats")
      .select("id, name, notes, program, year_established, seed_mix, acres")
      .eq("property_id", id)
      .order("name"),
    supabase
      .from("timber_stands")
      // Every column the inline Edit form shows (EDIT_FIELDS in
      // components/map/FeaturePanel.tsx), so saving it changes only
      // what was typed.
      .select("id, name, stand_type, species, year_established, tpa_planted, site_index, site_index_base_age, management_goal, last_thinning_year, last_burn_year, notes, acres")
      .eq("property_id", id)
      .order("name"),
    supabase
      .from("roads")
      .select("id, name, road_type, notes, miles")
      .eq("property_id", id)
      .order("name"),
    supabase
      .from("assets")
      .select("id, name, asset_type, condition, is_active")
      .eq("property_id", id)
      .order("name"),
    supabase
      .from("cemeteries")
      .select("id, name, notes, acres")
      .eq("property_id", id)
      .order("name"),
    // The view carries both geometries' measures: miles for line
    // easements, acres for area easements (the other is null).
    supabase
      .from("easements_geo")
      .select(
        "id, name, easement_type, relationship, holder, recorded_ref, expiration_date, width_ft, elevation_ft, program, restrictions, emergency_phone, notes, acres, miles"
      )
      .eq("property_id", id)
      .order("name"),
  ]);

  const [{ data: entities }, { data: allProperties }, { count: leaseLinkCount }] =
    await Promise.all([
      supabase.from("entities").select("id, name").order("name"),
      supabase.from("properties").select("id, name, entity_id").order("name"),
      supabase
        .from("lease_lands")
        .select("id", { count: "exact", head: true })
        .eq("property_id", id),
    ]);
  // Each property named with whose it is ("Mitchell · VLM/DMC"), so a
  // move shows whose land things are becoming.
  const moveTargets = (allProperties ?? []).map((p) => ({ id: p.id, name: propertyWithOwner(p, entities ?? []) }));

  // Annual income allocated to this property from all leases and timber sales
  const incomeInputs = await loadIncomeInputs(supabase);
  const currentYear = new Date().getFullYear();
  // Recent years up front; earlier years with any income (history from
  // income records, migration 0051) behind "Earlier years".
  const zero = { expected: 0, received: 0, taxesDue: 0, taxesPaid: 0 };
  const activeYear = (r: { totals: typeof zero }) =>
    r.totals.expected > 0 || r.totals.received > 0 || r.totals.taxesDue > 0 || r.totals.taxesPaid > 0;
  const historyStart = Math.min(
    currentYear - 1,
    ...(incomeInputs.records ?? []).map((r) => r.year),
    ...incomeInputs.settlements.map((s) => Number(s.settlement_date.slice(0, 4))),
    ...incomeInputs.taxPayments.map((p) => Number(p.paid_date.slice(0, 4)))
  );
  const yearRow = (year: number) => ({ year, totals: allocateToProperties(incomeInputs, year).get(id) ?? zero });
  const incomeYears = [currentYear - 1, currentYear, currentYear + 1].map(yearRow).filter(activeYear);
  const earlierYears: Array<ReturnType<typeof yearRow>> = [];
  for (let y = currentYear - 2; y >= historyStart; y--) {
    const r = yearRow(y);
    if (activeYear(r)) earlierYears.push(r);
  }
  // Ten full years before this one: the average a year this land brought in.
  const tenYear = [...incomeYears, ...earlierYears].filter((r) => r.year < currentYear && r.year >= currentYear - 10);
  const tenYearAvg = tenYear.length ? tenYear.reduce((s, r) => s + r.totals.received, 0) / tenYear.length : null;

  const parcelAcres = (parcels ?? []).reduce((s, p) => s + (p.acres ?? 0), 0);
  const fieldAcres = (fields ?? []).reduce((s, f) => s + (f.acres ?? 0), 0);
  const irrigatedAcres = (fields ?? []).reduce(
    (s, f) => s + (f.irrigated_acres ?? 0),
    0
  );
  const pastureAcres = (pastures ?? []).reduce((s, p) => s + (p.acres ?? 0), 0);
  const wetlandAcres = (wetlandRows ?? []).reduce((s, w) => s + (w.acres ?? 0), 0);
  const habitatAcres = (habitatRows ?? []).reduce((s, h) => s + (h.acres ?? 0), 0);
  const timberAcres = (stands ?? []).reduce((s, t) => s + (t.acres ?? 0), 0);
  const roadMiles = (roads ?? []).reduce((s, r) => s + (r.miles ?? 0), 0);

  // A property with parcels but no drawn outline has no acres of its
  // own yet ("0.0 acres" would read as a measurement). And when the
  // outline and the parcels disagree by more than 5 percent, say so:
  // one of them is usually out of date.
  const hasBoundary = property.boundary_geojson !== null;
  const boundaryAcres = property.acres ?? 0;
  const acresGapPct =
    hasBoundary && parcelAcres > 0 && boundaryAcres > 0
      ? (Math.abs(boundaryAcres - parcelAcres) / parcelAcres) * 100
      : 0;

  // What deleting this property takes with it, for the admin-only delete
  // control at the foot of the page. Every line is a foreign key in
  // supabase/migrations that cascades from the property (or from a
  // parcel, ag field, or timber stand on it); the "unlinked" ones are
  // the keys that set the property to null instead. Keep this in step
  // with the migrations when a table gains a property_id.
  const deleteLists = isAdmin ? await (async () => {
    const countOf = async (table: string) =>
      (
        await supabase
          .from(table)
          .select("id", { count: "exact", head: true })
          .eq("property_id", id)
      ).count ?? 0;
    const [
      activityCount,
      costCount,
      basisCount,
      awardCount,
      scanCount,
      fsaLinkCount,
      docLinkCount,
      issueCount,
      incomeRecordCount,
    ] = await Promise.all([
      countOf("stand_activities"),
      countOf("timber_costs"),
      countOf("timber_accounts"),
      countOf("cost_share_awards"),
      countOf("timber_scans"),
      countOf("fsa_farm_properties"),
      countOf("document_properties"),
      countOf("maintenance_issues"),
      countOf("income_records"),
    ]);
    const inactiveAssets = (assets ?? []).filter((a) => !a.is_active).length;
    const aliasCount = (aliasRows.data ?? []).length;
    const line = (n: number, text: string) => (n > 0 ? [text] : []);
    const deleted = [
      ...line(
        (parcels ?? []).length,
        `${plural((parcels ?? []).length, "parcel")}, with the tax identifiers, valuation history, and valuation notices kept for ${(parcels ?? []).length === 1 ? "it" : "them"}`
      ),
      ...line((fields ?? []).length, plural((fields ?? []).length, "ag field")),
      ...line(
        (pastures ?? []).length,
        plural((pastures ?? []).length, "pasture/grassland", "pastures/grassland")
      ),
      ...line((wetlandRows ?? []).length, plural((wetlandRows ?? []).length, "wetland")),
      ...line(
        (habitatRows ?? []).length,
        plural((habitatRows ?? []).length, "pollinator habitat")
      ),
      ...line(
        (stands ?? []).length,
        `${plural((stands ?? []).length, "timber stand")}, with ${(stands ?? []).length === 1 ? "its" : "their"} links to timber sales`
      ),
      ...line((roads ?? []).length, plural((roads ?? []).length, "road")),
      ...line(
        (assets ?? []).length,
        plural((assets ?? []).length, "asset") +
          (inactiveAssets > 0 ? ` (${formatNumber(inactiveAssets)} inactive)` : "")
      ),
      ...line(
        (cemeteries ?? []).length,
        plural((cemeteries ?? []).length, "cemetery", "cemeteries")
      ),
      ...line(
        activityCount,
        plural(activityCount, "timber activity record")
      ),
      ...line(costCount, plural(costCount, "timber cost")),
      ...line(
        basisCount,
        `${plural(basisCount, "timber basis account")}, with ${basisCount === 1 ? "its" : "their"} entries`
      ),
      ...line(
        awardCount,
        `${plural(awardCount, "cost-share award")}, with ${awardCount === 1 ? "its" : "their"} payments`
      ),
      ...line(scanCount, plural(scanCount, "Timber Scan result")),
      ...line(
        leaseLinkCount ?? 0,
        `${plural(leaseLinkCount ?? 0, "lease land link")} (the leases themselves are kept)`
      ),
      ...line(
        fsaLinkCount,
        `${plural(fsaLinkCount, "FSA farm link")} (the FSA farms themselves are kept)`
      ),
      ...line(
        docLinkCount,
        `${plural(docLinkCount, "document link")} (the documents themselves are kept)`
      ),
      ...line(aliasCount, `${plural(aliasCount, "other name")} this property is also called`),
    ];
    const unlinked = [
      ...line((easementRows ?? []).length, plural((easementRows ?? []).length, "easement")),
      ...line(issueCount, plural(issueCount, "maintenance issue")),
      ...line(incomeRecordCount, plural(incomeRecordCount, "income record")),
    ];
    return { deleted, unlinked };
  })() : null;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
      <div>
        <Link href="/properties" className="text-sm text-gray-500 hover:underline">
          &larr; Properties
        </Link>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">{property.name}</h1>
            <p className="mt-0.5 text-sm text-gray-600">
              {[property.county, property.state].filter(Boolean).join(", ") ||
                "No county set"}
              {" · "}
              {hasBoundary ? `${formatAcres(property.acres)} acres` : "No boundary yet"}
            </p>
            {acresGapPct > 5 ? (
              <p className="mt-0.5 text-xs text-amber-700">
                The drawn boundary is {formatAcres(boundaryAcres)} acres, but
                the parcels add up to {formatAcres(parcelAcres)} acres. One
                of the two may be out of date.
              </p>
            ) : null}
            {(property.fsa_numbers ?? []).length > 0 ? (
              <p className="mt-1.5 flex flex-wrap gap-1.5">
                {(property.fsa_numbers as string[]).map((n) => (
                  <span
                    key={n}
                    className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700"
                  >
                    FSA {n}
                  </span>
                ))}
              </p>
            ) : null}
            {property.notes ? (
              <p className="mt-2 max-w-prose whitespace-pre-wrap text-sm text-gray-700">
                {property.notes}
              </p>
            ) : null}
            <div className="mt-2 flex items-center gap-2 text-sm text-gray-600">
              <span>Held by</span>
              <EntityPicker
                orgId={profile.organization_id!}
                propertyId={property.id}
                entities={entities ?? []}
                value={property.entity_id}
                canCreate={isAdmin}
              />
            </div>
          </div>
          <span className="flex gap-2">
            <Link
              href={`/timber-scan/${property.id}`}
              className="rounded-lg border border-pine-800 px-4 py-2 text-sm font-semibold text-pine-900 hover:bg-kelly-50"
            >
              Timber Scan
            </Link>
            <Link
              href={`/map?focus=property:${property.id}`}
              className="rounded-lg bg-kelly-500 px-4 py-2 text-sm font-semibold text-white hover:bg-kelly-600"
            >
              View on map
            </Link>
          </span>
        </div>
        <div className="mt-2">
          <RowEditor entityType="property" row={property} />
        </div>
        <div className="mt-2">
          <PropertyAliases
            orgId={profile.organization_id!}
            propertyId={property.id}
            aliases={((aliasRows.data ?? []) as Array<{ id: string; alias: string }>)}
          />
        </div>
      </div>

      <FsaNumbersCard
        propertyId={property.id}
        numbers={(property.fsa_numbers as string[] | null) ?? []}
      />
      <MapThumb
        geometry={property.boundary_geojson}
        focus={`property:${property.id}`}
      />

      <GovPaymentsCard supabase={supabase} propertyIds={[property.id]} />

      <section>
        <h2 className="mb-2 text-lg font-semibold text-gray-900">
          Parcels{" "}
          <span className="text-sm font-normal text-gray-500">
            {formatNumber((parcels ?? []).length)} · {formatAcres(parcelAcres)} ac
          </span>
        </h2>
        {(parcels ?? []).length === 0 ? (
          <p className="rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-500">
            No parcels yet. Add them from the map or import page.
          </p>
        ) : (
          <ul className="space-y-2">
            {(parcels ?? []).map((p) => (
              <li key={p.id} className="rounded-lg border border-gray-200 bg-white p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <Link
                    href={`/parcels/${p.id}`}
                    className="font-medium text-gray-900 hover:underline"
                  >
                    {p.name ? (
                      <>
                        {p.name}
                        <span className="ml-1.5 text-sm font-normal text-gray-500">Parcel {p.parcel_number}</span>
                      </>
                    ) : (
                      <>Parcel {p.parcel_number}</>
                    )}
                  </Link>
                  <span className="text-sm text-pine-900">
                    {formatAcres(p.acres)} ac
                    {p.deeded_acres !== null
                      ? ` (deeded ${formatAcres(p.deeded_acres)})`
                      : ""}
                  </span>
                </div>
                {p.county || p.source ? (
                  <p className="text-sm text-gray-500">
                    {[p.county, p.source].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
                {p.notes ? (
                  <p className="mt-1 text-sm text-gray-600">{p.notes}</p>
                ) : null}
                <RowEditor entityType="parcel" row={p} />
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2">
          <MoveChildren
            table="parcels"
            itemLabel="parcel"
            items={(parcels ?? []).map((p) => ({
              id: p.id,
              label: `${p.name ? `${p.name}, ` : ""}Parcel ${p.parcel_number} (${formatAcres(p.acres)} ac)`,
            }))}
            properties={moveTargets}
            currentPropertyId={property.id}
          />
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold text-gray-900">
          Ag fields{" "}
          <span className="text-sm font-normal text-gray-500">
            {formatNumber((fields ?? []).length)} · {formatAcres(fieldAcres)} ac
            {irrigatedAcres > 0.05
              ? ` (${formatAcres(irrigatedAcres)} irrigated / ${formatAcres(Math.max(fieldAcres - irrigatedAcres, 0))} dryland)`
              : ""}
          </span>
        </h2>
        {(fields ?? []).length === 0 ? (
          <p className="rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-500">
            No ag fields yet. Add them from the map or import page.
          </p>
        ) : (
          <ul className="space-y-2">
            {(fields ?? []).map((f) => (
              <li key={f.id} className="rounded-lg border border-gray-200 bg-white p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <Link
                    href={`/fields/${f.id}`}
                    className="font-medium text-gray-900 hover:underline"
                  >
                    {f.name}
                  </Link>
                  <span className="text-sm text-pine-900">
                    {formatAcres(f.acres)} ac
                    {f.irrigated_acres != null && f.irrigated_acres > 0.05
                      ? ` (${formatAcres(f.irrigated_acres)} irr.)`
                      : ""}
                  </span>
                </div>
                {f.notes ? <p className="mt-1 text-sm text-gray-600">{f.notes}</p> : null}
                <RowEditor entityType="field" row={f} />
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2">
          <MoveChildren
            table="fields"
            itemLabel="ag field"
            items={(fields ?? []).map((f) => ({
              id: f.id,
              label: `${f.name} (${formatAcres(f.acres)} ac)`,
            }))}
            properties={moveTargets}
            currentPropertyId={property.id}
          />
        </div>
      </section>

      {(wetlandRows ?? []).length > 0 ? (
        <section>
          <h2 className="mb-2 text-lg font-semibold text-gray-900">
            Wetlands{" "}
            <span className="text-sm font-normal text-gray-500">
              {formatNumber((wetlandRows ?? []).length)} · {formatAcres(wetlandAcres)} ac
            </span>
          </h2>
          <ul className="space-y-2">
            {(wetlandRows ?? []).map((w) => (
              <li key={w.id} className="rounded-lg border border-gray-200 bg-white p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <Link
                    href={`/wetlands/${w.id}`}
                    className="font-medium text-gray-900 hover:underline"
                  >
                    {w.name}
                  </Link>
                  <span className="text-sm text-pine-900">{formatAcres(w.acres)} ac</span>
                </div>
                {w.notes ? <p className="mt-1 text-sm text-gray-600">{w.notes}</p> : null}
                <RowEditor entityType="wetland" row={w} />
              </li>
            ))}
          </ul>
          <div className="mt-2">
            <MoveChildren
              table="wetlands"
              itemLabel="wetland"
              items={(wetlandRows ?? []).map((w) => ({
                id: w.id,
                label: `${w.name} (${formatAcres(w.acres)} ac)`,
              }))}
              properties={moveTargets}
              currentPropertyId={property.id}
            />
          </div>
        </section>
      ) : null}

      {(habitatRows ?? []).length > 0 ? (
        <section>
          <h2 className="mb-2 text-lg font-semibold text-gray-900">
            Pollinator habitats{" "}
            <span className="text-sm font-normal text-gray-500">
              {formatNumber((habitatRows ?? []).length)} · {formatAcres(habitatAcres)} ac
            </span>
          </h2>
          <ul className="space-y-2">
            {(habitatRows ?? []).map((h) => (
              <li key={h.id} className="rounded-lg border border-gray-200 bg-white p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <Link
                    href={`/pollinator-habitats/${h.id}`}
                    className="font-medium text-gray-900 hover:underline"
                  >
                    {h.name}
                  </Link>
                  <span className="text-sm text-pine-900">{formatAcres(h.acres)} ac</span>
                </div>
                {h.program || h.year_established ? (
                  <p className="mt-1 text-sm text-gray-600">
                    {[h.program, h.year_established ? `planted ${h.year_established}` : null]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                ) : null}
                {h.notes ? <p className="mt-1 text-sm text-gray-600">{h.notes}</p> : null}
                <RowEditor entityType="pollinator_habitat" row={h} />
              </li>
            ))}
          </ul>
          <div className="mt-2">
            <MoveChildren
              table="pollinator_habitats"
              itemLabel="pollinator habitat"
              items={(habitatRows ?? []).map((h) => ({
                id: h.id,
                label: `${h.name} (${formatAcres(h.acres)} ac)`,
              }))}
              properties={moveTargets}
              currentPropertyId={property.id}
            />
          </div>
        </section>
      ) : null}

      {(pastures ?? []).length > 0 ? (
        <section>
          <h2 className="mb-2 text-lg font-semibold text-gray-900">
            Pastures/Grassland{" "}
            <span className="text-sm font-normal text-gray-500">
              {formatNumber((pastures ?? []).length)} · {formatAcres(pastureAcres)} ac
            </span>
          </h2>
          <ul className="space-y-2">
            {(pastures ?? []).map((p) => (
              <li key={p.id} className="rounded-lg border border-gray-200 bg-white p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <Link
                    href={`/pastures/${p.id}`}
                    className="font-medium text-gray-900 hover:underline"
                  >
                    {p.name}
                  </Link>
                  <span className="text-sm text-pine-900">{formatAcres(p.acres)} ac</span>
                </div>
                {p.notes ? <p className="mt-1 text-sm text-gray-600">{p.notes}</p> : null}
                <RowEditor entityType="pasture" row={p} />
              </li>
            ))}
          </ul>
          <div className="mt-2">
            <MoveChildren
              table="pastures"
              itemLabel="pasture/grassland"
              itemLabelPlural="pastures/grassland"
              items={(pastures ?? []).map((p) => ({
                id: p.id,
                label: `${p.name} (${formatAcres(p.acres)} ac)`,
              }))}
              properties={moveTargets}
              currentPropertyId={property.id}
            />
          </div>
        </section>
      ) : null}

      {(cemeteries ?? []).length > 0 ? (
        <section>
          <h2 className="mb-2 text-lg font-semibold text-gray-900">
            Cemeteries{" "}
            <span className="text-sm font-normal text-gray-500">
              {formatNumber((cemeteries ?? []).length)}
            </span>
          </h2>
          <ul className="space-y-2">
            {(cemeteries ?? []).map((c) => (
              <li key={c.id} className="rounded-lg border border-gray-200 bg-white p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <Link
                    href={`/cemeteries/${c.id}`}
                    className="font-medium text-gray-900 hover:underline"
                  >
                    {c.name}
                  </Link>
                  <span className="text-sm text-pine-900">
                    {c.acres !== null && c.acres !== undefined ? `${formatAcres(c.acres)} ac` : "Pin"}
                  </span>
                </div>
                {c.notes ? <p className="mt-1 text-sm text-gray-600">{c.notes}</p> : null}
                <RowEditor entityType="cemetery" row={c} />
              </li>
            ))}
          </ul>
          <div className="mt-2">
            <MoveChildren
              table="cemeteries"
              itemLabel="cemetery"
              itemLabelPlural="cemeteries"
              items={(cemeteries ?? []).map((c) => ({ id: c.id, label: c.name }))}
              properties={moveTargets}
              currentPropertyId={property.id}
            />
          </div>
        </section>
      ) : null}

      <section>
        <h2 className="mb-2 text-lg font-semibold text-gray-900">
          Timber stands{" "}
          <span className="text-sm font-normal text-gray-500">
            {formatNumber((stands ?? []).length)} · {formatAcres(timberAcres)} ac
          </span>
        </h2>
        {(stands ?? []).length === 0 ? (
          <p className="rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-500">
            No timber stands yet. Add them from the map or import page.
          </p>
        ) : (
          <ul className="space-y-2">
            {(stands ?? []).map((s) => (
              <li key={s.id} className="rounded-lg border border-gray-200 bg-white p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <Link
                    href={`/timber/${s.id}`}
                    className="font-medium text-gray-900 hover:underline"
                  >
                    {s.name}
                  </Link>
                  <span className="text-sm text-pine-900">{formatAcres(s.acres)} ac</span>
                </div>
                <p className="text-sm text-gray-500">
                  {[
                    s.stand_type ? STAND_TYPE_LABELS[s.stand_type] : null,
                    s.species,
                    s.year_established ? `est. ${s.year_established}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "No stand info yet"}
                </p>
                <RowEditor entityType="timber_stand" row={s} />
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2">
          <MoveChildren
            table="timber_stands"
            itemLabel="timber stand"
            items={(stands ?? []).map((s) => ({
              id: s.id,
              label: `${s.name} (${formatAcres(s.acres)} ac)`,
            }))}
            properties={moveTargets}
            currentPropertyId={property.id}
          />
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold text-gray-900">
          Roads{" "}
          <span className="text-sm font-normal text-gray-500">
            {formatNumber((roads ?? []).length)} · {roadMiles.toFixed(1)} mi
          </span>
        </h2>
        {(roads ?? []).length === 0 ? (
          <p className="rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-500">
            No roads yet. Draw them on the map (Add, then Road).
          </p>
        ) : (
          <ul className="space-y-2">
            {(roads ?? []).map((r) => (
              <li key={r.id} className="rounded-lg border border-gray-200 bg-white p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <Link
                    href={`/roads/${r.id}`}
                    className="font-medium text-gray-900 hover:underline"
                  >
                    {r.name}
                  </Link>
                  <span className="text-sm text-pine-900">
                    {(r.miles ?? 0).toFixed(2)} mi
                  </span>
                </div>
                {r.road_type ? (
                  <p className="text-sm text-gray-500">{ROAD_TYPE_LABELS[r.road_type]}</p>
                ) : null}
                {r.notes ? <p className="mt-1 text-sm text-gray-600">{r.notes}</p> : null}
                <RowEditor entityType="road" row={r} />
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2">
          <MoveChildren
            table="roads"
            itemLabel="road"
            items={(roads ?? []).map((r) => ({
              id: r.id,
              label: `${r.name} (${(r.miles ?? 0).toFixed(2)} mi)`,
            }))}
            properties={moveTargets}
            currentPropertyId={property.id}
          />
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold text-gray-900">
          Easements{" "}
          <span className="text-sm font-normal text-gray-500">
            {formatNumber((easementRows ?? []).length)}
          </span>
        </h2>
        {(easementRows ?? []).length === 0 ? (
          <p className="rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-500">
            No easements recorded on this property yet. Draw one on the map
            (Add, then Easement).
          </p>
        ) : (
          <ul className="space-y-2">
            {(easementRows ?? []).map((e) => (
              <li key={e.id} className="rounded-lg border border-gray-200 bg-white p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <Link
                    href={`/easements/${e.id}`}
                    className="font-medium text-gray-900 hover:underline"
                  >
                    {e.name}
                  </Link>
                  <span className="text-sm text-pine-900">
                    {e.miles != null
                      ? `${e.miles.toFixed(2)} mi`
                      : e.acres != null
                        ? `${formatAcres(e.acres)} ac`
                        : ""}
                  </span>
                </div>
                <p className="text-sm text-gray-500">
                  {[
                    easementTypeLabel(e.easement_type),
                    e.holder,
                    e.relationship === "benefits_this_property"
                      ? "benefits this property"
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {e.notes ? <p className="mt-1 text-sm text-gray-600">{e.notes}</p> : null}
                <RowEditor entityType="easement" row={e} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold text-gray-900">
          Assets{" "}
          <span className="text-sm font-normal text-gray-500">
            {formatNumber((assets ?? []).filter((a) => a.is_active).length)}
          </span>
        </h2>
        {(assets ?? []).length === 0 ? (
          <p className="rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-500">
            No assets yet. Add them from the map (Add, then Asset pin).
          </p>
        ) : (
          <ul className="space-y-2">
            {(assets ?? []).map((a) => (
              <li
                key={a.id}
                className={
                  "rounded-lg border bg-white p-3 " +
                  (a.is_active ? "border-gray-200" : "border-gray-100 opacity-60")
                }
              >
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-pine-900 text-[10px] font-bold text-white">
                    {ASSET_TYPES[a.asset_type as AssetType]?.letter ?? "A"}
                  </span>
                  <Link
                    href={`/assets/${a.id}`}
                    className="font-medium text-gray-900 hover:underline"
                  >
                    {a.name}
                  </Link>
                  <span className="text-sm text-gray-500">
                    {ASSET_TYPES[a.asset_type as AssetType]?.label}
                    {!a.is_active ? " · inactive" : ""}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2">
          <MoveChildren
            table="assets"
            itemLabel="asset"
            items={(assets ?? []).map((a) => ({
              id: a.id,
              label: `${a.name}${a.is_active ? "" : " (inactive)"}`,
            }))}
            properties={moveTargets}
            currentPropertyId={property.id}
          />
        </div>
      </section>

      {incomeYears.length > 0 || earlierYears.length > 0 ? (
        <section>
          <h2 className="mb-2 text-lg font-semibold text-gray-900">
            Income allocated to this property
          </h2>
          {tenYearAvg !== null && tenYear.length >= 3 ? (
            <p className="mb-2 text-sm text-gray-600">
              Received about {formatDollars(tenYearAvg)} a year over {tenYear.length} year{tenYear.length === 1 ? "" : "s"} since{" "}
              {Math.min(...tenYear.map((r) => r.year))}.
            </p>
          ) : null}
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
                  <th className="px-4 py-2">Year</th>
                  <th className="px-4 py-2 text-right">Expected</th>
                  <th className="px-4 py-2 text-right">Received</th>
                  <th className="px-4 py-2 text-right">Taxes paid</th>
                  <th className="px-4 py-2 text-right">Net received</th>
                </tr>
              </thead>
              <tbody>
                {incomeYears.map((r) => (
                  <tr key={r.year} className="border-b border-gray-100 last:border-0">
                    <td className="px-4 py-2">
                      <Link
                        href={`/income?year=${r.year}`}
                        className="font-medium text-kelly-700 hover:underline"
                      >
                        {r.year}
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {formatDollars(r.totals.expected)}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {formatDollars(r.totals.received)}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {r.totals.taxesPaid ? `(${formatDollars(r.totals.taxesPaid)})` : ""}
                    </td>
                    <td className="px-4 py-2 text-right font-medium tabular-nums text-pine-900">
                      {formatDollars(r.totals.received - r.totals.taxesPaid)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {earlierYears.length > 0 ? (
            <details className="mt-2 rounded-xl border border-gray-200 bg-white">
              <summary className="cursor-pointer px-4 py-2 text-sm font-medium text-gray-700">
                Earlier years ({earlierYears.length}, back to {earlierYears[earlierYears.length - 1].year})
              </summary>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <tbody>
                    {earlierYears.map((r) => (
                      <tr key={r.year} className="border-t border-gray-100">
                        <td className="px-4 py-1.5">
                          <Link href={`/income?year=${r.year}`} className="font-medium text-kelly-700 hover:underline">
                            {r.year}
                          </Link>
                        </td>
                        <td className="px-4 py-1.5 text-right tabular-nums">{formatDollars(r.totals.received)}</td>
                        <td className="px-4 py-1.5 text-right tabular-nums">
                          {r.totals.taxesPaid ? `(${formatDollars(r.totals.taxesPaid)})` : ""}
                        </td>
                        <td className="px-4 py-1.5 text-right font-medium tabular-nums text-pine-900">
                          {formatDollars(r.totals.received - r.totals.taxesPaid)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="px-4 pb-2 text-xs text-gray-500">
                Received, taxes paid, and net. Older rent comes from the{" "}
                <Link href="/income/records" className="text-kelly-700 hover:underline">
                  income records
                </Link>
                ; before 2020 the books often recorded one check for several farms, which shows under the entity instead.
              </p>
            </details>
          ) : null}
        </section>
      ) : null}

      {/* Deleting a property is an admin's decision: it takes everything
          on the property with it. The button opens the full list and
          asks for the property's name before anything is removed. */}
      {deleteLists ? (
        <section className="border-t border-gray-200 pt-4">
          <DeletePropertyButton
            propertyId={property.id}
            propertyName={property.name}
            deleted={deleteLists.deleted}
            unlinked={deleteLists.unlinked}
            redirectTo="/properties"
          />
        </section>
      ) : null}
    </div>
  );
}
