"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { friendlyDbError } from "@/lib/dbErrors";
import { NO_ENTITY } from "@/lib/entities";
import { formatAcres, formatDollars, formatNumber, plural, todayISO } from "@/lib/format";
import {
  locateRenderSize,
  matchBlocksToLines,
  pagesByStatement,
  resizedSize,
  type LocateLine,
  type LocatedPage,
} from "@/lib/taxLocate";
import { buildPacket, statementsInFile, type PacketDoc, type PacketFile, type PacketLineIn, type PacketParcelIn, type PacketStatementIn } from "@/lib/taxPacket";
import { buildPacketPdf } from "@/components/taxes/taxPacketPdf";
import { downloadPdf, safeFileName } from "@/components/taxes/pdfSheet";

// THE COURTHOUSE PACKET. Pick the entity, county and tax year; the page
// shows the summary and builds one PDF: the summary, then the scanned
// statements with your name for each parcel written beside it. Where a
// name goes on a scan is found once per statement by reading its pages
// (kind tax_locate) and saved on the statement's lines.

const inputClass = "rounded-lg border border-gray-300 px-3 py-1.5 text-sm";

type PdfPage = {
  getViewport: (o: { scale: number }) => { width: number; height: number };
  render: (o: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<void> };
};

const isPdf = (d: PacketDoc) => (d.content_type ?? "").includes("pdf") || d.file_name.toLowerCase().endsWith(".pdf");

function canvasJpeg(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.82));
}

