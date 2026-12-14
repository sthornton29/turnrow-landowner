// Matching tax statement lines to parcels and headers to entities, and
// the self-learning that makes the next year automatic. Pure; unit
// tested in taxMatch.test.ts (including the learn-once loop).

import { isPerBillKind, sameIdentifier, IDENTIFIER_KIND_LABELS, type IdentifierKind, type PrintedIdentifier, type StoredIdentifier } from "@/lib/taxIdentifiers";
import { normalizeOwnerName, ownerSimilarity, tokensMatch, CLUSTER_THRESHOLD } from "@/lib/ownerNames";
import { parcelKey, parcelsEqual } from "@/lib/parcelNumber";

export interface MatchableParcelRef {
  id: string;
  parcel_number: string;
  property_id: string;
  property_name?: string | null;
  // When given, a statement only matches parcels in its own county.
  county?: string | null;
}

export interface LineMatch {
  parcelId: string | null;
  source: "identifier" | "none";
  evidence: string | null;
  // Several parcels matched different printed numbers: shown, not chosen.
  candidates: Array<{ parcelId: string; evidence: string }>;
}

function kindLabel(k: string): string {
  return IDENTIFIER_KIND_LABELS[k as IdentifierKind] ?? k;
}

function countyKey(county: string | null | undefined): string {
  return (county ?? "").trim().toLowerCase().replace(/\s+county$/, "");
}

// The parcels a statement from this county may match: the county's own,
// plus any with no county recorded (nothing says they are elsewhere).
// County numbers repeat across counties (a Colbert PPIN 1066 and a Morgan
// key number 1066 are different land), so a known county always narrows
// the field. Every parcel when the statement's county was not read.
function parcelsInCounty<T extends MatchableParcelRef>(parcels: T[], county: string | null | undefined): T[] {
  const key = countyKey(county);
  if (!key) return parcels;
  return parcels.filter((p) => {
    const pk = countyKey(p.county);
    return !pk || pk === key;
  });
}

// Kind-aware first (a printed PPIN against stored ppin rows), then
// kind-agnostic (counties relabel the same number). Personal property
// lines never match. Pass the statement's county to keep the match
// inside it. Per-bill numbers (receipt, bill, duplicate) never match,
// printed or stored.
export function matchLine(
  line: { line_type: "real_property" | "personal_property" | string; identifiers: PrintedIdentifier[] },
  stored: StoredIdentifier[],
  parcels: MatchableParcelRef[],
  county?: string | null
): LineMatch {
  const none: LineMatch = { parcelId: null, source: "none", evidence: null, candidates: [] };
  if (line.line_type === "personal_property") return none;
  const parcelById = new Map(parcelsInCounty(parcels, county).map((p) => [p.id, p]));
  const hits = new Map<string, string>();
  const consider = (printed: PrintedIdentifier, s: StoredIdentifier, kindAware: boolean) => {
    const p = parcelById.get(s.parcel_id);
    if (!p || hits.has(p.id)) return;
    const where = p.property_name ? ` on ${p.property_name}` : "";
    hits.set(
      p.id,
      kindAware
        ? `${kindLabel(printed.kind)} ${printed.value} matches parcel ${p.parcel_number}${where}`
        : `${printed.label ?? kindLabel(printed.kind)} ${printed.value} matches the ${kindLabel(s.kind)} on parcel ${p.parcel_number}${where}`
    );
  };
  // Parcel-specific kinds decide first. An account number names the
  // BILL, not the parcel (one account covers many parcels, and county
  // records carry it on every one), so it only decides when nothing
  // parcel-specific is printed or stored.
  // Four passes, each only when the one before found nothing: strong
  // kinds kind-aware, strong kinds kind-agnostic (never against a
  // stored account number, which every parcel on a bill carries), then
  // the account number kind-aware, then kind-agnostic.
  const isAccount = (k: string) => k === "account_number";
  for (const weak of [false, true]) {
    if (hits.size > 0) break;
    for (const printed of line.identifiers) {
      if (printed.kind === "other" || isPerBillKind(printed.kind) || isAccount(printed.kind) !== weak) continue;
      for (const s of stored) {
        if (s.kind === printed.kind && sameIdentifier(printed, s)) consider(printed, s, true);
      }
    }
    if (hits.size > 0) break;
    for (const printed of line.identifiers) {
      if (isPerBillKind(printed.kind) || isAccount(printed.kind) !== weak) continue;
      for (const s of stored) {
        // A receipt or bill number saved before per-bill numbers stopped
        // being learned never answers for another number.
        if (isPerBillKind(s.kind)) continue;
        if (!weak && isAccount(s.kind)) continue;
        if (sameIdentifier(printed, s)) consider(printed, s, false);
      }
    }
  }
  if (hits.size === 1) {
    const [parcelId, evidence] = [...hits][0];
    return { parcelId, source: "identifier", evidence, candidates: [{ parcelId, evidence }] };
  }
  if (hits.size > 1) {
    return { ...none, candidates: [...hits].map(([parcelId, evidence]) => ({ parcelId, evidence })) };
  }
  return none;
}

