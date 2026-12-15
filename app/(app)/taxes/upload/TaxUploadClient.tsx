"use client";

import { hasAnyValue, readLineValues, type LineValues } from "@/lib/taxLineValues";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { friendlyDbError } from "@/lib/dbErrors";
import { formatDollars } from "@/lib/format";
import { takeHandoffFile } from "@/lib/fileHandoff";
import { draftDates, normalizeParcelNumber, plausibleTaxYear, statementDateProblem, type CountyDefault } from "@/lib/tax";
import { IDENTIFIER_KIND_LABELS, normalizeIdentifier, printedIdentifier, type IdentifierKind, type PrintedIdentifier, type StoredIdentifier } from "@/lib/taxIdentifiers";
import { groupPages, pagesNotRead, pagesNotReadText, reconcile, type PageHeader, type RegisteredAccount, type StatementGroup } from "@/lib/taxSegment";
import { careOfTarget, matchEntity, matchLine, matchLineViaCounty, settleEntityByLand, type CountyLineMatch, type CountyLookupHit, type MatchableEntityRef } from "@/lib/taxMatch";
import { extractFile, extractStored } from "@/components/documents/classify";
import { confirmLineParcel, confirmStatementEntity, countyLookup, importParcelHref, type CountyLearn } from "@/components/taxes/taxLearn";
import { mergeSameParcelLines } from "@/lib/taxLineMerge";
import { entityMismatches, statementLand } from "@/lib/statementLand";
import { isPersonalPropertyStatement, labelForAccount, statementsToRelabel } from "@/lib/personalProperty";

// ---------------------------------------------------------------- types

interface ParcelRef {
  id: string;
  parcel_number: string;
  county: string | null;
  property_id: string;
  property_name: string | null;
  name?: string | null; // the owner's name for the parcel (migration 0056)
}

interface LineDraft {
  localId: string;
  lineType: "real_property" | "personal_property";
  identifiers: PrintedIdentifier[];
  appraised: string;
  assessed: string;
  tax: string;
  exemptions: string;
  legal: string;
  address: string;
  acres: string;
  // Bill values beyond the main fields (migration 0050), read-only.
  values?: LineValues;
  // Fields on THIS line the reader said it was unsure of ("assessed_value");
  // highlighted in review. Empty for a statement read in parts, where the
  // reader's line numbers cannot be trusted (see StatementDraft.partsUnsure).
  unsure: string[];
  // Match state
  mode: "matched" | "unmatched" | "create";
  parcelId: string;
  matchSource: "identifier" | "spatial" | "manual" | null;
  evidence: string | null;
  candidates: Array<{ parcelId: string; evidence: string }>;
  // The live county lookup tier (migration 0042): what the county's GIS
  // returned for this line's numbers when the local store had nothing.
  county: CountyLearn | null; // set when the county resolved the match
  countyImports: CountyLineMatch["notInAccount"]; // resolved, but not in the account
  countyNote: string | null; // lookup unavailable, no mapping, ...
  countyDone: boolean;
  // Manual match: also save the printed numbers to the parcel (default on).
  learnPrinted: boolean;
  newParcelNumber: string;
  newParcelCounty: string;
  newParcelPropertyId: string;
  legalOpen: boolean;
}

interface StatementDraft {
  localId: string;
  fileLocalId: string;
  pages: number[];
  status: "review" | "saving" | "saved" | "skipped" | "error";
  error: string | null;
  // The statement already on file for this account and year, when the
  // duplicate guard skipped this one: linked so it can be opened (and
  // deleted, if this upload should replace it).
  onFileStatementId?: string | null;
  // Header fields the reader was unsure of (amber ring in review).
  unsure: string[];
  // A long statement is read in parts and each part numbers its own
  // lines from zero, so an unsure mark like "lines[1].assessed_value"
  // cannot be tied to one line. The field names are kept here and the
  // whole statement is marked for a look instead.
  partsUnsure: string[];
  open: boolean;
  county: string;
  state: string;
  authority: string;
  account: string;
  accountKind: string;
  taxpayer: string;
  careOf: string;
  // 0 = the reader found no tax year: it is left blank and required,
  // never assumed to be this year.
  taxYear: number;
  total: string;
  dueDate: string;
  delinquentDate: string;
  // The dates exactly as the reader returned them. Bills often print "due
  // October 1" with no year, so the year in them can be a guess: they are
  // used only while they agree with the tax year (lib/tax.ts draftDates).
  readDueDate: string;
  readDelinquentDate: string;
  // The user typed a date: a tax year change no longer moves the dates.
  datesEdited: boolean;
  // Set when the reader's dates did not fit the tax year and the county's
  // calendar was used instead; shown beside the dates.
  datesNote: string | null;
  notes: string;
  // What the bill covers, in the owner's words (migration 0055): filled
  // in from the account's earlier statements, saved for every year of
  // the account.
  label: string;
  entityId: string;
  entityEvidence: string | null;
  // Set when the taxpayer name was close to an entity but not safely one
  // (a tie, or only an initial): the entity is left blank for the user.
  entityPick: string | null;
  comparedName: string | null;
  lines: LineDraft[];
  rememberDates: boolean;
}

interface FileJob {
  localId: string;
  file: File;
  storagePath: string | null;
  status: "segmenting" | "reading" | "done" | "error";
  progress: string;
  error: string | null;
  // Pages of the file that ended up in no statement, listed in the
  // file's row so a skipped page never just vanishes.
  skippedPages: number[];
}

// The header fields the review form shows; an unsure mark on anything
// else (the mailing address, say) has nothing to highlight.
const HEADER_UNSURE_FIELDS = ["county", "state", "tax_year", "authority_name", "billing_key", "billing_kind", "total_tax", "taxpayer_name", "care_of", "due_date", "delinquent_date"];

// Unsure marks on these describe the bill without deciding a dollar, a
// date, the tax year, or which parcel a line is for. They are still
// ringed in amber in review; they just do not hold a statement out of
// "Confirm all ready". Everything not listed here does.
const DESCRIPTIVE_HEADER_FIELDS = ["authority_name", "billing_kind", "taxpayer_name", "care_of"];
const DESCRIPTIVE_LINE_FIELDS = ["exemptions", "legal_description", "property_address", "acres", "timber_acres", "tax_district"];

const LINE_FIELD_LABELS: Record<string, string> = {
  whole_line: "the whole line",
  line_type: "line type",
  identifiers: "printed numbers",
  appraised_value: "appraised value",
  assessed_value: "assessed value",
  tax_due: "tax due",
  exemptions: "exemptions",
  legal_description: "legal description",
  property_address: "address",
  acres: "acres",
  market_value: "market value",
  current_use_value: "current use value",
  land_value: "land value",
  improvement_value: "buildings value",
  assessment_ratio: "assessment ratio",
  tax_district: "tax district",
  millage: "millage",
  timber_acres: "timber acres",
};
const lineFieldLabel = (field: string) => LINE_FIELD_LABELS[field] ?? field.replace(/_/g, " ");
const unsureRing = " border-amber-400 ring-2 ring-amber-100";

const inputClass = "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm";
const smallInput = "w-full rounded border border-gray-300 px-2 py-1 text-xs";

const num = (v: unknown): string => (v === null || v === undefined || v === "" ? "" : String(v));
const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const money = (s: string): number | null => {
  const n = Number(String(s).replace(/[,$]/g, ""));
  return s.trim() === "" || !Number.isFinite(n) ? null : n;
};

// ---------------------------------------------------------------- component