export default function PacketClient({
  isAdmin,
  year,
  years,
  entity,
  county,
  statements,
  lines,
  parcels,
  properties,
  entities,
  payments,
  docs,
}: {
  isAdmin: boolean;
  year: number;
  years: number[];
  entity: string;
  county: string;
  statements: PacketStatementIn[];
  lines: PacketLineIn[];
  parcels: PacketParcelIn[];
  properties: Array<{ id: string; name: string; entity_id: string | null }>;
  entities: Array<{ id: string; name: string }>;
  payments: Array<{ tax_statement_id: string; amount: number }>;
  docs: PacketDoc[];
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [writeNames, setWriteNames] = useState(true);
  const [busy, setBusy] = useState<"locate" | "build" | null>(null);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [built, setBuilt] = useState<{ url: string; text: string } | null>(null);

  const packet = useMemo(
    () => buildPacket({ year, entityKey: entity, county, statements, lines, parcels, properties, payments, docs }),
    [year, entity, county, statements, lines, parcels, properties, payments, docs]
  );
  const entityName = entity === NO_ENTITY ? "No entity" : entity ? (entities.find((e) => e.id === entity)?.name ?? "Entity") : "All entities";

  const go = (p: { year?: number; entity?: string; county?: string }) => {
    const q = new URLSearchParams();
    q.set("year", String(p.year ?? year));
    const e = p.entity ?? entity;
    // A county that the new entity or year has no bill in is dropped.
    const c = p.county ?? (p.entity !== undefined || p.year !== undefined ? "" : county);
    if (e) q.set("entity", e);
    if (c) q.set("county", c);
    setBuilt(null);
    setNotes([]);
    router.push(`/taxes/packet?${q.toString()}`);
  };

  const unsearched = packet.files.filter((f) => !f.located);
  const toPlace = packet.names.total - packet.names.placed;

  // ---- finding where each parcel is printed on a scan

  // One page image to the reader; back come the parcel blocks on it.
  async function readPage(image: Blob, page: number, width: number, height: number): Promise<LocatedPage | null> {
    const fd = new FormData();
    fd.set("kind", "tax_locate");
    fd.set("file", new File([image], `page-${page}.jpg`, { type: "image/jpeg" }));
    fd.set("page", String(page));
    const res = await fetch("/api/extract", { method: "POST", body: fd });
    const json = await res.json().catch(() => ({}));
    // A page the reader could not do is skipped; anything else (busy,
    // signed out, limit reached) stops the run with its message.
    if (res.status === 422) return null;
    if (!res.ok) throw new Error(json.error ?? `Reading the page did not work (${res.status}).`);
    const p = json.extraction as LocatedPage;
    return { ...p, page, width, height };
  }

  // Every page of one stored file as an image at the size the reader
  // takes whole (lib/taxLocate.ts), read a few at a time.
  async function readFile(file: PacketFile, pagesWanted: number[] | null, label: string): Promise<{ pages: LocatedPage[]; skipped: number }> {
    const { data, error: dlErr } = await supabase.storage.from("documents").download(file.doc.storage_path);
    if (dlErr || !data) throw new Error(`Could not open ${file.doc.file_name}.`);
    const found: LocatedPage[] = [];
    let skipped = 0;
    // Up to three pages are with the reader at once. The first failure
    // that is not just an unreadable page stops the run.
    const running = new Set<Promise<void>>();
    let failure: Error | null = null;
    const send = async (blob: Blob | null, n: number, w: number, h: number) => {
      if (!blob) {
        skipped++;
        return;
      }
      const tracked: Promise<void> = readPage(blob, n, w, h)
        .then((p) => {
          if (p) found.push(p);
          else skipped++;
        })
        .catch((e) => {
          failure = failure ?? (e instanceof Error ? e : new Error("Reading the page did not work."));
        })
        .finally(() => {
          running.delete(tracked);
        });
      running.add(tracked);
      if (running.size >= 3) await Promise.race(running);
      if (failure) throw failure;
    };
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser could not draw the pages.");
    if (isPdf(file.doc)) {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await data.arrayBuffer()) }).promise;
      const all = Array.from({ length: doc.numPages }, (_, i) => i + 1);
      const list = (pagesWanted ?? all).filter((n) => n >= 1 && n <= doc.numPages);
      for (let i = 0; i < list.length; i++) {
        setProgress(`${label}: reading page ${i + 1} of ${list.length}...`);
        const page = (await doc.getPage(list[i])) as unknown as PdfPage;
        const base = page.getViewport({ scale: 1 });
        const size = locateRenderSize(base.width, base.height);
        canvas.width = size.width;
        canvas.height = size.height;
        await page.render({ canvasContext: ctx, viewport: page.getViewport({ scale: size.width / base.width }) }).promise;
        await send(await canvasJpeg(canvas), list[i], size.width, size.height);
      }
    } else {
      // A photo of a bill is its own single page.
      setProgress(`${label}: reading the photo...`);
      const bitmap = await createImageBitmap(data);
      const size = resizedSize(bitmap.width, bitmap.height);
      canvas.width = size.width;
      canvas.height = size.height;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.drawImage(bitmap, 0, 0, size.width, size.height);
      await send(await canvasJpeg(canvas), 1, size.width, size.height);
    }
    await Promise.all(running);
    if (failure) throw failure;
    return { pages: found.sort((a, b) => a.page - b.page), skipped };
  }

  async function locate(files: PacketFile[]) {
    if (busy || files.length === 0) return;
    setBusy("locate");
    setError(null);
    setNotes([]);
    setBuilt(null);
    const said: string[] = [];
    const statementById = new Map(statements.map((s) => [s.id, s]));
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const label = files.length > 1 ? `File ${i + 1} of ${files.length}` : file.doc.file_name;
        // Every statement in the stored file helps tell its pages apart,
        // in this packet or not.
        const ids = statementsInFile(docs, file.doc.storage_path);
        const fileStatements = ids.map((id) => statementById.get(id)).filter((s): s is PacketStatementIn => !!s);
        const fileLines: LocateLine[] = lines
          .filter((l) => ids.includes(l.tax_statement_id) && l.line_type === "real_property")
          .map((l) => ({ id: l.id, tax_statement_id: l.tax_statement_id, identifiers: l.identifiers ?? [] }));
        // Pages already known for every statement in the file: only this
        // packet's pages need reading. Otherwise the whole file is read.
        const pagesKnown = fileStatements.every((s) => (s.source_pages ?? []).length > 0);
        const { pages, skipped } = await readFile(file, pagesKnown ? file.pages : null, label);
        const placements = matchBlocksToLines(pages, fileLines);
        const pageMap = pagesByStatement(pages, fileStatements, placements, fileLines);
        setProgress(`${label}: saving...`);
        const readIds = pagesKnown ? file.statementIds : ids;
        // Lines of the statements just read lose an old place first, so a
        // second search replaces the first.
        const { error: clearErr } = await supabase
          .from("tax_statement_lines")
          .update({ note_page: null, note_x: null, note_y: null, note_width: null })
          .in("tax_statement_id", readIds);
        if (clearErr) throw new Error(friendlyDbError(clearErr, "Could not save where the parcels are. Please try again."));
        for (let k = 0; k < placements.length; k += 8) {
          const results = await Promise.all(
            placements.slice(k, k + 8).map((pl) =>
              supabase.from("tax_statement_lines").update({ note_page: pl.page, note_x: pl.x, note_y: pl.y, note_width: pl.width }).eq("id", pl.lineId)
            )
          );
          const failed = results.find((r) => r.error);
          if (failed?.error) throw new Error(friendlyDbError(failed.error, "Could not save where the parcels are. Please try again."));
        }
        const now = new Date().toISOString();
        for (const id of readIds) {
          const s = statementById.get(id);
          const known = (s?.source_pages ?? []).length > 0 ? s!.source_pages : (pageMap.get(id) ?? null);
          const { error: stErr } = await supabase.from("tax_statements").update({ located_at: now, source_pages: known }).eq("id", id);
          if (stErr) throw new Error(friendlyDbError(stErr, "Could not save the statement's pages. Please try again."));
        }
        if (skipped > 0) said.push(`${file.doc.file_name}: ${plural(skipped, "page")} could not be read, so no names go on ${skipped === 1 ? "it" : "them"}.`);
      }
      setNotes(said);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Finding the parcels did not work. Please try again.");
    }
    setProgress("");
    setBusy(null);
    router.refresh();
  }

  // ---- the PDF

  async function build() {
    if (busy) return;
    setBusy("build");
    setError(null);
    setBuilt(null);
    setProgress("Putting the packet together...");
    try {
      const res = await buildPacketPdf({
        packet,
        heading: { entity: entityName, county, year, preparedOn: todayISO() },
        writeNames,
        fetchFile: async (path) => {
          const { data, error: dlErr } = await supabase.storage.from("documents").download(path);
          return dlErr || !data ? null : data.arrayBuffer();
        },
      });
      const name = safeFileName(`Property tax packet - ${entityName} - ${county ? `${county} County` : "all counties"} - ${year}.pdf`);
      const url = downloadPdf(res.bytes, name);
      setBuilt({
        url,
        text: `${name}: ${plural(res.pages, "page")}${writeNames ? `, ${plural(res.namesWritten, "parcel name")} written on the statements` : ", statements as scanned"}.`,
      });
      setNotes(res.warnings);
    } catch {
      setError("The packet could not be put together. Reload the page and try again.");
    }
    setProgress("");
    setBusy(null);
  }

  const tiles = [
    { label: "Statements", value: formatNumber(packet.statements.length) },
    { label: "Parcels", value: formatNumber(packet.totals.parcels) },
    { label: "Total tax", value: formatDollars(packet.totals.due) },
    { label: "Paid so far", value: formatDollars(packet.totals.paid) },
    { label: "Balance due", value: formatDollars(packet.totals.balance) },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <div>
        <Link href={`/taxes?year=${year}`} className="text-sm font-medium text-kelly-700 hover:underline">
          &lsaquo; Property Taxes
        </Link>
        <h1 className="mt-1 text-xl font-semibold text-gray-900">Courthouse packet</h1>
        <p className="mt-0.5 text-sm text-gray-600">
          What goes to the revenue commissioner with the check: a summary of every parcel on an entity&apos;s bills, then the scanned statements with your
          name for each parcel written on them.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select value={year} onChange={(e) => go({ year: Number(e.target.value) })} className={inputClass}>
          {(years.includes(year) ? years : [year, ...years]).map((y) => (
            <option key={y} value={y}>
              Tax year {y}
            </option>
          ))}
        </select>
        <select value={entity} onChange={(e) => go({ entity: e.target.value })} className={`${inputClass} max-w-full`}>
          <option value="">All entities</option>
          {entities.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
          <option value={NO_ENTITY}>No entity</option>
        </select>
        <select value={county} onChange={(e) => go({ county: e.target.value })} className={inputClass}>
          <option value="">All counties</option>
          {(county && !packet.counties.includes(county) ? [county, ...packet.counties] : packet.counties).map((c) => (
            <option key={c} value={c}>
              {c} County
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl border border-gray-200 bg-white p-3">
            <p className="text-lg font-semibold tabular-nums text-gray-900">{t.value}</p>
            <p className="text-xs text-gray-500">{t.label}</p>
          </div>
        ))}
      </div>

      {packet.statements.length === 0 ? (
        <p className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-600">
          No {year} statements are on file for {entityName}
          {county ? ` in ${county} County` : ""}. Pick another entity, county or year, or upload the statements on the Property Taxes page.
        </p>
      ) : (
        <>
          {/* The packet itself */}
          <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
            <h2 className="text-base font-semibold text-gray-900">The packet</h2>
            <p className="text-sm text-gray-700">
              {plural(packet.statements.length, "statement")} from {plural(packet.files.length, "scanned file")}.{" "}
              {packet.names.total === 0
                ? "There are no parcel names to write on them."
                : toPlace === 0
                  ? `All ${formatNumber(packet.names.total)} parcel names have a place on the scans.`
                  : `${formatNumber(packet.names.placed)} of ${formatNumber(packet.names.total)} parcel names have a place on the scans so far.`}
            </p>
            {unsearched.length > 0 ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <p>
                  {plural(unsearched.length, "scanned file")} {unsearched.length === 1 ? "has" : "have"} not been searched yet for where each parcel is printed.
                  The search reads each page once and remembers the places, so it is done one time per statement. Until then the statements go in the
                  packet as scanned, and each parcel&apos;s name is on the summary page only.
                </p>
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={() => locate(unsearched)}
                    disabled={busy !== null}
                    className="mt-2 rounded-lg bg-kelly-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-kelly-600 disabled:opacity-50"
                  >
                    {busy === "locate" ? "Searching..." : "Find the parcels on the scans"}
                  </button>
                ) : (
                  <p className="mt-1 font-medium">An admin on your account can run the search.</p>
                )}
              </div>
            ) : null}
            {packet.files.some((f) => f.holdsOtherBills) ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                {packet.files
                  .filter((f) => f.holdsOtherBills)
                  .map((f) => f.doc.file_name)
                  .join(", ")}{" "}
                also holds bills that are not in this packet. Until its pages are known (the search above works that out), the whole file goes in.
              </p>
            ) : null}
            {packet.noFile > 0 ? (
              <p className="text-sm text-amber-800">
                {plural(packet.noFile, "statement")} {packet.noFile === 1 ? "has" : "have"} no scan on file and {packet.noFile === 1 ? "is" : "are"} in the summary
                only.
              </p>
            ) : null}
            <label className="flex items-center gap-2 text-sm text-gray-800">
              <input type="checkbox" checked={writeNames} onChange={(e) => setWriteNames(e.target.checked)} className="h-4 w-4 accent-kelly-500" />
              Write our parcel names on the statements
              <span className="text-gray-500">(untick for scans that already have the names written by hand)</span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={build}
                disabled={busy !== null}
                className="rounded-lg bg-kelly-500 px-4 py-2 text-sm font-semibold text-white hover:bg-kelly-600 disabled:opacity-50"
              >
                {busy === "build" ? "Building..." : "Download the packet PDF"}
              </button>
              {progress ? <span className="text-sm text-gray-600">{progress}</span> : null}
            </div>
            {error ? <p className="text-sm text-red-600">{error}</p> : null}
            {built ? (
              <p className="text-sm text-pine-900">
                Saved {built.text}{" "}
                <a href={built.url} target="_blank" rel="noreferrer" className="font-medium text-kelly-700 hover:underline">
                  Open it
                </a>
              </p>
            ) : null}
            {notes.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-amber-800">
                {notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            ) : null}
            <details className="text-sm">
              <summary className="cursor-pointer text-gray-600">The scanned files</summary>
              <ul className="mt-2 divide-y divide-gray-100">
                {packet.files.map((f) => (
                  <li key={f.doc.storage_path} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                    <Link href={`/documents/${f.doc.id}`} className="min-w-0 truncate font-medium text-kelly-700 hover:underline">
                      {f.doc.file_name}
                    </Link>
                    <span className="text-gray-500">
                      {plural(f.statementIds.length, "statement")} · {f.pages ? `page${f.pages.length === 1 ? "" : "s"} ${f.pages.join(", ")}` : "whole file"} ·{" "}
                      {f.located ? "searched" : "not searched"}
                    </span>
                    {isAdmin && f.located ? (
                      <button type="button" onClick={() => locate([f])} disabled={busy !== null} className="ml-auto text-xs font-medium text-kelly-700 hover:underline disabled:opacity-50">
                        Search again
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          </section>

          {/* The summary, as it prints on the first page */}
          <section className="rounded-xl border border-gray-200 bg-white">
            <h2 className="border-b border-gray-200 px-4 py-3 text-base font-semibold text-gray-900">
              Summary
              <span className="ml-2 text-sm font-normal text-gray-500">
                {entityName} · {county ? `${county} County` : "All counties"} · Tax year {year}
              </span>
            </h2>
            {packet.statements.map((s) => (
              <div key={s.id} className="border-b border-gray-100 last:border-0">
                <p className="flex flex-wrap items-baseline gap-x-2 px-4 pt-3 text-sm font-semibold text-pine-900">
                  {[s.bill, s.taxpayer, s.covers].filter(Boolean).join(" · ")}
                  <Link href={`/taxes?year=${year}&statement=${s.id}`} className="text-xs font-medium text-kelly-700 hover:underline">
                    Open
                  </Link>
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] table-fixed text-sm">
                    {/* Fixed widths, so the columns line up from one statement to the next */}
                    <colgroup>
                      <col className="w-[24%]" />
                      <col className="w-[28%]" />
                      <col className="w-[15%]" />
                      <col className="w-[8%]" />
                      <col className="w-[13%]" />
                      <col className="w-[12%]" />
                    </colgroup>
                    <thead>
                      <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
                        <th className="px-2 py-1.5 first:pl-4 last:pr-4">Parcel number</th>
                        <th className="px-2 py-1.5 first:pl-4 last:pr-4">Our name</th>
                        <th className="px-2 py-1.5 first:pl-4 last:pr-4">Property</th>
                        <th className="px-2 py-1.5 first:pl-4 last:pr-4 text-right">Acres</th>
                        <th className="px-2 py-1.5 first:pl-4 last:pr-4 text-right">Appraised</th>
                        <th className="px-2 py-1.5 first:pl-4 last:pr-4 text-right">Tax</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.rows.map((r) => (
                        <tr key={r.lineId} className="border-b border-gray-100 last:border-0">
                          <td className="whitespace-nowrap px-2 py-1.5 first:pl-4 last:pr-4 tabular-nums">{r.parcelNumber}</td>
                          <td className="px-2 py-1.5 first:pl-4 last:pr-4">
                            {r.kind === "unmatched" ? <span className="text-amber-800">Not matched to a parcel</span> : r.name}
                            {writeNames && r.kind === "parcel" && s.doc && !r.placement ? (
                              <span className="ml-1.5 text-xs text-gray-500" title="No place for this name has been found on the scan, so it is on the summary only">
                                (summary only)
                              </span>
                            ) : null}
                          </td>
                          <td className="px-2 py-1.5 first:pl-4 last:pr-4 text-gray-700">{r.property}</td>
                          <td className="px-2 py-1.5 first:pl-4 last:pr-4 text-right tabular-nums">{r.acres !== null && r.kind === "parcel" ? formatAcres(r.acres) : ""}</td>
                          <td className="px-2 py-1.5 first:pl-4 last:pr-4 text-right tabular-nums">{r.appraised !== null ? formatDollars(r.appraised) : ""}</td>
                          <td className="px-2 py-1.5 first:pl-4 last:pr-4 text-right tabular-nums">{formatDollars(r.taxDue)}</td>
                        </tr>
                      ))}
                      <tr className="font-semibold">
                        <td className="px-2 py-1.5 first:pl-4 last:pr-4" colSpan={5}>
                          Statement total
                          {s.paid > 0.005 ? <span className="ml-2 font-normal text-gray-500">{formatDollars(s.paid)} paid so far</span> : null}
                        </td>
                        <td className="px-2 py-1.5 first:pl-4 last:pr-4 text-right tabular-nums">{formatDollars(s.amountDue)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </section>
        </>
      )}

      {packet.missing.length > 0 ? (
        <section className="rounded-xl border border-amber-200 bg-white">
          <h2 className="border-b border-amber-100 bg-amber-50 px-4 py-3 text-base font-semibold text-amber-900">
            On no {year} statement: {plural(packet.missing.length, "parcel")}
          </h2>
          <p className="px-4 pt-2 text-xs text-gray-500">These are listed at the end of the summary page, so a missing bill can be asked about at the window.</p>
          <ul className="divide-y divide-gray-100 px-4 py-1 text-sm">
            {packet.missing.map((m, i) => (
              <li key={i} className="py-1.5">
                <span className="tabular-nums">{m.parcelNumber}</span>
                {m.name ? <span className="font-medium text-gray-900"> · {m.name}</span> : null}
                <span className="text-gray-500">
                  {m.property ? ` · ${m.property}` : ""}
                  {m.county ? ` · ${m.county}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