// ---------------------------------------------------------------- entity

export interface MatchableEntityRef {
  id: string;
  name: string;
  aliases: string[]; // as printed or normalized; both are normalized here
}

export interface EntityMatch {
  entityId: string | null;
  evidence: string | null;
  // The name actually compared (the C/O target when present).
  comparedName: string | null;
  // Set when the name was close to an entity but not safely one of them
  // (two entities tied, or only an initial ties it to one): the entity is
  // left blank and this sentence asks the user to pick.
  pick?: string | null;
  // With pick: the entities the name fits (ids), so the land on the bill
  // can settle it (settleEntityByLand).
  candidates?: string[];
}

// Whole words two normalized names share, counting a county typo
// ("AMBEMARLE") but not an initial standing in for a word.
function wholeWordMatches(a: string, b: string): number {
  const at = a ? a.split(" ") : [];
  const bt = b ? b.split(" ") : [];
  const [small, large] = at.length <= bt.length ? [at, bt] : [bt, at];
  const used = new Set<number>();
  let n = 0;
  for (const token of small) {
    if (token.length < 2) continue;
    const hit = large.findIndex((t, i) => !used.has(i) && t.length > 1 && tokensMatch(token, t));
    if (hit >= 0) {
      used.add(hit);
      n++;
    }
  }
  return n;
}

// "MARTIN L SYKES C/O ALBEMARLE CORP": the C/O target is the signal, the
// taxpayer stays as printed on the header.
export function careOfTarget(taxpayer: string | null | undefined, careOf: string | null | undefined): string | null {
  const co = (careOf ?? "").trim();
  if (co) return co;
  const t = (taxpayer ?? "").toUpperCase();
  const m = t.match(/(?:^|\s)C\/O\s+(.+)$/);
  return m ? m[1].trim() : null;
}