export default function TaxUploadClient({
  orgId,
  parcels,
  properties,
  entities,
  accounts,
  storedIdentifiers,
  countyDefaults,
  accountLabels = [],
}: {
  // What earlier statements say each account covers (migration 0055), so
  // a bill on a known account arrives with its label filled in.
  accountLabels?: Array<{ county: string | null; account_number: string | null; tax_year: number; label: string | null }>;
  orgId: string;
  parcels: ParcelRef[];
  properties: Array<{ id: string; name: string; entity_id: string | null }>;
  entities: MatchableEntityRef[];
  accounts: RegisteredAccount[];
  storedIdentifiers: StoredIdentifier[];
  countyDefaults: CountyDefault[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<FileJob[]>([]);
  const [statements, setStatements] = useState<StatementDraft[]>([]);
  // The identifier store grows as confirmations learn; kept in state so
  // a later statement in the same session matches on what the first taught.
  const [stored, setStored] = useState<StoredIdentifier[]>(storedIdentifiers);
  const [parcelList, setParcelList] = useState<ParcelRef[]>(parcels);
  const [confirmingAll, setConfirmingAll] = useState(false);
  // A ref, not state: drafts are built inside the long-running read of a
  // file, and a label saved earlier in the session has to be seen there.
  const labelsRef = useRef(accountLabels);
  // Parcels this session created with "Create the parcel", by county and
  // normalized number, so nothing ever creates the same one twice (a save
  // that failed after its parcel was created, two lines for one parcel).
  const createdParcels = useRef(new Map<string, string>());
  const parcelKey = (county: string | null | undefined, number: string) =>
    `${(county ?? "").trim().toLowerCase()}|${normalizeParcelNumber(number)}`;

  const parcelById = useMemo(() => new Map(parcelList.map((p) => [p.id, p])), [parcelList]);
  const propertyById = useMemo(() => new Map(properties.map((p) => [p.id, p])), [properties]);
  const entityById = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);

  function patchFile(id: string, patch: Partial<FileJob>) {
    setFiles((list) => list.map((f) => (f.localId === id ? { ...f, ...patch } : f)));
  }
  function patchStatement(id: string, patch: Partial<StatementDraft>) {
    setStatements((list) => list.map((s) => (s.localId === id ? { ...s, ...patch } : s)));
  }
  function patchLine(sid: string, lid: string, patch: Partial<LineDraft>, onlyIf?: (current: LineDraft) => boolean) {
    setStatements((list) =>
      list.map((s) =>
        s.localId === sid ? { ...s, lines: s.lines.map((l) => (l.localId === lid && (!onlyIf || onlyIf(l)) ? { ...l, ...patch } : l)) } : s
      )
    );
  }

  // ---- handoff from the document intake
  const searchParams = useSearchParams();
  const handoffKey = searchParams.get("handoff");
  useEffect(() => {
    if (!handoffKey) return;
    takeHandoffFile(handoffKey).then((f) => {
      if (!f) return;
      const dt = new DataTransfer();
      dt.items.add(f);
      handleFiles(dt.files);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handoffKey]);

  async function handleFiles(fileList: FileList | null) {
    if (!fileList) return;
    for (const file of Array.from(fileList)) {
      const job: FileJob = {
        localId: crypto.randomUUID(),
        file,
        storagePath: null,
        status: "segmenting",
        progress: "Uploading and finding statements...",
        error: null,
        skippedPages: [],
      };
      setFiles((list) => [...list, job]);
      processFile(job);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  // ---- stage 1 + 2: segment, then read each statement
  async function processFile(job: FileJob) {
    const seg = await extractFile(supabase, { orgId, file: job.file, kind: "tax_segment" });
    if ("error" in seg) {
      patchFile(job.localId, { status: "error", error: seg.error, progress: "" });
      return;
    }
    const storagePath = seg.storagePath;
    patchFile(job.localId, { storagePath });
    const isPdf = job.file.type === "application/pdf" || job.file.name.toLowerCase().endsWith(".pdf");
    const rawPages = Array.isArray(seg.extraction.pages) ? (seg.extraction.pages as Array<Record<string, unknown>>) : [];
    const headers: PageHeader[] = rawPages.map((p, i) => ({
      page: Number(p.page_number) || i + 1,
      county: (p.county as string | null) ?? null,
      state: (p.state as string | null) ?? null,
      billing_key: (p.billing_key as string | null) ?? null,
      billing_kind: (p.billing_kind as string | null) ?? null,
      taxpayer_name: (p.taxpayer_name as string | null) ?? null,
      tax_year: p.tax_year === null || p.tax_year === undefined ? null : Number(p.tax_year),
      total_tax: p.total_tax === null || p.total_tax === undefined ? null : Number(p.total_tax),
      is_continuation: Boolean(p.is_continuation),
      is_statement: p.is_statement === undefined ? true : Boolean(p.is_statement),
    }));
    let groups: StatementGroup[] = groupPages(headers, accounts);
    if (groups.length === 0) {
      // Nothing recognized as a statement: read the whole file as one so
      // the user can still review it.
      groups = [
        {
          key: "whole",
          pages: headers.map((h) => h.page),
          county: null,
          state: null,
          billing_key: null,
          billing_kind: null,
          taxpayer_name: null,
          tax_year: null,
          total_tax: null,
          entity_id: null,
          entity_evidence: null,
        },
      ];
    }
    // Every page of the file is either in a statement or listed as not
    // read. (A group with no page list reads the whole file.)
    const totalPages = Number(seg.extraction.total_pages) || 0;
    const skippedPages = groups.some((g) => g.pages.length === 0) ? [] : pagesNotRead(totalPages, groups);
    patchFile(job.localId, { skippedPages, status: "reading", progress: `Found ${groups.length} statement${groups.length === 1 ? "" : "s"}. Reading 1 of ${groups.length}...` });

    let done = 0;
    let next = 0;
    const worker = async () => {
      while (next < groups.length) {
        const g = groups[next++];
        const res = await extractStored({
          storagePath,
          fileName: job.file.name,
          contentType: job.file.type || "application/pdf",
          kind: "tax_statement",
          extra: isPdf && g.pages.length > 0 ? { pages: g.pages.join(",") } : {},
        });
        done++;
        patchFile(job.localId, { progress: `Reading statement ${Math.min(done + 1, groups.length)} of ${groups.length}...` });
        if ("error" in res) {
          setStatements((list) => [...list, errorDraft(job.localId, g, res.error)]);
          continue;
        }
        const draft = buildDraft(job.localId, g, res.extraction);
        setStatements((list) => [...list, draft]);
        void lookupCounty(draft.localId, draft.county, draft.state, draft.lines);
      }
    };
    await Promise.all([worker(), worker()]);
    patchFile(job.localId, { status: "done", progress: "" });
  }

  function errorDraft(fileLocalId: string, g: StatementGroup, error: string): StatementDraft {
    // No tax year read: left blank (0) and required, never this year.
    const year = g.tax_year ?? 0;
    const dates = draftDates(year, {}, g.county, g.state, countyDefaults);
    return {
      localId: crypto.randomUUID(),
      fileLocalId,
      pages: g.pages,
      status: "review",
      error: error + " Fill in the fields by hand.",
      unsure: [],
      partsUnsure: [],
      open: true,
      county: g.county ?? "",
      state: g.state ?? "",
      authority: "",
      account: g.billing_key ?? "",
      accountKind: g.billing_kind ?? "other",
      taxpayer: g.taxpayer_name ?? "",
      careOf: "",
      taxYear: year,
      total: num(g.total_tax),
      dueDate: dates.due_date,
      delinquentDate: dates.delinquent_date,
      readDueDate: "",
      readDelinquentDate: "",
      datesEdited: false,
      datesNote: null,
      notes: "",
      label: "",
      entityId: g.entity_id ?? "",
      entityEvidence: g.entity_evidence,
      entityPick: null,
      comparedName: g.taxpayer_name,
      lines: [],
      rememberDates: false,
    };
  }

  // ---- stage 3: the review model (matching runs here, deterministically)
  function buildDraft(fileLocalId: string, g: StatementGroup, x: Record<string, unknown>): StatementDraft {
    const county = str(x.county) || (g.county ?? "");
    const state = (str(x.state) || (g.state ?? "")).toUpperCase();
    // A tax year the reader did not find stays blank (0) and is required
    // in review; it is never assumed to be the current year.
    const year = Number(x.tax_year) || g.tax_year || 0;
    // The dates follow the tax year. What the reader returned is kept
    // only when it agrees with the year (the year in a date it returns is
    // often its own guess: the two 2026 Morgan statements saved with
    // 2025 dates came through here unchecked).
    const readDueDate = str(x.due_date);
    const readDelinquentDate = str(x.delinquent_date);
    const dates = draftDates(year, { due_date: readDueDate, delinquent_date: readDelinquentDate }, county, state, countyDefaults);
    const rawLines = Array.isArray(x.lines) ? (x.lines as Array<Record<string, unknown>>) : [];
    // Unsure marks: header fields by name, line fields as "lines[i].field".
    // A statement read in parts keeps each part's own line numbers, so
    // its line marks cannot be tied to a line (partsUnsure).
    const rawUnsure = Array.isArray(x.unsure_fields) ? (x.unsure_fields as unknown[]).map(String) : [];
    const lineUnsure = new Map<number, string[]>();
    const partsUnsure: string[] = [];
    for (const key of rawUnsure) {
      const m = /^lines\[(\d+)\]\.?([A-Za-z_]*)/.exec(key);
      if (!m) continue;
      const index = Number(m[1]);
      const field = m[2] || "whole_line";
      // A statement read in parts arrives with its line marks already
      // shifted to the joined list (app/api/extract/unsureIndex.ts). A
      // mark that still points past the last line cannot be tied to a
      // line, so it is kept for the whole statement instead.
      if (index >= rawLines.length) {
        if (!partsUnsure.includes(field)) partsUnsure.push(field);
      } else if (!(lineUnsure.get(index) ?? []).includes(field)) {
        lineUnsure.set(index, [...(lineUnsure.get(index) ?? []), field]);
      }
    }
    const lines: LineDraft[] = rawLines.map((l, lineIndex) => {
      const rawIds = Array.isArray(l.identifiers) ? (l.identifiers as Array<Record<string, unknown>>) : [];
      const identifiers = rawIds
        .map((i) => printedIdentifier(str(i.label), i.kind, str(i.value)))
        .filter((i): i is PrintedIdentifier => i !== null);
      const lineType: LineDraft["lineType"] = l.line_type === "personal_property" ? "personal_property" : "real_property";
      // Only parcels in the statement's county can match (the same
      // number can belong to different land in another county).
      const m = matchLine({ line_type: lineType, identifiers }, stored, parcelList, county);
      const firstParcelId = identifiers.find((i) => i.kind === "parcel_number")?.value ?? identifiers[0]?.value ?? "";
      return {
        localId: crypto.randomUUID(),
        lineType,
        identifiers,
        appraised: num(l.appraised_value),
        assessed: num(l.assessed_value),
        tax: num(l.tax_due),
        exemptions: str(l.exemptions),
        legal: str(l.legal_description),
        address: str(l.property_address),
        acres: num(l.acres),
        values: readLineValues(l),
        unsure: lineUnsure.get(lineIndex) ?? [],
        mode: m.parcelId ? "matched" : "unmatched",
        parcelId: m.parcelId ?? "",
        matchSource: m.parcelId ? "identifier" : null,
        evidence: m.evidence,
        candidates: m.candidates,
        county: null,
        countyImports: [],
        countyNote: null,
        // Only a line the county will be asked about shows the
        // "asking the county" state; the rest are done from the start.
        countyDone: !(lineType === "real_property" && !m.parcelId && m.candidates.length === 0 && identifiers.some((i) => i.kind !== "other")),
        learnPrinted: true,
        newParcelNumber: firstParcelId,
        newParcelCounty: county,
        // No property is assumed for a new parcel: the user picks one.
        newParcelPropertyId: "",
        legalOpen: false,
      };
    });
    const taxpayer = str(x.taxpayer_name) || (g.taxpayer_name ?? "");
    const careOf = str(x.care_of);
    // Entity: the registry pre-label wins; else the name matcher.
    let entityId = g.entity_id ?? "";
    let entityEvidence = g.entity_evidence;
    let entityPick: string | null = null;
    let comparedName: string | null = careOfTarget(taxpayer, careOf) ?? (taxpayer || null);
    if (!entityId) {
      // A name that fits several entities is settled by whose land the
      // matched parcels are on (settleEntityByLand says when).
      const land = lines
        .filter((l) => l.lineType === "real_property" && l.parcelId)
        .map((l) => {
          const prop = propertyById.get(parcelById.get(l.parcelId)?.property_id ?? "");
          return { entityId: prop?.entity_id ?? null, propertyName: prop?.name ?? null };
        });
      const em = settleEntityByLand(matchEntity({ taxpayer_name: taxpayer, care_of: careOf || null }, entities), land, entities);
      entityId = em.entityId ?? "";
      entityEvidence = em.evidence;
      entityPick = em.pick ?? null;
      comparedName = em.comparedName ?? comparedName;
    }
    // A total the reader did not find stays blank and is required: filled
    // in from the lines it would always "reconcile" with nothing checked.
    const totalRaw = x.total_tax === null || x.total_tax === undefined ? g.total_tax : Number(x.total_tax);
    return {
      localId: crypto.randomUUID(),
      fileLocalId,
      pages: g.pages,
      status: "review",
      error: null,
      unsure: rawUnsure.filter((k) => HEADER_UNSURE_FIELDS.includes(k)),
      partsUnsure,
      open: false,
      county,
      state,
      authority: str(x.authority_name),
      account: str(x.billing_key) || (g.billing_key ?? ""),
      accountKind: str(x.billing_kind) || g.billing_kind || "other",
      taxpayer,
      careOf,
      taxYear: year,
      total: totalRaw === null || totalRaw === undefined ? "" : String(totalRaw),
      dueDate: dates.due_date,
      delinquentDate: dates.delinquent_date,
      readDueDate,
      readDelinquentDate,
      datesEdited: false,
      datesNote: dates.note,
      notes: "",
      label: labelForAccount(labelsRef.current, { county, account_number: str(x.billing_key) || (g.billing_key ?? "") }) ?? "",
      entityId,
      entityEvidence,
      entityPick,
      comparedName,
      lines,
      rememberDates: false,
    };
  }

  // The dates follow the tax year until the user types one by hand.
  function changeTaxYear(s: StatementDraft, value: string) {
    const taxYear = Number(value) || 0;
    if (s.datesEdited) {
      patchStatement(s.localId, { taxYear });
      return;
    }
    const d = draftDates(taxYear, { due_date: s.readDueDate, delinquent_date: s.readDelinquentDate }, s.county, s.state, countyDefaults);
    patchStatement(s.localId, { taxYear, dueDate: d.due_date, delinquentDate: d.delinquent_date, datesNote: d.note });
  }

  // ---- the live county lookup tier (migration 0042)
  // After the local identifier store comes up empty for a real-property
  // line, ask the county's GIS for the printed numbers (one request per
  // statement) and match what it answers by parcel number, then by
  // overlap. Answers are cached per session by county + kind + value; a
  // county with no registered service or no mapped identifier fields is
  // remembered so it is never asked twice. Failures leave the line
  // unmatched with a note; the Property Taxes page retries later.
  const countyCache = useRef(new Map<string, CountyLookupHit[]>());
  const countyUnavailable = useRef(new Map<string, string | null>()); // county key -> note (null = no service, silent)

  function needsLookup(l: LineDraft): boolean {
    return l.lineType === "real_property" && l.mode === "unmatched" && l.candidates.length === 0 && l.identifiers.some((i) => i.kind !== "other");
  }

  async function lookupCounty(sid: string, county: string, state: string, lines: LineDraft[]) {
    const c = county.trim();
    const st = state.trim().toUpperCase() || "AL";
    const todo = lines.filter(needsLookup);
    if (todo.length === 0) return;
    if (!c) {
      for (const l of todo) patchLine(sid, l.localId, { countyDone: true });
      return;
    }
    const countyKey = `${c}|${st}`.toLowerCase();
    if (countyUnavailable.current.has(countyKey)) {
      const note = countyUnavailable.current.get(countyKey) ?? null;
      for (const l of todo) patchLine(sid, l.localId, { countyDone: true, countyNote: note });
      return;
    }
    const cacheKey = (i: PrintedIdentifier) => `${countyKey}|${i.kind}|${i.normalized}`;
    const uncached = todo.filter((l) => l.identifiers.some((i) => i.kind !== "other" && !countyCache.current.has(cacheKey(i))));
    let failure: string | null = null;
    if (uncached.length > 0) {
      const res = await countyLookup({ county: c, state: st, lines: uncached.map((l) => ({ key: l.localId, identifiers: l.identifiers })) });
      if (res.error) {
        failure = `County GIS lookup unavailable (${res.error}). The line stays unmatched; it is tried again on the Property Taxes page.`;
      } else if (res.reason === "no_service") {
        countyUnavailable.current.set(countyKey, null);
      } else if (res.reason === "no_mapping") {
        // Setting this up is platform administrator work, so the note says
        // what to do here and who to ask, not where to click.
        const note = `${res.service?.display_name ?? "This county's records"} cannot be searched by the numbers printed on a bill yet, so the county could not be asked for these numbers. Pick the parcel by hand or leave the line unmatched. To have that set up, use Contact support under the ? button.`;
        countyUnavailable.current.set(countyKey, note);
      } else {
        const byKey = new Map(res.results.map((r) => [r.key, r.hits]));
        for (const l of uncached) {
          const hits = byKey.get(l.localId) ?? [];
          for (const i of l.identifiers) {
            if (i.kind === "other") continue;
            countyCache.current.set(cacheKey(i), hits.filter((h) => h.kind === i.kind && normalizeIdentifier(h.value) === i.normalized));
          }
        }
      }
    }
    // The answer lands only on a line the user has not touched since it
    // was asked: still unmatched, same numbers. A hand pick, a Create,
    // or an identifier edit made while the county was answering wins.
    const idKey = (x: LineDraft) => x.identifiers.map((i) => `${i.kind}|${i.normalized}`).join(",");
    for (const l of todo) {
      const untouched = (cur: LineDraft) => cur.mode === "unmatched" && idKey(cur) === idKey(l);
      if (failure || countyUnavailable.current.has(countyKey)) {
        patchLine(sid, l.localId, { countyDone: true, countyNote: failure ?? countyUnavailable.current.get(countyKey) ?? null }, untouched);
        continue;
      }
      const hits = l.identifiers.flatMap((i) => (i.kind === "other" ? [] : (countyCache.current.get(cacheKey(i)) ?? [])));
      const m = matchLineViaCounty({ line_type: l.lineType }, hits, parcelList, c);
      patchLine(sid, l.localId, {
        countyDone: true,
        countyNote: null,
        countyImports: m.notInAccount,
        ...(m.parcelId
          ? {
              mode: "matched",
              parcelId: m.parcelId,
              matchSource: m.source,
              evidence: m.evidence,
              candidates: m.candidates,
              county: m.serviceId ? { serviceId: m.serviceId, serviceLabel: m.serviceLabel ?? "county GIS", identifiers: m.learn, attributes: m.attributes } : null,
            }
          : { candidates: m.candidates }),
      }, untouched);
    }
  }

  // ---- derived per statement
  function recon(s: StatementDraft) {
    return reconcile(
      s.lines.map((l) => money(l.tax)),
      money(s.total)
    );
  }
  // How many fields the reader said it was unsure of, header and lines.
  function unsureCount(s: StatementDraft): number {
    return s.unsure.length + s.partsUnsure.length + s.lines.reduce((a, l) => a + l.unsure.length, 0);
  }
  // The unsure marks that keep a statement out of "Confirm all ready":
  // the ones on a field that decides money, dates, the tax year, or
  // which parcel a line belongs to. Nearly every bill carries a mark on
  // something descriptive (a blank acres box, a clipped legal
  // description, the mailing name); those still show their amber ring
  // and count in the "N unsure" chip, but holding every statement back
  // for them would make the button useless, and a person clicking
  // through twenty statements one at a time reads each less carefully.
  function unsureThatMatters(s: StatementDraft): number {
    const header = s.unsure.filter((k) => !DESCRIPTIVE_HEADER_FIELDS.includes(k)).length;
    const perLine = (fields: string[]) => fields.filter((k) => !DESCRIPTIVE_LINE_FIELDS.includes(k)).length;
    return header + perLine(s.partsUnsure) + s.lines.reduce((a, l) => a + perLine(l.unsure), 0);
  }
  // What a statement still needs. "blocking" stops it from being saved at
  // all. "review" does not, but keeps it out of "Confirm all ready": it
  // has to be opened and confirmed on its own, with the marked fields in
  // front of the user (every reading is reviewed where the reader was
  // unsure).
  function attention(s: StatementDraft): { blocking: string[]; review: string[] } {
    const blocking: string[] = [];
    const review: string[] = [];
    if (!s.county.trim()) blocking.push("county");
    if (!plausibleTaxYear(s.taxYear)) blocking.push("tax year");
    if (money(s.total) === null) blocking.push("total");
    else if (!recon(s).reconciled) review.push("lines do not reconcile");
    // A blank tax is not $0.00: it would count the parcel as billed.
    if (s.lines.some((l) => money(l.tax) === null)) blocking.push("tax on every line");
    if (plausibleTaxYear(s.taxYear) && statementDateProblem(s.taxYear, s.dueDate, s.delinquentDate)) blocking.push("check the dates");
    else if (s.datesNote) review.push("check the dates");
    if (s.lines.some((l) => l.lineType === "real_property" && l.mode === "unmatched" && l.candidates.length > 1)) blocking.push("pick a parcel");
    if (s.lines.some((l) => l.mode === "create" && (!l.newParcelNumber.trim() || !l.newParcelPropertyId))) blocking.push("new parcel details");
    if (s.entityPick && !s.entityId) review.push("pick an entity");
    if (unsureThatMatters(s) > 0) review.push("look at the unsure fields");
    return { blocking, review };
  }
  function needsAttention(s: StatementDraft): string[] {
    const a = attention(s);
    return [...a.blocking, ...a.review];
  }

  // ---- confirm = save
  async function confirmStatement(s: StatementDraft): Promise<void> {
    // Never saved with something required missing or dates that disagree
    // with the tax year, whichever button asked.
    const blocking = attention(s).blocking;
    const total = money(s.total);
    if (blocking.length > 0 || total === null) {
      patchStatement(s.localId, { status: "review", error: `Not saved. This statement still needs: ${blocking.join(", ") || "total"}.` });
      return;
    }
    patchStatement(s.localId, { status: "saving", error: null });
    const county = s.county.trim() || null;
    const state = s.state.trim().toUpperCase() || null;
    const account = s.account.trim() || null;
    const r = recon(s);
    const lineSum = r.lineTotal;

    // Duplicate guard: same county, state, account, year already on file.
    if (account && county) {
      let q = supabase
        .from("tax_statements")
        .select("id")
        .eq("organization_id", orgId)
        .eq("county", county)
        .eq("account_number", account)
        .eq("tax_year", s.taxYear);
      q = state ? q.eq("state", state) : q.is("state", null);
      const { data: dup } = await q.limit(1);
      if ((dup ?? []).length > 0) {
        patchStatement(s.localId, {
          status: "skipped",
          error: `A ${s.taxYear} statement for ${county} County account ${account} is already on file, so this one was not saved. To use this one instead, open the one on file and delete it, then come back and choose Review it again.`,
          onFileStatementId: dup![0].id as string,
        });
        return;
      }
    }

    // New parcels first (create mode), so the lines can point at them.
    // A parcel is created ONCE: if the same county and number is already
    // on file, or this session already created it (a save that failed
    // further down and is being confirmed again), that parcel is used.
    const newParcelIds = new Map<string, string>(); // line -> parcel
    const reusedParcel = new Set<string>(); // lines pointed at a parcel already on file
    for (const l of s.lines) {
      if (l.mode !== "create") continue;
      if (!l.newParcelNumber.trim() || !l.newParcelPropertyId) {
        patchStatement(s.localId, { status: "review", error: "Give each new parcel a number and a property." });
        return;
      }
      const number = l.newParcelNumber.trim();
      const parcelCounty = l.newParcelCounty.trim() || null;
      const key = parcelKey(parcelCounty, number);
      const existingId =
        createdParcels.current.get(key) ??
        parcelList.find((p) => parcelKey(p.county, p.parcel_number) === key)?.id ??
        null;
      if (existingId) {
        newParcelIds.set(l.localId, existingId);
        if (!createdParcels.current.has(key)) reusedParcel.add(l.localId);
        continue;
      }
      const { data, error } = await supabase
        .from("parcels")
        .insert({
          organization_id: orgId,
          property_id: l.newParcelPropertyId,
          parcel_number: number,
          county: parcelCounty,
        })
        .select("id")
        .single();
      if (error || !data) {
        patchStatement(s.localId, { status: "review", error: friendlyDbError(error, "Could not create the parcel. Nothing was saved; please try again.") });
        return;
      }
      newParcelIds.set(l.localId, data.id as string);
      createdParcels.current.set(key, data.id as string);
      const prop = properties.find((p) => p.id === l.newParcelPropertyId);
      setParcelList((list) => [
        ...list,
        { id: data.id as string, parcel_number: number, county: parcelCounty, property_id: l.newParcelPropertyId, property_name: prop?.name ?? null },
      ]);
    }

    const entity = s.entityId ? (entityById.get(s.entityId) ?? null) : null;
    const { data: statement, error: stErr } = await supabase
      .from("tax_statements")
      .insert({
        organization_id: orgId,
        tax_year: s.taxYear,
        county,
        state,
        authority_name: s.authority.trim() || null,
        account_number: account,
        account_kind: account ? (s.accountKind || "other") : null,
        taxpayer_name_printed: s.taxpayer.trim() || null,
        care_of_printed: s.careOf.trim() || null,
        amount_due: total,
        line_total: lineSum,
        reconciled: r.reconciled,
        due_date: s.dueDate || null,
        delinquent_date: s.delinquentDate || null,
        notes: s.notes.trim() || null,
        label: s.label.trim() || null,
        entity_id: entity?.id ?? null,
        entity_evidence: entity ? s.entityEvidence : null,
        // Which pages of the file are this statement (migration 0057), so
        // the courthouse packet can pull this bill out of a many-bill scan.
        source_pages: s.pages.length > 0 ? s.pages : null,
      })
      .select("id")
      .single();
    if (stErr || !statement) {
      patchStatement(s.localId, {
        status: "review",
        error:
          stErr?.code === "23505" || /duplicate/i.test(stErr?.message ?? "")
            ? `A ${s.taxYear} statement for this account is already on file.`
            : friendlyDbError(stErr, "Could not save the statement. Nothing was saved; please try again."),
      });
      return;
    }
    const statementId = statement.id as string;
    const rollback = async () => {
      await supabase.from("tax_statements").delete().eq("id", statementId);
    };

    // The source file, attached as the statement's document.
    const job = files.find((f) => f.localId === s.fileLocalId);
    if (job?.storagePath) {
      const title = `${county ?? "County"} County property tax ${s.taxYear}${account ? ` (${account})` : ""}`;
      const { data: doc, error: docErr } = await supabase
        .from("documents")
        .insert({
          organization_id: orgId,
          entity_type: "tax_statement",
          entity_id: statementId,
          file_name: job.file.name,
          storage_path: job.storagePath,
          content_type: job.file.type || null,
          size_bytes: job.file.size,
          doc_type: "tax_statement",
          title,
          title_reviewed: true,
        })
        .select("id")
        .single();
      if (docErr || !doc) {
        await rollback();
        patchStatement(s.localId, { status: "review", error: friendlyDbError(docErr, "Could not attach the statement file, so the statement was not saved. Please try again.") });
        return;
      }
      const { error: linkErr } = await supabase.from("tax_statements").update({ source_document_id: doc.id }).eq("id", statementId);
      // Not worth undoing the save over: the file is still attached to
      // the statement as a document, only the "open the uploaded
      // statement" shortcut is missing.
      if (linkErr) patchStatement(s.localId, { error: "Saved. The shortcut to the uploaded file could not be set; the file is still listed under the statement's documents." });
    }

    // Lines. A parcel printed twice on one statement (regular tax plus
    // an additional bill) becomes one line with the summed tax, since a
    // parcel carries one line per tax year.
    const createEvidence = (l: LineDraft) =>
      reusedParcel.has(l.localId) ? "Matched by hand to a parcel already on file with this number" : "Parcel created from this statement";
    const rawLineRows = s.lines.map((l, i) => {
      const parcelId = l.mode === "create" ? (newParcelIds.get(l.localId) ?? null) : l.mode === "matched" && l.parcelId ? l.parcelId : null;
      const isPP = l.lineType === "personal_property";
      const matchSource = isPP || !parcelId ? null : l.mode === "create" ? "manual" : (l.matchSource ?? "manual");
      return {
        organization_id: orgId,
        tax_statement_id: statementId,
        line_no: i + 1,
        tax_year: s.taxYear,
        line_type: l.lineType,
        identifiers: l.identifiers,
        appraised_value: money(l.appraised),
        assessed_value: money(l.assessed),
        tax_due: money(l.tax) ?? 0,
        exemptions: l.exemptions.trim() || null,
        legal_description: l.legal.trim() || null,
        property_address: l.address.trim() || null,
        acres: money(l.acres),
        ...(l.values && hasAnyValue(l.values) ? { ...l.values, values_read_at: new Date().toISOString() } : {}),
        parcel_id: isPP ? null : parcelId,
        match_source: matchSource,
        match_evidence: isPP || !parcelId ? null : l.mode === "create" ? createEvidence(l) : l.evidence,
        confirmed: true,
      };
    });
    const { rows: lineRows, sourceIndex } = mergeSameParcelLines(rawLineRows);
    if (lineRows.length > 0) {
      const { data: inserted, error: lnErr } = await supabase.from("tax_statement_lines").insert(lineRows).select("id, line_no, parcel_id");
      if (lnErr || !inserted) {
        await rollback();
        let msg = friendlyDbError(lnErr, "Could not save the lines, so the statement was not saved. Please try again.");
        if (lnErr?.code === "23505" || /duplicate/i.test(lnErr?.message ?? "")) {
          const dupLine = s.lines.find((l) => l.parcelId && l.mode === "matched");
          const pn = dupLine ? (parcelById.get(dupLine.parcelId)?.parcel_number ?? "") : "";
          msg = `Parcel ${pn} already has a ${s.taxYear} line on another statement. Open the Property Taxes page to see it.`;
        }
        patchStatement(s.localId, { status: "review", error: msg });
        return;
      }
      // Learning: every identifier printed on a matched line saves onto its parcel.
      let learnedStore = stored;
      for (const row of inserted) {
        const l = s.lines[sourceIndex.get(row.line_no as number) ?? (row.line_no as number) - 1];
        const parcelId = row.parcel_id as string | null;
        if (!l || !parcelId) continue;
        const err = await confirmLineParcel(supabase, {
          orgId,
          lineId: row.id as string,
          parcelId,
          identifiers: l.identifiers,
          source: l.mode === "create" ? "manual" : (l.matchSource ?? "manual"),
          evidence: l.mode === "create" ? createEvidence(l) : l.evidence,
          stored: learnedStore,
          learn: l.matchSource === "manual" ? l.learnPrinted : true,
          // The county's record belongs to the parcel it resolved, never
          // to a parcel created or hand-picked instead.
          county: l.mode === "matched" && l.matchSource !== "manual" ? l.county : null,
        });
        if (err) {
          patchStatement(s.localId, { error: "Saved. The printed numbers could not be remembered on the parcel, so next year's statement may need to be matched by hand again." });
        }
        if (l.matchSource !== "manual" || l.learnPrinted) {
          learnedStore = [
            ...learnedStore,
            ...l.identifiers.map((i) => ({ parcel_id: parcelId, kind: i.kind, value: i.value, normalized: i.normalized })),
          ];
        }
      }
      setStored(learnedStore);
    }

    // Entity learning: account registry and the printed spelling.
    if (entity) {
      const err = await confirmStatementEntity(supabase, {
        orgId,
        statementId,
        entity,
        evidence: s.entityEvidence,
        county,
        state,
        accountNumber: account,
        comparedName: s.comparedName,
      });
      if (err) patchStatement(s.localId, { error: "Saved. The account could not be registered to the entity, so next year's statement may need the entity picked again." });
    }

    // County dates, when asked.
    if (s.rememberDates && county && s.dueDate && s.delinquentDate) {
      const due = s.dueDate.split("-").map(Number);
      const del = s.delinquentDate.split("-").map(Number);
      const { error: datesErr } = await supabase.from("county_tax_defaults").upsert(
        {
          organization_id: orgId,
          county,
          state: state ?? "",
          due_month: due[1],
          due_day: due[2],
          delinquent_month: del[1],
          delinquent_day: del[2],
        },
        { onConflict: "organization_id,county,state" }
      );
      if (datesErr) patchStatement(s.localId, { error: `Saved. The dates could not be remembered for ${county} County, so they were not changed for next time.` });
    }

    // What the bill covers is one label per account: the other years of
    // this account take it too, and the next statement read in this
    // session starts with it.
    const label = s.label.trim();
    if (label && account && county) {
      const { data: same } = await supabase.from("tax_statements").select("id, county, account_number, label").eq("organization_id", orgId).ilike("county", county);
      const ids = statementsToRelabel((same ?? []) as Array<{ id: string; county: string | null; account_number: string | null; label: string | null }>, { id: statementId, county, account_number: account }, label);
      if (ids.length > 0) {
        const { error: labelErr } = await supabase.from("tax_statements").update({ label }).in("id", ids);
        if (labelErr) patchStatement(s.localId, { error: "Saved. The label could not be copied to this account's other years; set it on the Property Taxes page." });
      }
      labelsRef.current = [...labelsRef.current, { county, account_number: account, tax_year: s.taxYear, label }];
    }
    patchStatement(s.localId, { status: "saved", open: false });
  }

  async function confirmAllReconciled() {
    setConfirmingAll(true);
    for (const s of statements) {
      if (s.status !== "review") continue;
      if (needsAttention(s).length > 0) continue;
      // eslint-disable-next-line no-await-in-loop
      await confirmStatement(s);
    }
    setConfirmingAll(false);
  }

  // Re-run the line match when the user edits identifiers or the parcel list grows.
  function rematch(sid: string, l: LineDraft) {
    const county = statements.find((x) => x.localId === sid)?.county ?? null;
    const m = matchLine({ line_type: l.lineType, identifiers: l.identifiers }, stored, parcelList, county);
    const next: LineDraft = {
      ...l,
      mode: m.parcelId ? "matched" : "unmatched",
      parcelId: m.parcelId ?? "",
      matchSource: m.parcelId ? "identifier" : null,
      evidence: m.evidence,
      candidates: m.candidates,
      county: null,
      countyImports: [],
      countyNote: null,
      countyDone: false,
    };
    patchLine(sid, l.localId, next);
    if (!m.parcelId) {
      const s = statements.find((x) => x.localId === sid);
      if (s) void lookupCounty(sid, s.county, s.state, [next]);
    }
  }

  const isUnsure = (s: StatementDraft, key: string) => s.unsure.includes(key);
  const ring = (s: StatementDraft, key: string) => (isUnsure(s, key) ? unsureRing : "");
  const reviewable = statements.filter((s) => s.status === "review");
  const readyCount = reviewable.filter((s) => needsAttention(s).length === 0).length;
  const savedCount = statements.filter((s) => s.status === "saved").length;
  const busy = files.some((f) => f.status === "segmenting" || f.status === "reading");

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-6">
      <div>
        <Link href="/taxes" className="text-sm text-gray-500 hover:underline">
          Property Taxes
        </Link>
        <h1 className="text-2xl font-semibold text-gray-900">Upload tax statements</h1>
        <p className="text-sm text-gray-600">
          Drop the county&apos;s PDFs or photos. One file can hold many statements and one statement can run many pages; the reader
          finds each statement, reads every parcel line on it, and matches the numbers it prints to your parcels. Nothing is saved
          until you confirm.
        </p>
      </div>

      <div
        className="rounded-xl border-2 border-dashed border-gray-300 bg-white p-6 text-center"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handleFiles(e.dataTransfer.files);
        }}
      >
        <p className="text-sm text-gray-700">Drop PDFs or photos here, or</p>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="mt-2 rounded-lg bg-kelly-500 px-4 py-2 text-sm font-semibold text-white hover:bg-kelly-600"
        >
          Choose files
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />
        <p className="mt-2 text-xs text-gray-500">Handwritten notes on the pages are ignored; only printed text is read.</p>
      </div>

      {files.length > 0 ? (
        <ul className="space-y-1 text-xs text-gray-600">
          {files.map((f) => (
            <li key={f.localId} className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-1.5">
              <span className="font-medium text-gray-800">{f.file.name}</span>
              {f.status === "segmenting" || f.status === "reading" ? (
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-kelly-500" />
                  {f.progress}
                </span>
              ) : f.status === "error" ? (
                <span className="text-red-600">{f.error}</span>
              ) : (
                <span>{statements.filter((s) => s.fileLocalId === f.localId).length} statement(s) read</span>
              )}
              {f.skippedPages.length > 0 ? (
                <span className="basis-full font-medium text-amber-900">{pagesNotReadText(f.skippedPages)}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {statements.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3">
          <p className="text-sm text-gray-700">
            {statements.length} statement{statements.length === 1 ? "" : "s"}: {readyCount} ready, {reviewable.length - readyCount} need
            attention, {savedCount} saved.
          </p>
          <button
            type="button"
            onClick={confirmAllReconciled}
            disabled={confirmingAll || busy || readyCount === 0}
            className="ml-auto rounded-lg bg-kelly-500 px-4 py-2 text-sm font-semibold text-white hover:bg-kelly-600 disabled:opacity-50"
          >
            {confirmingAll ? "Saving..." : `Confirm all ready (${readyCount})`}
          </button>
        </div>
      ) : null}

      <ul className="space-y-3">
        {statements.map((s) => {
          const r = recon(s);
          const attn = attention(s);
          const issues = [...attn.blocking, ...attn.review];
          const unsure = unsureCount(s);
          const dateProblem = plausibleTaxYear(s.taxYear) ? statementDateProblem(s.taxYear, s.dueDate, s.delinquentDate) : null;
          // Lines matched to the same parcel are saved as ONE line with
          // the tax added together (a parcel carries one line a year):
          // shown here, never done silently.
          const linesByParcel = new Map<string, number[]>();
          s.lines.forEach((l, i) => {
            if (l.lineType !== "real_property" || l.mode !== "matched" || !l.parcelId) return;
            linesByParcel.set(l.parcelId, [...(linesByParcel.get(l.parcelId) ?? []), i]);
          });
          const combinedCount = [...linesByParcel.values()].filter((ix) => ix.length > 1).reduce((a, ix) => a + ix.length, 0);
          const combinedNote = (l: LineDraft): string | null => {
            const ix = l.mode === "matched" && l.parcelId ? (linesByParcel.get(l.parcelId) ?? []) : [];
            if (ix.length < 2) return null;
            const sum = ix.reduce((a, i) => a + (money(s.lines[i].tax) ?? 0), 0);
            const nums = ix.map((i) => String(i + 1));
            const list = nums.length > 2 ? `${nums.slice(0, -1).join(", ")}, and ${nums[nums.length - 1]}` : nums.join(" and ");
            return `${ix.length} lines combined: lines ${list} match this parcel and will be saved as one line of ${formatDollars(sum)}.`;
          };
          const entity = s.entityId ? entityById.get(s.entityId) : null;
          // A property on the bill assigned to another entity than the one
          // picked: the 2026 Edgehill bill came in under Martin Trusts this
          // way (the account was registered to the trusts).
          const entityConflicts = entityMismatches(
            s.entityId || null,
            statementLand(
              s.lines.map((l, i) => ({ parcel_id: l.mode === "matched" && l.parcelId ? l.parcelId : null, line_type: l.lineType, line_no: i + 1 })),
              parcelById,
              propertyById
            )
          );
          // Every line is personal property: business contents or
          // equipment, taxed to the owner with no parcel to match.
          const personal = isPersonalPropertyStatement(s.lines.map((l) => ({ line_type: l.lineType })));
          const border =
            s.status === "saved" ? "border-kelly-200" : s.status === "skipped" ? "border-gray-200" : issues.length ? "border-amber-300" : "border-gray-200";
          return (
            <li key={s.localId} className={`rounded-xl border bg-white ${border}`}>
              <button
                type="button"
                onClick={() => patchStatement(s.localId, { open: !s.open })}
                className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left"
              >
                <span className="text-sm font-semibold text-gray-900">
                  {s.county || "Unknown"} County {s.taxYear || "(tax year not read)"}
                  {s.account ? <span className="font-normal text-gray-500"> · {IDENTIFIER_KIND_LABELS[(s.accountKind as IdentifierKind) ?? "other"] ?? "Number"} {s.account}</span> : null}
                </span>
                <span className="text-xs text-gray-600">{s.taxpayer || "No taxpayer read"}</span>
                {personal ? <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">Personal property</span> : null}
                {s.label.trim() ? <span className="text-xs text-gray-700">{s.label.trim()}</span> : null}
                {entity ? (
                  <span className="rounded-full bg-kelly-50 px-2 py-0.5 text-xs font-medium text-pine-900">{entity.name}</span>
                ) : (
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">No entity</span>
                )}
                <span className="ml-auto text-sm font-medium tabular-nums text-gray-900">{money(s.total) !== null ? formatDollars(money(s.total)!) : "no total"}</span>
                <span className="text-xs text-gray-500">
                  {s.lines.length} line{s.lines.length === 1 ? "" : "s"} · pages {s.pages.length ? `${s.pages[0]}${s.pages.length > 1 ? `-${s.pages[s.pages.length - 1]}` : ""}` : "?"}
                </span>
                {s.status === "saved" ? (
                  <span className="rounded-full bg-kelly-50 px-2 py-0.5 text-xs font-medium text-pine-900">Saved</span>
                ) : s.status === "skipped" ? (
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">Skipped</span>
                ) : r.reconciled ? (
                  <span className="rounded-full bg-kelly-50 px-2 py-0.5 text-xs font-medium text-pine-900">Reconciles</span>
                ) : (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">
                    {r.gap === null ? "No total to check" : `Lines sum to ${formatDollars(r.lineTotal)}, statement says ${formatDollars(money(s.total)!)} (gap ${formatDollars(r.gap)})`}
                  </span>
                )}
                {s.status === "review" && unsure > 0 ? (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">{unsure} unsure</span>
                ) : null}
                {s.status === "review" && combinedCount > 0 ? (
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">{combinedCount} lines combined</span>
                ) : null}
                {s.status === "review" && issues.length ? (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-900">Needs: {issues.join(", ")}</span>
                ) : s.status === "review" ? (
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">Ready</span>
                ) : null}
              </button>
              {s.error ? (
                <p className={`px-4 pb-2 text-xs ${s.onFileStatementId ? "text-amber-900" : "text-red-600"}`}>
                  {s.error}
                  {s.onFileStatementId ? (
                    <>
                      {" "}
                      <Link
                        href={`/taxes?year=${s.taxYear}&statement=${s.onFileStatementId}`}
                        target="_blank"
                        className="font-medium text-kelly-700 hover:underline"
                      >
                        Open the one on file
                      </Link>
                      {" · "}
                      <button
                        type="button"
                        onClick={() => patchStatement(s.localId, { status: "review", error: null, onFileStatementId: null, open: true })}
                        className="font-medium text-kelly-700 hover:underline"
                      >
                        Review it again
                      </button>
                    </>
                  ) : null}
                </p>
              ) : null}

              {s.open && s.status !== "saved" && s.status !== "skipped" ? (
                <div className="space-y-4 border-t border-gray-100 px-4 py-4">
                  {unsure > 0 ? (
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      {s.partsUnsure.length > 0
                        ? `The reader was unsure about ${s.partsUnsure.map(lineFieldLabel).join(", ")} on a line it could not point to. Check every line against the bill, along with the fields outlined in amber.`
                        : "The reader was not sure of the fields outlined in amber. Check them against the bill before confirming."}
                    </p>
                  ) : null}
                  {personal ? (
                    <p className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700">
                      <span className="font-semibold text-gray-900">Personal property bill.</span> It taxes business contents or equipment, not land, so there is no
                      parcel to match. It is filed under {entity ? entity.name : "the entity you pick below"} and followed from year to year under Personal property on
                      the Property Taxes page. Say what it covers so it is easy to recognize.
                    </p>
                  ) : null}
                  {/* Header */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Field label="County">
                      <input value={s.county} onChange={(e) => patchStatement(s.localId, { county: e.target.value })} className={inputClass + ring(s, "county")} />
                    </Field>
                    <Field label="State">
                      <input value={s.state} onChange={(e) => patchStatement(s.localId, { state: e.target.value.toUpperCase() })} className={inputClass + ring(s, "state")} />
                    </Field>
                    <Field label="Tax year">
                      {/* Blank when the reader found none; the dates follow it. */}
                      <input type="number" value={s.taxYear || ""} onChange={(e) => changeTaxYear(s, e.target.value)} placeholder="Year on the bill" className={inputClass + ring(s, "tax_year")} />
                    </Field>
                    <Field label="Taxing authority">
                      <input value={s.authority} onChange={(e) => patchStatement(s.localId, { authority: e.target.value })} className={inputClass + ring(s, "authority_name")} />
                    </Field>
                    <Field label="Billing number (as printed)">
                      <div className="flex gap-1">
                        <select value={s.accountKind} onChange={(e) => patchStatement(s.localId, { accountKind: e.target.value })} className={"rounded-lg border border-gray-300 px-2 py-2 text-xs" + ring(s, "billing_kind")}>
                          {(["account_number", "receipt_number", "key_number", "bill_number", "parcel_number", "other"] as const).map((k) => (
                            <option key={k} value={k}>{IDENTIFIER_KIND_LABELS[k]}</option>
                          ))}
                        </select>
                        <input value={s.account} onChange={(e) => patchStatement(s.localId, { account: e.target.value })} className={inputClass + ring(s, "billing_key")} />
                      </div>
                    </Field>
                    <Field label="Total tax">
                      <input value={s.total} onChange={(e) => patchStatement(s.localId, { total: e.target.value })} className={inputClass + ring(s, "total_tax")} />
                    </Field>
                    <Field label="Taxpayer (as printed)">
                      <input value={s.taxpayer} onChange={(e) => patchStatement(s.localId, { taxpayer: e.target.value })} className={inputClass + ring(s, "taxpayer_name")} />
                    </Field>
                    <Field label="C/O">
                      <input value={s.careOf} onChange={(e) => patchStatement(s.localId, { careOf: e.target.value })} className={inputClass + ring(s, "care_of")} />
                    </Field>
                    <Field label="Entity">
                      <select
                        value={s.entityId}
                        onChange={(e) => {
                          const id = e.target.value;
                          const ent = id ? entityById.get(id) : null;
                          patchStatement(s.localId, {
                            entityId: id,
                            entityEvidence: ent ? `Chosen by hand for "${s.comparedName ?? s.taxpayer}"` : null,
                          });
                        }}
                        className={inputClass + (s.entityPick && !s.entityId ? unsureRing : "")}
                      >
                        <option value="">No entity</option>
                        {entities.map((e) => (
                          <option key={e.id} value={e.id}>{e.name}</option>
                        ))}
                      </select>
                      {s.entityEvidence && s.entityId ? <p className="mt-1 text-xs text-gray-600">{s.entityEvidence}</p> : null}
                      {s.entityPick && !s.entityId ? <p className="mt-1 text-xs text-amber-900">{s.entityPick}</p> : null}
                      {entityConflicts.length > 0 ? (
                        <p className="mt-1 text-xs font-medium text-amber-900">
                          {entityConflicts.map((g) => `${g.propertyName} is under ${(g.entityId && entityById.get(g.entityId)?.name) || "another entity"}`).join("; ")}.
                          Check that this bill belongs to {entity?.name ?? "the entity picked"}.
                        </p>
                      ) : null}
                    </Field>
                    <Field label="Due date">
                      <input
                        type="date"
                        value={s.dueDate}
                        onChange={(e) => patchStatement(s.localId, { dueDate: e.target.value, datesEdited: true, datesNote: null })}
                        className={inputClass + ring(s, "due_date") + (dateProblem || s.datesNote ? unsureRing : "")}
                      />
                    </Field>
                    <Field label="Delinquent date (the first late day)">
                      <input
                        type="date"
                        value={s.delinquentDate}
                        onChange={(e) => patchStatement(s.localId, { delinquentDate: e.target.value, datesEdited: true, datesNote: null })}
                        className={inputClass + ring(s, "delinquent_date") + (dateProblem || s.datesNote ? unsureRing : "")}
                      />
                    </Field>
                    <Field label="Notes">
                      <input value={s.notes} onChange={(e) => patchStatement(s.localId, { notes: e.target.value })} className={inputClass} />
                    </Field>
                    <Field label={personal ? "What it covers" : "What it covers (optional)"}>
                      <input
                        value={s.label}
                        onChange={(e) => patchStatement(s.localId, { label: e.target.value })}
                        placeholder={personal ? "e.g. Contents within business" : "Your own name for this bill"}
                        maxLength={120}
                        className={inputClass}
                      />
                      <p className="mt-1 text-xs text-gray-500">Remembered for this account every year.</p>
                    </Field>
                  </div>
                  {dateProblem ? (
                    <p className="text-xs font-medium text-red-700">Check the dates. {dateProblem} The statement cannot be saved until they agree with the tax year.</p>
                  ) : s.datesNote ? (
                    <p className="text-xs text-amber-900">{s.datesNote}</p>
                  ) : null}
                  <label className="flex items-center gap-2 text-xs text-gray-700">
                    <input type="checkbox" checked={s.rememberDates} onChange={(e) => patchStatement(s.localId, { rememberDates: e.target.checked })} className="h-4 w-4 accent-kelly-500" />
                    Remember these due and delinquent dates for {s.county || "this county"}
                  </label>

                  {/* Lines */}
                  <div>
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-gray-800">{personal ? "Lines" : "Parcel lines"}</p>
                      <span className="text-xs text-gray-500">
                        Lines sum to {formatDollars(r.lineTotal)}
                        {r.gap !== null && !r.reconciled ? <span className="text-amber-800"> (gap {formatDollars(r.gap)} against the statement total)</span> : null}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          patchStatement(s.localId, {
                            lines: [
                              ...s.lines,
                              {
                                localId: crypto.randomUUID(),
                                lineType: "real_property",
                                identifiers: [],
                                appraised: "",
                                assessed: "",
                                tax: "",
                                exemptions: "",
                                legal: "",
                                address: "",
                                acres: "",
                                unsure: [],
                                mode: "unmatched",
                                parcelId: "",
                                matchSource: null,
                                evidence: null,
                                candidates: [],
                                county: null,
                                countyImports: [],
                                countyNote: null,
                                countyDone: true,
                                learnPrinted: true,
                                newParcelNumber: "",
                                newParcelCounty: s.county,
                                newParcelPropertyId: "",
                                legalOpen: false,
                              },
                            ],
                          })
                        }
                        className="ml-auto text-xs font-medium text-kelly-700 hover:underline"
                      >
                        + Add line
                      </button>
                    </div>
                    {s.lines.length === 0 ? <p className="text-xs text-gray-500">No parcel lines were read. Add them by hand.</p> : null}
                    <ul className="space-y-2">
                      {s.lines.map((l, i) => (
                        <LineCard
                          key={l.localId}
                          index={i}
                          line={l}
                          parcels={[...parcelList].sort((a, b) => {
                            // The statement's county first; the picker stays short to scan.
                            const sc = s.county.trim().toLowerCase();
                            const ac = (a.county ?? "").toLowerCase() === sc ? 0 : 1;
                            const bc = (b.county ?? "").toLowerCase() === sc ? 0 : 1;
                            return ac - bc || a.parcel_number.localeCompare(b.parcel_number);
                          })}
                          parcelById={parcelById}
                          properties={properties}
                          combinedNote={combinedNote(l)}
                          onChange={(patch) => patchLine(s.localId, l.localId, patch)}
                          onIdentifiersChanged={(ids) => rematch(s.localId, { ...l, identifiers: ids })}
                          onRemove={() => patchStatement(s.localId, { lines: s.lines.filter((x) => x.localId !== l.localId) })}
                        />
                      ))}
                    </ul>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => confirmStatement(s)}
                      disabled={s.status === "saving" || attn.blocking.length > 0}
                      className="rounded-lg bg-kelly-500 px-4 py-2 text-sm font-semibold text-white hover:bg-kelly-600 disabled:opacity-50"
                    >
                      {s.status === "saving" ? "Saving..." : "Confirm statement"}
                    </button>
                    {attn.blocking.length > 0 ? (
                      <span className="text-xs text-amber-900">Still needed before this can be saved: {attn.blocking.join(", ")}.</span>
                    ) : null}
                    {!r.reconciled && r.gap !== null ? (
                      <span className="text-xs text-amber-900">The gap is kept on the statement and shown on the Property Taxes page.</span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => patchStatement(s.localId, { status: "skipped", error: null, open: false })}
                      className="ml-auto text-xs font-medium text-gray-600 hover:underline"
                    >
                      Skip this statement
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {statements.length > 0 && reviewable.length === 0 && !busy ? (
        <p className="text-sm text-gray-700">
          All done.{" "}
          <Link href="/taxes" className="font-medium text-kelly-700 hover:underline">
            Open the Property Taxes page
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs font-medium text-gray-700">
      {label}
      <div className="mt-1 font-normal">{children}</div>
    </label>
  );
}

function LineCard({
  index,
  line,
  parcels,
  parcelById,
  properties,
  combinedNote,
  onChange,
  onIdentifiersChanged,
  onRemove,
}: {
  index: number;
  line: LineDraft;
  parcels: ParcelRef[];
  parcelById: Map<string, ParcelRef>;
  properties: Array<{ id: string; name: string }>;
  // Set when another line on the statement matches the same parcel.
  combinedNote: string | null;
  onChange: (patch: Partial<LineDraft>) => void;
  onIdentifiersChanged: (ids: PrintedIdentifier[]) => void;
  onRemove: () => void;
}) {
  const [addingId, setAddingId] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newValue, setNewValue] = useState("");
  const isPP = line.lineType === "personal_property";
  const matched = line.mode === "matched" && line.parcelId ? parcelById.get(line.parcelId) : null;
  const cardBorder = isPP ? "border-gray-200" : line.mode === "matched" ? "border-kelly-200" : line.mode === "create" ? "border-gray-300" : "border-amber-300";
  // The same amber ring the header fields get, for the fields on this
  // line the reader said it was unsure of; a blank tax is ringed too
  // (it is required, never saved as $0.00).
  const ring = (field: string) => (line.unsure.includes(field) ? unsureRing : "");
  const taxMissing = line.tax.trim() === "";

  function addIdentifier() {
    const id = printedIdentifier(newLabel, null, newValue);
    if (!id) return;
    const ids = [...line.identifiers, id];
    onChange({ identifiers: ids });
    onIdentifiersChanged(ids);
    setNewLabel("");
    setNewValue("");
    setAddingId(false);
  }

  return (
    <li className={`rounded-lg border ${cardBorder} p-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-gray-700">Line {index + 1}</span>
        <button
          type="button"
          onClick={() => onChange({ lineType: isPP ? "real_property" : "personal_property", mode: "unmatched", parcelId: "", matchSource: null, evidence: null })}
          className={"rounded-full px-2 py-0.5 text-xs font-medium " + (isPP ? "bg-gray-100 text-gray-700" : "bg-kelly-50 text-pine-900")}
          title="Tap to switch the line type"
        >
          {isPP ? "Personal property" : "Real property"}
        </button>
        {line.identifiers.map((id, i) => (
          <span key={i} className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs text-gray-800">
            <span className="text-gray-500">{id.label ?? IDENTIFIER_KIND_LABELS[id.kind]}:</span> {id.value}
            <button
              type="button"
              aria-label="Remove identifier"
              onClick={() => {
                const ids = line.identifiers.filter((_, j) => j !== i);
                onChange({ identifiers: ids });
                onIdentifiersChanged(ids);
              }}
              className="text-gray-400 hover:text-red-600"
            >
              x
            </button>
          </span>
        ))}
        {addingId ? (
          <span className="flex items-center gap-1">
            <input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="Label" className="w-24 rounded border border-gray-300 px-1.5 py-0.5 text-xs" />
            <input
              value={newValue}
              onChange={(e) => setNewValue(e.target.value)}
              placeholder="Number as printed"
              className="w-36 rounded border border-gray-300 px-1.5 py-0.5 text-xs"
              onKeyDown={(e) => {
                if (e.key === "Enter") addIdentifier();
                if (e.key === "Escape") setAddingId(false);
              }}
            />
            <button type="button" onClick={addIdentifier} className="text-xs font-medium text-kelly-700 hover:underline">Add</button>
          </span>
        ) : (
          <button type="button" onClick={() => setAddingId(true)} className="text-xs font-medium text-kelly-700 hover:underline">+ number</button>
        )}
        <button type="button" onClick={onRemove} className="ml-auto text-xs text-gray-500 hover:text-red-600">Remove line</button>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <label className="text-[11px] text-gray-600">
          Appraised
          <input value={line.appraised} onChange={(e) => onChange({ appraised: e.target.value })} className={smallInput + ring("appraised_value")} />
        </label>
        <label className="text-[11px] text-gray-600">
          Assessed
          <input value={line.assessed} onChange={(e) => onChange({ assessed: e.target.value })} className={smallInput + ring("assessed_value")} />
        </label>
        <label className="text-[11px] text-gray-600">
          Tax due
          <input value={line.tax} onChange={(e) => onChange({ tax: e.target.value })} className={smallInput + (taxMissing ? unsureRing : ring("tax_due"))} />
        </label>
        <label className="text-[11px] text-gray-600">
          Acres
          <input value={line.acres} onChange={(e) => onChange({ acres: e.target.value })} className={smallInput + ring("acres")} />
        </label>
        <label className="text-[11px] text-gray-600">
          Exemptions
          <input value={line.exemptions} onChange={(e) => onChange({ exemptions: e.target.value })} className={smallInput + ring("exemptions")} />
        </label>
      </div>
      {taxMissing ? <p className="mt-1 text-xs text-amber-900">No tax was read for this line. Type the amount from the bill (0 if the line really is zero).</p> : null}
      {line.unsure.length > 0 ? (
        <p className="mt-1 text-xs text-amber-900">The reader was not sure of: {line.unsure.map(lineFieldLabel).join(", ")}.</p>
      ) : null}
      {combinedNote ? <p className="mt-1 text-xs font-medium text-gray-800">{combinedNote}</p> : null}
      {line.address ? <p className="mt-1 text-xs text-gray-600">{line.address}</p> : null}
      {line.legal ? (
        <button type="button" onClick={() => onChange({ legalOpen: !line.legalOpen })} className="mt-1 text-xs font-medium text-kelly-700 hover:underline">
          {line.legalOpen ? "Hide legal description" : "Legal description"}
        </button>
      ) : null}
      {line.legalOpen ? <p className="mt-1 whitespace-pre-wrap rounded bg-gray-50 p-2 text-xs text-gray-700">{line.legal}</p> : null}

      {/* Match */}
      {isPP ? (
        <p className="mt-2 text-xs text-gray-500">Personal property: not tied to a parcel; counted under the statement&apos;s entity.</p>
      ) : (
        <div className="mt-2 space-y-1.5">
          {matched ? (
            <p className="text-xs text-pine-900">
              <span className="font-medium">Matched:</span> {matched.parcel_number}
              {matched.name ? ` (${matched.name})` : ""}
              {matched.property_name ? ` on ${matched.property_name}` : ""}
              {line.evidence ? <span className="text-gray-600"> · {line.evidence}</span> : null}
            </p>
          ) : line.candidates.length > 1 ? (
            <p className="text-xs text-amber-900">Several parcels match different numbers on this line; pick one.</p>
          ) : line.mode === "unmatched" && !line.countyDone ? (
            <p className="flex items-center gap-1.5 text-xs text-gray-600">
              <span className="h-2 w-2 animate-pulse rounded-full bg-kelly-500" />
              Nothing on file matched these numbers; asking the county&apos;s GIS...
            </p>
          ) : line.mode === "unmatched" ? (
            <p className="text-xs text-amber-900">No parcel matched. Pick one, create it, or leave it to resolve later.</p>
          ) : null}
          {line.countyImports.length > 0 && line.mode !== "matched" ? (
            <div className="rounded-lg border border-kelly-100 bg-kelly-50 p-2 text-xs text-pine-900">
              {line.countyImports.map((c) => (
                <p key={`${c.kind}|${c.value}|${c.parcel_number}`} className="flex flex-wrap items-center gap-x-2">
                  <span>
                    {IDENTIFIER_KIND_LABELS[c.kind]} {c.value} resolved via {c.service_label} to parcel {c.parcel_number}, which is not in your account.
                  </span>
                  <Link href={importParcelHref(c.service_id, c.parcel_number)} target="_blank" className="font-medium text-kelly-700 hover:underline">
                    Import this parcel
                  </Link>
                </p>
              ))}
              <p className="mt-0.5 text-[11px] text-gray-600">After importing, add the number again on this line (or reopen the statement) to match it.</p>
            </div>
          ) : null}
          {line.countyNote && line.mode !== "matched" ? <p className="text-xs text-gray-600">{line.countyNote}</p> : null}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={line.mode === "create" ? "__create" : line.mode === "matched" ? line.parcelId : ""}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "__create") onChange({ mode: "create", parcelId: "", matchSource: null, county: null });
                else if (!v) onChange({ mode: "unmatched", parcelId: "", matchSource: null, evidence: null });
                else {
                  const cand = line.candidates.find((c) => c.parcelId === v);
                  // When the county resolved this line, its candidates ARE
                  // the county's answer: picking one keeps the county record
                  // and match source. Any other pick is a hand match.
                  const viaCounty = !!cand && !!line.county;
                  onChange({
                    mode: "matched",
                    parcelId: v,
                    matchSource: cand ? (viaCounty ? (line.matchSource === "spatial" ? "spatial" : "identifier") : "identifier") : "manual",
                    evidence: cand?.evidence ?? "Matched by hand",
                    county: viaCounty ? line.county : null,
                  });
                }
              }}
              className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs"
            >
              <option value="">Leave unmatched (resolve later)</option>
              {line.candidates.length > 1 ? (
                <optgroup label="Candidates from the printed numbers">
                  {line.candidates.map((c) => {
                    const p = parcelById.get(c.parcelId);
                    return (
                      <option key={c.parcelId} value={c.parcelId}>
                        {p?.parcel_number} {p?.name ? `· ${p.name} ` : ""}{p?.property_name ? `· ${p.property_name}` : ""}
                      </option>
                    );
                  })}
                </optgroup>
              ) : null}
              <optgroup label="All parcels">
                {parcels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.parcel_number}
                    {p.county ? ` (${p.county})` : ""} {p.name ? `· ${p.name} ` : ""}{p.property_name ? `· ${p.property_name}` : ""}
                  </option>
                ))}
              </optgroup>
              <option value="__create">Create the parcel...</option>
            </select>
            {line.mode === "matched" && line.matchSource === "manual" ? (
              <label className="flex items-center gap-1.5 text-xs text-gray-700">
                <input type="checkbox" checked={line.learnPrinted} onChange={(e) => onChange({ learnPrinted: e.target.checked })} className="h-3.5 w-3.5 accent-kelly-500" />
                Also save the printed numbers to this parcel
              </label>
            ) : null}
          </div>
          {line.mode === "create" ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input value={line.newParcelNumber} onChange={(e) => onChange({ newParcelNumber: e.target.value })} placeholder="Parcel number" className={smallInput} />
              <input value={line.newParcelCounty} onChange={(e) => onChange({ newParcelCounty: e.target.value })} placeholder="County" className={smallInput} />
              <select value={line.newParcelPropertyId} onChange={(e) => onChange({ newParcelPropertyId: e.target.value })} className={smallInput + (line.newParcelPropertyId ? "" : unsureRing)}>
                <option value="">Pick the property...</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <p className="text-[11px] text-gray-500 sm:col-span-3">A parcel created here has no boundary, so it will not show on the map until one is drawn or imported from county records.</p>
            </div>
          ) : null}
        </div>
      )}
    </li>
  );
}
