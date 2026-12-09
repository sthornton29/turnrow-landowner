"use client";

// The self-learning writes behind every confirmation, shared by the
// upload review and the Property Taxes page's line-level resolve:
//   confirmLineParcel   link a line to a parcel and remember every
//                       identifier printed on that line on the parcel
//                       (and, when the county's GIS resolved the line,
//                       the identifiers and attributes the county
//                       returned, as county records)
//   confirmStatementEntity  link a statement to an entity, register the
//                       county + account to it, and save the printed
//                       taxpayer spelling as an alias when new
// Nothing here runs without a user confirmation upstream.

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeOwnerName } from "@/lib/ownerNames";
import { normalizeIdentifier, type PrintedIdentifier, type StoredIdentifier } from "@/lib/taxIdentifiers";
import { aliasToLearn, identifiersToLearn, type CountyLookupHit, type MatchableEntityRef } from "@/lib/taxMatch";

export async function loadStoredIdentifiers(supabase: SupabaseClient): Promise<StoredIdentifier[]> {
  const { data } = await supabase.from("parcel_identifiers").select("parcel_id, kind, value, normalized");
  return ((data ?? []) as StoredIdentifier[]).map((r) => ({ ...r }));
}

// What the county's GIS service returned for the line (the live lookup
// tier, migration 0042): stored on the parcel as county records so the
// next statement matches locally without asking the county again.
export interface CountyLearn {
  serviceId: string;
  serviceLabel: string;
  identifiers: PrintedIdentifier[];
  attributes: Record<string, unknown> | null;
}

export async function confirmLineParcel(
  supabase: SupabaseClient,
  args: {
    orgId: string;
    lineId: string;
    parcelId: string | null; // null = explicitly unmatched (resolve later)
    identifiers: PrintedIdentifier[];
    source: "identifier" | "manual" | "name" | "spatial";
    evidence: string | null;
    stored?: StoredIdentifier[];
    // Save the printed identifiers to the parcel (default on; the manual
    // match controls let the user decline).
    learn?: boolean;
    county?: CountyLearn | null;
  }
): Promise<string | null> {
  const { error } = await supabase
    .from("tax_statement_lines")
    .update({
      parcel_id: args.parcelId,
      match_source: args.parcelId ? args.source : null,
      match_evidence: args.parcelId ? args.evidence : null,
      confirmed: true,
    })
    .eq("id", args.lineId);
  if (error) return error.message;
  if (!args.parcelId) return null;
  const now = new Date().toISOString();
  const stored = args.stored ?? (await loadStoredIdentifiers(supabase));
  if (args.learn !== false) {
    const learned = identifiersToLearn(args.parcelId, args.identifiers, stored);
    if (learned.length > 0) {
      const { error: idErr } = await supabase.from("parcel_identifiers").upsert(
        learned.map((l) => ({
          organization_id: args.orgId,
          parcel_id: l.parcel_id,
          kind: l.kind,
          label: l.label,
          value: l.value,
          normalized: l.normalized,
          source: "tax_statement",
          source_ref: args.lineId,
          last_seen_at: now,
        })),
        { onConflict: "parcel_id,kind,normalized" }
      );
      if (idErr) return idErr.message;
    }
  }
  if (args.county) {
    // Dedupe against what the printed pass just wrote too, so a number
    // both printed and returned by the county keeps its statement
    // provenance instead of being rewritten as a county record.
    const fromCounty = identifiersToLearn(args.parcelId, args.county.identifiers, [
      ...stored,
      ...(args.learn !== false ? identifiersToLearn(args.parcelId, args.identifiers, stored) : []),
    ]);
    if (fromCounty.length > 0) {
      const { error: cErr } = await supabase.from("parcel_identifiers").upsert(
        fromCounty.map((l) => ({
          organization_id: args.orgId,
          parcel_id: l.parcel_id,
          kind: l.kind,
          label: l.label,
          value: l.value,
          normalized: l.normalized,
          source: "county_import",
          source_ref: args.county!.serviceId,
          last_seen_at: now,
        })),
        { onConflict: "parcel_id,kind,normalized" }
      );
      if (cErr) return cErr.message;
    }
    if (args.county.attributes && Object.keys(args.county.attributes).length > 0) {
      // Attributes fill in only where the parcel has none; a county
      // import's fuller record is never overwritten by a lookup.
      const { data: cur } = await supabase.from("parcels").select("attributes").eq("id", args.parcelId).maybeSingle();
      if (!cur?.attributes) {
        const { error: aErr } = await supabase
          .from("parcels")
          .update({ attributes: args.county.attributes, attributes_source: args.county.serviceLabel, attributes_fetched_at: now })
          .eq("id", args.parcelId);
        if (aErr) return aErr.message;
      }
    }
  }
  return null;
}