export function matchEntity(
  header: { taxpayer_name: string | null; care_of: string | null },
  entities: MatchableEntityRef[]
): EntityMatch {
  const target = careOfTarget(header.taxpayer_name, header.care_of) ?? (header.taxpayer_name ?? "").trim();
  if (!target) return { entityId: null, evidence: null, comparedName: null };
  const printedNorm = normalizeOwnerName(target).normalized;
  // An exact name or alias (after normalizing) always outranks a fuzzy
  // one. ownerSimilarity scores a name whose words are all contained in a
  // longer one as 1 too ("MARTIN VIRGINIA L" inside "VIRGINIA LARKIN
  // MARTIN TRUST..."), which used to tie with the person's own exact
  // alias and win by list order.
  type Candidate = { e: MatchableEntityRef; score: number; exact: boolean; via: string; byInitial: boolean };
  const rank = (c: Candidate) => (c.exact ? 4 : 0) + c.score * 2 + (c.byInitial ? 0 : 1);
  const printedWords = printedNorm ? printedNorm.split(" ").length : 0;
  // Each entity's own best name or alias first, then the best entity.
  const perEntity: Candidate[] = [];
  for (const e of entities) {
    let mine: Candidate | null = null;
    const names = [{ n: e.name, via: "name" }, ...e.aliases.map((a) => ({ n: a, via: `alias "${a}"` }))];
    for (const { n, via } of names) {
      const norm = normalizeOwnerName(n).normalized;
      if (!norm) continue;
      const exact = norm === printedNorm;
      const score = exact ? 1 : ownerSimilarity(printedNorm, norm);
      if (score < CLUSTER_THRESHOLD) continue;
      // "MARTIN S" reaches "SYKES MARTIN" only because S stands in for
      // SYKES: one shared word plus an initial is not a match to trust.
      // Two shared whole words (or every word of a one-word name) are.
      const byInitial = !exact && wholeWordMatches(printedNorm, norm) < Math.min(2, printedWords, norm.split(" ").length);
      const cand: Candidate = { e, score, exact, via, byInitial };
      if (!mine || rank(cand) > rank(mine)) mine = cand;
    }
    if (mine) perEntity.push(mine);
  }
  if (perEntity.length === 0) return { entityId: null, evidence: null, comparedName: target };
  const top = Math.max(...perEntity.map(rank));
  const tied = perEntity.filter((c) => rank(c) === top);
  // Two entities fit equally well: list order must not decide (the choice
  // would then be learned as an alias). Leave it for the user.
  if (tied.length > 1) {
    const names = tied.map((c) => c.e.name);
    return {
      entityId: null,
      evidence: null,
      comparedName: target,
      pick: `"${target}" could be ${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}. Pick the entity.`,
      candidates: tied.map((c) => c.e.id),
    };
  }
  const best = tied[0];
  if (best.byInitial) {
    return {
      entityId: null,
      evidence: null,
      comparedName: target,
      pick: `"${target}" fits ${best.e.name} only by an initial. Pick the entity if that is right.`,
      candidates: [best.e.id],
    };
  }
  const how = best.exact ? "matches" : "is a close spelling of";
  return {
    entityId: best.e.id,
    evidence: `"${target}" ${how} ${best.via === "name" ? best.e.name : `${best.via} of ${best.e.name}`}`,
    comparedName: target,
  };
}

// The land on the bill settles a name that fits more than one entity.
// "MARTIN VIRGINIA LARKIN, CARLSON DONIE MARTIN" fits VLM, VLM/DMC and
// VLM/EPM/DMC equally (2026 Lawrence one-parcel bills); its parcels sit
// on Phinizy, which VLM/DMC owns. Only a choice the name already allows
// is made: every matched parcel's property must belong to the same
// entity, and that entity must be one the name fits. A name that fits
// no entity is never assigned by land (the taxpayer may be someone else
// paying on it), and a bill whose parcels sit on two owners' land stays
// with the user.
export function settleEntityByLand(
  match: EntityMatch,
  landEntities: Array<{ entityId: string | null; propertyName: string | null }>,
  entities: MatchableEntityRef[]
): EntityMatch {
  if (match.entityId || !match.pick || !match.candidates?.length) return match;
  if (landEntities.length === 0 || landEntities.some((l) => !l.entityId)) return match;
  const owners = new Set(landEntities.map((l) => l.entityId as string));
  if (owners.size !== 1) return match;
  const owner = [...owners][0];
  if (!match.candidates.includes(owner)) return match;
  const entity = entities.find((e) => e.id === owner);
  if (!entity) return match;
  const places = [...new Set(landEntities.map((l) => l.propertyName).filter((n): n is string => !!n))];
  const where = places.length === 0 ? "its parcels" : `its parcels on ${places.length === 1 ? places[0] : `${places.slice(0, -1).join(", ")} and ${places[places.length - 1]}`}`;
  return {
    entityId: owner,
    evidence: `"${match.comparedName}" fits more than one entity; ${where} belong to ${entity.name}`,
    comparedName: match.comparedName,
  };
}

