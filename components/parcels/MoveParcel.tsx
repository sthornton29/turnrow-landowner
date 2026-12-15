"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { moveParcels } from "@/lib/moveParcels";

// The parcel page's way to put a parcel on another property (and so
// under that property's entity): pick the property, keep "move it on the
// map too" ticked, Move. Same database step as Move parcels on the
// property page (migration 0058).
export default function MoveParcel({
  parcelId,
  parcelLabel,
  currentPropertyId,
  currentPropertyLabel,
  properties,
}: {
  parcelId: string;
  parcelLabel: string; // "Parcel 06 07 26 0 000 026.001"
  currentPropertyId: string;
  currentPropertyLabel: string; // "Redd · VLM"
  properties: Array<{ id: string; label: string }>; // "Mitchell · VLM/DMC"
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [targetId, setTargetId] = useState("");
  const [adjustOutlines, setAdjustOutlines] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const targets = properties.filter((p) => p.id !== currentPropertyId);
  if (targets.length === 0) return null;

  async function move() {
    if (!targetId || busy) return;
    setBusy(true);
    setError(null);
    const problem = await moveParcels(supabase, [parcelId], targetId, adjustOutlines);
    setBusy(false);
    if (problem) {
      setError(problem);
      return;
    }
    setOpen(false);
    setTargetId("");
    router.refresh();
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-sm font-semibold text-gray-900">Property</h2>
        <span className="text-sm text-gray-700">{currentPropertyLabel}</span>
        {!open ? (
          <button onClick={() => setOpen(true)} className="ml-auto text-sm font-medium text-kelly-700 hover:underline">
            Move to another property
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-pine-900">Move {parcelLabel} to</span>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="max-w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm"
            >
              <option value="">Pick a property...</option>
              {targets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-start gap-2 text-xs text-gray-700">
            <input
              type="checkbox"
              checked={adjustOutlines}
              onChange={(e) => setAdjustOutlines(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-kelly-500"
            />
            <span>
              Move it on the map too: the old property&apos;s outline gives up this parcel&apos;s land, and the new property&apos;s outline takes
              it in. Uncheck to leave both outlines as they are.
            </span>
          </label>
          <p className="text-xs text-gray-600">
            The parcel will be listed under the new property and its owner. Its tax bills do not move: they stay with whoever the
            county bills.
          </p>
          <div className="flex items-center gap-3">
            <button
              onClick={move}
              disabled={busy || !targetId}
              className="rounded-lg bg-kelly-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-kelly-600 disabled:opacity-60"
            >
              {busy ? "Moving..." : "Move"}
            </button>
            <button
              onClick={() => {
                setOpen(false);
                setTargetId("");
                setError(null);
              }}
              className="text-sm text-gray-600 hover:underline"
            >
              Cancel
            </button>
          </div>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