export async function confirmStatementEntity(
  supabase: SupabaseClient,
  args: {
    orgId: string;
    statementId: string;
    entity: MatchableEntityRef | null;
    evidence: string | null;
    county: string | null;
    state: string | null;
    accountNumber: string | null;
    comparedName: string | null; // the name that matched (C/O target or taxpayer)
  }
): Promise<string | null> {
  const { error } = await supabase
    .from("tax_statements")
    .update({ entity_id: args.entity?.id ?? null, entity_evidence: args.entity ? args.evidence : null })
    .eq("id", args.statementId);
  if (error) return error.message;
  if (!args.entity) return null;
  const acct = normalizeIdentifier(args.accountNumber);
  if (acct && args.county) {
    const { error: accErr } = await supabase.from("entity_accounts").upsert(
      {
        organization_id: args.orgId,
        county: args.county.trim(),
        state: (args.state ?? "").trim().toUpperCase(),
        account_number: acct,
        account_printed: args.accountNumber,
        entity_id: args.entity.id,
        taxpayer_name_printed: args.comparedName,
        confirmed_at: new Date().toISOString(),
      },
      { onConflict: "organization_id,county,state,account_number" }
    );
    if (accErr) return accErr.message;
  }
  const alias = aliasToLearn(args.comparedName, args.entity);
  if (alias) {
    // Per-org uniqueness on the normalized alias: another entity's
    // spelling is never stolen (ignoreDuplicates).
    await supabase.from("entity_aliases").upsert(
      {
        organization_id: args.orgId,
        entity_id: args.entity.id,
        alias,
        normalized_alias: normalizeOwnerName(alias).normalized,
        source_county: args.county,
        source_state: args.state,
      },
      { onConflict: "organization_id,normalized_alias", ignoreDuplicates: true }
    );
  }
  return null;
}