// ---------------------------------------------------------------- learning

export interface LearnedIdentifier {
  parcel_id: string;
  kind: IdentifierKind;
  label: string | null;
  value: string;
  normalized: string;
}

// On confirming a line's parcel (auto or manual), every identifier
// printed on it is worth remembering on that parcel. Skips 'other'
// identifiers with no label (nothing to remember them by), per-bill
// numbers (a receipt, bill, or duplicate number names one year's bill,
// not the parcel), and anything already stored under the same kind and
// value.
export function identifiersToLearn(
  parcelId: string,
  printed: PrintedIdentifier[],
  stored: StoredIdentifier[]
): LearnedIdentifier[] {
  const out: LearnedIdentifier[] = [];
  for (const p of printed) {
    if (p.kind === "other" && !p.label) continue;
    if (isPerBillKind(p.kind)) continue;
    const dup = stored.some((s) => s.parcel_id === parcelId && s.kind === p.kind && sameIdentifier(s, p));
    if (dup) continue;
    if (out.some((o) => o.kind === p.kind && o.normalized === p.normalized)) continue;
    out.push({ parcel_id: parcelId, kind: p.kind, label: p.label, value: p.value, normalized: p.normalized });
  }
  return out;
}

// The taxpayer spelling worth saving as an entity alias: only when it is
// not already the entity's name or a known alias, and not a bare C/O shell.
export function aliasToLearn(
  comparedName: string | null,
  entity: MatchableEntityRef | null
): string | null {
  if (!comparedName || !entity) return null;
  const n = normalizeOwnerName(comparedName).normalized;
  if (!n) return null;
  const known = [entity.name, ...entity.aliases].map((x) => normalizeOwnerName(x).normalized);
  return known.includes(n) ? null : comparedName.trim();
}

// ---------------------------------------------------------------- county lookup tier

// What the county's GIS service answered for one printed identifier
// (server-side /api/gis/identifier-lookup, registry mappings from
// migration 0042). overlaps is the share of the county feature's area
// inside each of the organization's parcels in that county, computed
// server-side; empty when the county returned no geometry.
export interface CountyLookupHit {
  kind: IdentifierKind;
  value: string; // the printed identifier that was looked up
  parcel_number: string; // as the county records it
  service_label: string; // "Colbert County GIS", for evidence
  service_display_name?: string; // the registry's display name, for attributes_source
  service_id: string;
  identifiers: PrintedIdentifier[]; // harvested from the county feature
  attributes: Record<string, unknown>;
  overlaps: Array<{ parcel_id: string; share: number }>;
}

export interface CountyLineMatch {
  parcelId: string | null;
  source: "identifier" | "spatial" | null;
  evidence: string | null;
  candidates: Array<{ parcelId: string; evidence: string }>;
  // The county resolved a printed number to a parcel the organization
  // has not mapped: offered as an import, never matched.
  notInAccount: Array<{ value: string; kind: IdentifierKind; parcel_number: string; service_id: string; service_label: string }>;
  // County identifiers and attributes worth storing on the matched
  // parcel when the line is confirmed.
  learn: PrintedIdentifier[];
  attributes: Record<string, unknown> | null;
  serviceId: string | null;
  serviceLabel: string | null; // the registry display name when known, else the evidence label
}

const OVERLAP_MIN = 0.5;

// parcelsEqual, plus the one case it misses: a run-together county
// spelling keeps a trailing zero sub-parcel ("1107260000001000") that
// the spaced spelling drops as a zero-only segment ("11 07 26 0 000
// 001.000" -> 1107260000001). Trailing zeros carry no identity, so a
// compact key that extends the other only by zeros is the same parcel.
export function sameParcelNumber(a: string | null | undefined, b: string | null | undefined): boolean {
  if (parcelsEqual(a, b)) return true;
  const ka = parcelKey(a);
  const kb = parcelKey(b);
  if (!ka || !kb || ka === kb) return false;
  const [short, long] = ka.length < kb.length ? [ka, kb] : [kb, ka];
  return long.startsWith(short) && /^0+$/.test(long.slice(short.length));
}

