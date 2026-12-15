-- 0058: move parcels to another property, outlines and all.
--
-- 2026-12-15: parcel 06 07 26 0 000 026.001 was on Redd (VLM) and belongs
-- to Mitchell (VLM/DMC). The only way to move it was Move parcels on the
-- old property's page, a bare property_id update that left both outlines
-- as they were: the parcel stayed drawn inside Redd and outside Mitchell,
-- and the map draws property outlines (the Parcels layer starts off).
-- Stuart: "make this type of switching easier to do in the future".
--
-- move_parcels_to_property moves the named parcels in one transaction and,
-- unless told not to:
--   * takes their land out of each old property's outline, except land a
--     parcel staying behind still covers (county parcels overlap a little
--     along shared lines, and that land is still the old property's);
--     an outline left with nothing becomes no outline;
--   * adds them to the new property's outline with
--     add_parcels_to_property_boundary (0054), which leaves out a parcel
--     the outline already covers. A new property with no outline is left
--     without one: an outline of the moved parcels alone would misdraw a
--     property whose other parcels were never outlined.
--
-- SECURITY INVOKER like the other boundary functions: RLS decides which
-- parcels and properties the caller can change. Returns how many parcels
-- moved, so the app can tell when some were not.

create or replace function public.move_parcels_to_property(
  p_parcel_ids      uuid[],
  p_property_id     uuid,
  p_adjust_outlines boolean default true
)
returns integer
language plpgsql
set search_path = public, extensions
as $$
declare
  sources uuid[];
  moving uuid[];
  moved_land geometry;
  n integer;
begin
  if not exists (select 1 from public.properties where id = p_property_id) then
    raise exception 'Property not found';
  end if;

  -- Read before the move: which parcels change property, where they come
  -- from, and their land.
  select array_agg(id), array_agg(distinct property_id),
         st_union(st_makevalid(boundary)) filter (where boundary is not null)
    into moving, sources, moved_land
    from public.parcels
   where id = any (p_parcel_ids)
     and property_id <> p_property_id;

  if moving is null then
    return 0;
  end if;

  update public.parcels
     set property_id = p_property_id
   where id = any (moving);
  get diagnostics n = row_count;

  if not p_adjust_outlines or moved_land is null or n = 0 then
    return n;
  end if;

  -- Old properties: out with the moved land, but never land a parcel
  -- still on that property covers.
  update public.properties pr
     set boundary = (
       select case when st_isempty(cut) then null
                   else st_multi(st_collectionextract(cut, 3)) end
         from (
           select st_difference(
                    st_makevalid(pr.boundary),
                    coalesce(st_difference(moved_land, kept.land), moved_land)
                  ) as cut
             from (select st_union(st_makevalid(boundary)) as land
                     from public.parcels
                    where property_id = pr.id and boundary is not null) kept
         ) c
     )
   where pr.id = any (sources)
     and pr.boundary is not null
     and st_intersects(pr.boundary, moved_land);

  -- New property: in with the moved parcels, when it has an outline.
  if exists (select 1 from public.properties where id = p_property_id and boundary is not null) then
    perform public.add_parcels_to_property_boundary(p_property_id, moving);
  end if;

  return n;
end;
$$;

revoke execute on function public.move_parcels_to_property(uuid[], uuid, boolean) from public, anon;
grant execute on function public.move_parcels_to_property(uuid[], uuid, boolean) to authenticated;
