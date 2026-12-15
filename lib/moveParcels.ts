import type { SupabaseClient } from "@supabase/supabase-js";
import { friendlyDbError } from "@/lib/dbErrors";

// Moves parcels to another property through move_parcels_to_property
// (migration 0058): one step that changes the property and, when
// adjustOutlines is on, takes the parcels out of the old property's map
// outline and adds them to the new one's. Returns null when every parcel
// moved, else what to tell the person.
export async function moveParcels(
  supabase: SupabaseClient,
  parcelIds: string[],
  propertyId: string,
  adjustOutlines: boolean
): Promise<string | null> {
  if (parcelIds.length === 0 || !propertyId) return null;
  const { data, error } = await supabase.rpc("move_parcels_to_property", {
    p_parcel_ids: parcelIds,
    p_property_id: propertyId,
    p_adjust_outlines: adjustOutlines,
  });
  if (error) return friendlyDbError(error, "Could not move the parcel. Nothing was moved; please try again.");
  const moved = typeof data === "number" ? data : 0;
  if (moved < parcelIds.length) {
    return moved === 0
      ? "Nothing was moved. You may not have access to change this land; an admin can move it."
      : `${moved} of ${parcelIds.length} parcels moved. You may not have access to change the others; an admin can move them.`;
  }
  return null;
}

// "Mitchell · VLM/DMC": a property named with whose it is, so a move
// shows whose land the parcel is becoming.
export function propertyWithOwner(
  p: { name: string; entity_id?: string | null },
  entities: Array<{ id: string; name: string }>
): string {
  const owner = p.entity_id ? entities.find((e) => e.id === p.entity_id)?.name : null;
  return owner ? `${p.name} · ${owner}` : p.name;
}