// After the local identifier store comes up empty: the county's own
// answer for the printed number, matched to the organization's parcels
// by normalized parcel number first, spatial overlap second. Several
// hits pointing at different parcels are listed, none chosen.
export function matchLineViaCounty(
  line: { line_type: "real_property" | "personal_property" | string },
  allHits: CountyLookupHit[],
  allParcels: MatchableParcelRef[],
  county?: string | null
): CountyLineMatch {
  const none: CountyLineMatch = {
    parcelId: null,
    source: null,
    evidence: null,
    candidates: [],
    notInAccount: [],
    learn: [],
    attributes: null,
    serviceId: null,
    serviceLabel: null,
  };
  // A per-bill number never decides a match, and the answer stays inside
  // the statement's county (parcel numbers repeat across counties).
  const hits = allHits.filter((h) => !isPerBillKind(h.kind));
  const parcels = parcelsInCounty(allParcels, county);
  if (line.line_type === "personal_property" || hits.length === 0) return none;
  const found = new Map<string, { evidence: string; source: "identifier" | "spatial"; hit: CountyLookupHit }>();
  const notInAccount: CountyLineMatch["notInAccount"] = [];
  // An account number names the bill, so its hits (every parcel on the
  // account) only count when no parcel-specific number resolved.
  const strong = hits.filter((h) => h.kind !== "account_number");
  const ordered = strong.length > 0 ? strong : hits;
  for (const hit of ordered) {
    const label = `${kindLabel(hit.kind)} ${hit.value} resolved via ${hit.service_label}`;
    const byNumber = hit.parcel_number
      ? parcels.find((p) => sameParcelNumber(p.parcel_number, hit.parcel_number) || hit.identifiers.some((i) => i.kind === "parcel_number" && sameParcelNumber(p.parcel_number, i.value)))
      : undefined;
    if (byNumber) {
      if (!found.has(byNumber.id)) {
        const where = byNumber.property_name ? ` on ${byNumber.property_name}` : "";
        found.set(byNumber.id, { evidence: `${label} to parcel ${byNumber.parcel_number}${where}`, source: "identifier", hit });
      }
      continue;
    }
    const best = [...hit.overlaps].filter((o) => o.share >= OVERLAP_MIN).sort((a, b) => b.share - a.share)[0];
    const spatial = best ? parcels.find((p) => p.id === best.parcel_id) : undefined;
    if (spatial && best) {
      if (!found.has(spatial.id)) {
        const where = spatial.property_name ? ` on ${spatial.property_name}` : "";
        found.set(spatial.id, {
          evidence: `${label} to county parcel ${hit.parcel_number}, ${Math.round(best.share * 100)}% inside parcel ${spatial.parcel_number}${where}`,
          source: "spatial",
          hit,
        });
      }
      continue;
    }
    if (hit.parcel_number) {
      notInAccount.push({ value: hit.value, kind: hit.kind, parcel_number: hit.parcel_number, service_id: hit.service_id, service_label: hit.service_label });
    }
  }
  const candidates = [...found].map(([parcelId, f]) => ({ parcelId, evidence: f.evidence }));
  if (found.size === 1) {
    const [parcelId, f] = [...found][0];
    return {
      parcelId,
      source: f.source,
      evidence: f.evidence,
      candidates,
      notInAccount,
      learn: f.hit.identifiers,
      attributes: f.hit.attributes,
      serviceId: f.hit.service_id,
      serviceLabel: f.hit.service_display_name ?? f.hit.service_label,
    };
  }
  return { ...none, candidates, notInAccount };
}