// A statement's entity changed by hand (Details on the Property Taxes
// page). The account follows it, so next year's bill on the account
// arrives under the entity chosen here: before this, the account stayed
// registered to the old entity, and the 2026 Edgehill bill (account
// 8060) came in under Martin Trusts because the 2024 bill had been
// matched there by name. The taxpayer spelling printed on this bill
// moves too when it was learned under the old entity, or the name
// matcher would send the next bill back. "No entity" forgets the
// account and the spelling, so the next bill is matched afresh.
export async function reassignStatementEntity(
  supabase: SupabaseClient,
  args: {
    orgId: string;
    statementId: string;
    fromEntityId: string | null;
    toEntityId: string | null;
    county: string | null;
    state: string | null;
    accountNumber: string | null;
    taxpayerPrinted: string | null;
  }
): Promise<string | null> {
  const { error } = await supabase
    .from("tax_statements")
    .update({ entity_id: args.toEntityId, entity_evidence: args.toEntityId ? "Set by hand" : null })
    .eq("id", args.statementId);
  if (error) return error.message;
  if (args.fromEntityId === args.toEntityId) return null;

  const acct = normalizeIdentifier(args.accountNumber);
  const county = (args.county ?? "").trim();
  const state = (args.state ?? "").trim().toUpperCase();
  if (acct && county) {
    if (args.toEntityId) {
      const { error: accErr } = await supabase.from("entity_accounts").upsert(
        {
          organization_id: args.orgId,
          county,
          state,
          account_number: acct,
          account_printed: args.accountNumber,
          entity_id: args.toEntityId,
          taxpayer_name_printed: args.taxpayerPrinted,
          confirmed_at: new Date().toISOString(),
        },
        { onConflict: "organization_id,county,state,account_number" }
      );
      if (accErr) return accErr.message;
    } else if (args.fromEntityId) {
      const { error: delErr } = await supabase
        .from("entity_accounts")
        .delete()
        .eq("organization_id", args.orgId)
        .eq("county", county)
        .eq("state", state)
        .eq("account_number", acct)
        .eq("entity_id", args.fromEntityId);
      if (delErr) return delErr.message;
    }
  }

  const spelling = normalizeOwnerName(args.taxpayerPrinted ?? "").normalized;
  if (spelling && args.fromEntityId) {
    const { error: aliasErr } = args.toEntityId
      ? await supabase
          .from("entity_aliases")
          .update({ entity_id: args.toEntityId })
          .eq("organization_id", args.orgId)
          .eq("normalized_alias", spelling)
          .eq("entity_id", args.fromEntityId)
      : await supabase
          .from("entity_aliases")
          .delete()
          .eq("organization_id", args.orgId)
          .eq("normalized_alias", spelling)
          .eq("entity_id", args.fromEntityId);
    if (aliasErr) return aliasErr.message;
  }
  return null;
}

// ---------------------------------------------------------------- county lookup client

// One call per statement (or per Unmatched batch) to the live lookup
// tier; results are cached per session by county + kind + value so a
// re-render or a second statement in the same county never re-asks.
export interface CountyLookupResponse {
  service: { id: string; display_name: string } | null;
  reason?: "no_service" | "no_mapping";
  results: Array<{ key: string; hits: CountyLookupHit[] }>;
  error?: string;
}

const LOOKUP_CHUNK = 40;

export async function countyLookup(args: {
  county: string;
  state: string | null;
  lines: Array<{ key: string; identifiers: PrintedIdentifier[] }>;
}): Promise<CountyLookupResponse> {
  // Chunked so a big first-year batch never exceeds the route's line
  // cap (which would silently drop lines); a network failure on any
  // chunk is reported as an error, never thrown at the caller.
  const out: CountyLookupResponse = { service: null, results: [] };
  for (let i = 0; i < args.lines.length; i += LOOKUP_CHUNK) {
    const chunk = args.lines.slice(i, i + LOOKUP_CHUNK);
    let res: Response;
    try {
      res = await fetch("/api/gis/identifier-lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          county: args.county,
          state: args.state,
          lines: chunk.map((l) => ({ key: l.key, identifiers: l.identifiers.map((i) => ({ kind: i.kind, value: i.value, label: i.label })) })),
        }),
      });
    } catch (err) {
      return { ...out, error: err instanceof Error && err.message ? err.message : "could not reach the server" };
    }
    const body = (await res.json().catch(() => ({}))) as Partial<CountyLookupResponse>;
    out.service = body.service ?? out.service;
    if (!res.ok) return { ...out, error: String(body.error ?? `County lookup failed (${res.status})`) };
    if (body.reason) return { ...out, reason: body.reason };
    out.results.push(...(Array.isArray(body.results) ? body.results : []));
  }
  return out;
}

// The county import page, seeded to that parcel with the search already
// run (the same link the map's Neighbors overlay uses). The Property
// Taxes page opens it in the same tab, so it passes the year it is
// showing: after the import the page offers "Back to Property Taxes",
// where the line is waiting with the new parcel already picked.
export function importParcelHref(serviceId: string, parcelNumber: string, backToTaxesYear?: number): string {
  const back = backToTaxesYear ? `&from=taxes&year=${encodeURIComponent(String(backToTaxesYear))}` : "";
  return `/import/county?service=${encodeURIComponent(serviceId)}&mode=parcel&q=${encodeURIComponent(parcelNumber)}&run=1${back}`;
}
