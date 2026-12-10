"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { friendlyDbError } from "@/lib/dbErrors";
import { plural } from "@/lib/format";
import { shareTotal, sharesComplete, type OwnerRow, type PropertyOwnerRow } from "@/lib/taxOwners";

// OWNERS AND SHARES. An owner is a person (or a couple, or a trust) who
// owns a share of a tract and files their own return; a property's
// owners and their shares are what a personally paid tax bill is split
// by. Every change here saves at once.

const inputClass = "rounded-lg border border-gray-300 px-2 py-1.5 text-sm";
const pct = (n: number) => `${Number(Number(n).toFixed(4))}%`;

export default function OwnersClient({
  orgId,
  initialOwners,
  initialShares,
  properties,
  entities,
  paidCounts,
}: {
  orgId: string;
  initialOwners: OwnerRow[];
  initialShares: PropertyOwnerRow[];
  properties: Array<{ id: string; name: string; entity_id: string | null }>;
  entities: Array<{ id: string; name: string }>;
  paidCounts: Record<string, number>; // payments marked as paid by each owner
}) {
  const supabase = useMemo(() => createClient(), []);
  const [owners, setOwners] = useState(initialOwners);
  const [shares, setShares] = useState(initialShares);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newOwner, setNewOwner] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  // Properties opened for their first owner, before any share is saved.
  const [opened, setOpened] = useState<string[]>([]);
  // The owner and share being added, per property.
  const [draft, setDraft] = useState<Record<string, { owner: string; pct: string }>>({});
  // A share being retyped, by row id.
  const [pctDraft, setPctDraft] = useState<Record<string, string>>({});

  const reload = useCallback(async () => {
    const [o, s] = await Promise.all([
      supabase.from("owners").select("id, name, notes").order("name"),
      supabase.from("property_owners").select("id, property_id, owner_id, share_pct"),
    ]);
    if (o.error || s.error) {
      setError("Could not load the latest owners, so what is shown may be out of date. Reload the page to try again.");
      return;
    }
    setOwners(o.data ?? []);
    setShares((s.data ?? []).map((x) => ({ ...x, share_pct: Number(x.share_pct) })));
  }, [supabase]);

  // One write at a time; a failed one says so and what is on screen is
  // read again from the database.
  async function write(run: () => PromiseLike<{ error: { code?: string; message: string } | null }>, fallback: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError(null);
    const { error: err } = await run();
    setBusy(false);
    if (err) setError(friendlyDbError(err, fallback));
    await reload();
    return !err;
  }

  const ownerName = (id: string) => owners.find((o) => o.id === id)?.name ?? "Owner";
  const entityName = (id: string | null) => (id ? (entities.find((e) => e.id === id)?.name ?? null) : null);
  const shownProperties = properties.filter((p) => shares.some((s) => s.property_id === p.id) || opened.includes(p.id));
  const otherProperties = properties.filter((p) => !shownProperties.includes(p));

  async function addOwner() {
    const name = newOwner.trim();
    if (!name) return;
    if (await write(() => supabase.from("owners").insert({ organization_id: orgId, name }), "Could not add the owner. Please try again.")) setNewOwner("");
  }

  async function renameOwner(id: string) {
    const name = renameDraft.trim();
    if (!name) return;
    if (await write(() => supabase.from("owners").update({ name }).eq("id", id), "Could not rename the owner. Please try again.")) setRenaming(null);
  }

  async function deleteOwner(o: OwnerRow) {
    const held = shares.filter((s) => s.owner_id === o.id).length;
    const paid = paidCounts[o.id] ?? 0;
    const detail = [held ? `their share of ${plural(held, "property", "properties")}` : null, paid ? `the "paid personally" mark on ${plural(paid, "payment")}` : null]
      .filter(Boolean)
      .join(" and ");
    if (!window.confirm(`Remove ${o.name}?${detail ? ` This also removes ${detail}.` : ""} The payments themselves stay.`)) return;
    await write(() => supabase.from("owners").delete().eq("id", o.id), "Could not remove the owner. Please try again.");
  }

  async function addShare(propertyId: string) {
    const d = draft[propertyId];
    const value = Number(d?.pct);
    if (!d?.owner) return setError("Pick the owner to add.");
    if (!Number.isFinite(value) || value <= 0 || value > 100) return setError("Enter the share as a percent, more than 0 and no more than 100.");
    const ok = await write(
      () => supabase.from("property_owners").insert({ organization_id: orgId, property_id: propertyId, owner_id: d.owner, share_pct: value }),
      "Could not add the owner to the property. Please try again."
    );
    if (ok) setDraft((m) => ({ ...m, [propertyId]: { owner: "", pct: "" } }));
  }

  async function saveShare(row: PropertyOwnerRow) {
    const typed = pctDraft[row.id];
    if (typed === undefined) return;
    const value = Number(typed);
    const clear = () =>
      setPctDraft((m) => {
        const next = { ...m };
        delete next[row.id];
        return next;
      });
    if (!Number.isFinite(value) || value <= 0 || value > 100) {
      setError("A share is a percent, more than 0 and no more than 100.");
      clear();
      return;
    }
    if (value !== Number(row.share_pct)) {
      await write(() => supabase.from("property_owners").update({ share_pct: value }).eq("id", row.id), "Could not save the share. Please try again.");
    }
    clear();
  }

  // Equal shares for the owners already on the property.
  async function splitEvenly(propertyId: string) {
    const rows = shares.filter((s) => s.property_id === propertyId);
    if (rows.length === 0) return;
    const each = Math.round((100 / rows.length) * 10000) / 10000;
    if (busy) return;
    setBusy(true);
    setError(null);
    for (const r of rows) {
      const { error: err } = await supabase.from("property_owners").update({ share_pct: each }).eq("id", r.id);
      if (err) {
        setError(friendlyDbError(err, "Could not save the shares. Please try again."));
        break;
      }
    }
    setBusy(false);
    await reload();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 md:p-6">
      <div>
        <Link href="/taxes" className="text-sm font-medium text-kelly-700 hover:underline">
          &lsaquo; Property Taxes
        </Link>
        <h1 className="mt-1 text-xl font-semibold text-gray-900">Owners and shares</h1>
        <p className="mt-0.5 text-sm text-gray-600">
          The people who own a share of a tract and may pay its tax out of their own pocket. A payment marked as paid personally is split by these
          shares on the{" "}
          <Link href="/taxes/reimbursements" className="font-medium text-kelly-700 hover:underline">
            Reimbursements
          </Link>{" "}
          page and in the{" "}
          <Link href="/taxes/accountant" className="font-medium text-kelly-700 hover:underline">
            accountant&apos;s report
          </Link>
          . A property with no owners here is simply its entity&apos;s.
        </p>
      </div>

      {error ? <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}

      <section className="rounded-xl border border-gray-200 bg-white">
        <h2 className="border-b border-gray-200 px-4 py-3 text-base font-semibold text-gray-900">Owners</h2>
        {owners.length === 0 ? (
          <p className="px-4 pt-3 text-sm text-gray-500">No owners yet. Add each person (or couple) who owns part of a tract and files their own return.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {owners.map((o) => {
              const held = shares.filter((s) => s.owner_id === o.id).length;
              return (
                <li key={o.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
                  {renaming === o.id ? (
                    <>
                      <input
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") renameOwner(o.id);
                          if (e.key === "Escape") setRenaming(null);
                        }}
                        maxLength={120}
                        autoFocus
                        className={`${inputClass} min-w-0 flex-1`}
                      />
                      <button onClick={() => renameOwner(o.id)} disabled={busy} className="text-xs font-medium text-kelly-700 hover:underline disabled:opacity-50">
                        Save
                      </button>
                      <button onClick={() => setRenaming(null)} className="text-xs text-gray-500 hover:underline">
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="font-medium text-gray-900">{o.name}</span>
                      <span className="text-xs text-gray-500">
                        {held ? plural(held, "property", "properties") : "no properties yet"}
                        {paidCounts[o.id] ? ` · ${plural(paidCounts[o.id], "payment")} paid personally` : ""}
                      </span>
                      <span className="ml-auto flex items-center gap-3">
                        <button
                          onClick={() => {
                            setRenameDraft(o.name);
                            setRenaming(o.id);
                          }}
                          className="text-xs font-medium text-kelly-700 hover:underline"
                        >
                          Rename
                        </button>
                        <button onClick={() => deleteOwner(o)} disabled={busy} className="text-xs font-medium text-red-600 hover:underline disabled:opacity-50">
                          Remove
                        </button>
                      </span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addOwner();
          }}
          className="flex flex-wrap items-center gap-2 px-4 py-3"
        >
          <input value={newOwner} onChange={(e) => setNewOwner(e.target.value)} placeholder="Name, as it should read on a report" maxLength={120} className={`${inputClass} min-w-0 flex-1`} />
          <button type="submit" disabled={busy || !newOwner.trim()} className="rounded-lg bg-kelly-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-kelly-600 disabled:opacity-50">
            Add owner
          </button>
        </form>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold text-gray-900">Shares by property</h2>
          {owners.length > 0 && otherProperties.length > 0 ? (
            <select
              value=""
              onChange={(e) => {
                if (e.target.value) setOpened((list) => [...list, e.target.value]);
              }}
              className={`${inputClass} ml-auto max-w-full`}
            >
              <option value="">Add a property...</option>
              {otherProperties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {entityName(p.entity_id) ? ` (${entityName(p.entity_id)})` : ""}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        {owners.length === 0 ? (
          <p className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-500">Add the owners first, then give each property its owners and their shares.</p>
        ) : shownProperties.length === 0 ? (
          <p className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-500">
            No property has owners yet. Pick one under <span className="font-medium">Add a property</span> to give it its owners and their shares.
          </p>
        ) : null}
        {shownProperties.map((p) => {
          const rows = shares.filter((s) => s.property_id === p.id).sort((a, b) => ownerName(a.owner_id).localeCompare(ownerName(b.owner_id)));
          const total = shareTotal(shares, p.id);
          const free = owners.filter((o) => !rows.some((r) => r.owner_id === o.id));
          const d = draft[p.id] ?? { owner: "", pct: "" };
          return (
            <div key={p.id} className="rounded-xl border border-gray-200 bg-white">
              <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-2.5">
                <Link href={`/properties/${p.id}`} className="font-semibold text-pine-900 hover:underline">
                  {p.name}
                </Link>
                {entityName(p.entity_id) ? <span className="rounded-full bg-kelly-50 px-2 py-0.5 text-xs font-medium text-pine-900">{entityName(p.entity_id)}</span> : null}
                {rows.length > 0 ? (
                  <span className={"ml-auto text-sm tabular-nums " + (sharesComplete(total) ? "text-gray-600" : "font-medium text-amber-800")}>
                    {sharesComplete(total)
                      ? "Shares add to 100%"
                      : `Shares add to ${pct(total)}: ${total < 100 ? `${pct(Math.round((100 - total) * 10000) / 10000)} is not assigned` : "more than the whole"}`}
                  </span>
                ) : null}
                {rows.length > 1 ? (
                  <button onClick={() => splitEvenly(p.id)} disabled={busy} className="text-xs font-medium text-kelly-700 hover:underline disabled:opacity-50">
                    Split evenly
                  </button>
                ) : null}
              </div>
              <ul className="divide-y divide-gray-100">
                {rows.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
                    <span className="min-w-0 flex-1 font-medium text-gray-900">{ownerName(r.owner_id)}</span>
                    <label className="flex items-center gap-1">
                      <input
                        type="number"
                        step="0.0001"
                        min="0"
                        max="100"
                        value={pctDraft[r.id] ?? String(Number(Number(r.share_pct).toFixed(4)))}
                        onChange={(e) => setPctDraft((m) => ({ ...m, [r.id]: e.target.value }))}
                        onBlur={() => saveShare(r)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        }}
                        aria-label={`${ownerName(r.owner_id)}'s share of ${p.name}, percent`}
                        className={`${inputClass} w-24 text-right tabular-nums`}
                      />
                      <span className="text-gray-500">%</span>
                    </label>
                    <button
                      onClick={() => {
                        if (window.confirm(`Take ${ownerName(r.owner_id)} off ${p.name}?`)) {
                          write(() => supabase.from("property_owners").delete().eq("id", r.id), "Could not remove the owner from the property. Please try again.");
                        }
                      }}
                      disabled={busy}
                      className="text-xs font-medium text-red-600 hover:underline disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              {free.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 bg-gray-50 px-4 py-2">
                  <select value={d.owner} onChange={(e) => setDraft((m) => ({ ...m, [p.id]: { ...d, owner: e.target.value } }))} className={`${inputClass} min-w-0 flex-1`}>
                    <option value="">Add an owner...</option>
                    {free.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-1">
                    <input
                      type="number"
                      step="0.0001"
                      min="0"
                      max="100"
                      value={d.pct}
                      onChange={(e) => setDraft((m) => ({ ...m, [p.id]: { ...d, pct: e.target.value } }))}
                      placeholder={rows.length === 0 ? "100" : String(Math.max(Math.round((100 - total) * 10000) / 10000, 0) || "")}
                      aria-label="Share, percent"
                      className={`${inputClass} w-24 text-right tabular-nums`}
                    />
                    <span className="text-gray-500">%</span>
                  </label>
                  <button onClick={() => addShare(p.id)} disabled={busy} className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                    Add
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </section>
    </div>
  );
}
