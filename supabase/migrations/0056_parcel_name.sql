-- 0056: a parcel's name, in the owner's words.
--
-- A tax statement lists parcels by number ("07-06-24-0-000-006.000"),
-- and the Property Taxes page said which account a bill was on but not
-- which land it was for. Owners have long kept a property tax list with
-- a description beside every parcel ("River North - Field", "S. Hill
-- Field", "Front, Around Shop, Dwight House, Farm House"), so a bill can
-- be read as land. This column holds that name. It is optional: a parcel
-- without one is shown by its number and property, as before.

-- PostGIS lives in the extensions schema (st_asgeojson below).
set search_path = public, extensions;

alter table public.parcels add column if not exists name text
  check (name is null or (length(btrim(name)) between 1 and 160));

comment on column public.parcels.name is
  'The owner''s name for the parcel (e.g. "River North - Field"), shown beside the parcel number on tax statements and parcel pages. Optional.';

-- The geo view gains the column (appended, so create or replace is
-- allowed). The map's edit panel saves every field it shows, so the view
-- has to carry the name or an edit there would blank it.
create or replace view public.parcels_geo with (security_invoker = true) as
select id, organization_id, property_id, parcel_number, county, notes, acres,
       st_asgeojson(boundary)::json as boundary_geojson, created_at, updated_at,
       deeded_acres, source, name
from public.parcels;
