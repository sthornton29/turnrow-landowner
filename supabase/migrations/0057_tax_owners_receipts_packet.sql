-- ============================================================================
-- Turnrow Landowner: Migration 0057
-- Property taxes: who owns a tract, who paid, the receipt, and where a
-- parcel's name goes on the county's bill.
--
--   * owners: the people (or couples, or a trust) who own a share of a
--     tract and file their own tax return. Not entities: an entity holds
--     title; an owner is a person behind it who pays and deducts.
--   * property_owners: each owner's share of a property, in percent. A
--     tract held by three sisters carries three rows; a property with no
--     rows is simply its entity's.
--   * tax_payments gains paid_by_owner_id (the owner who paid the county
--     out of their own pocket; null when the entity paid) and
--     receipt_document_id (the county's receipt for the payment, a file in
--     Documents). One receipt file can cover many payments: a master
--     receipt lists every bill one check paid.
--   * tax_reimbursements: a co-owner paying the owner who paid the county
--     for their share of one payment.
--   * tax_statements.source_pages: which pages of the uploaded file are
--     this statement (a file can hold many). located_at: when the pages
--     were last searched for parcel blocks.
--   * tax_statement_lines.note_*: where on the stored bill the owner's
--     name for the parcel is written when a copy is made for the
--     courthouse (page of the file, and a position as fractions of the
--     page). Found by the tax_locate read; see lib/taxLocate.ts.
-- Run after 0056.
-- ============================================================================

set search_path = public, extensions;

-- ---------------------------------------------------------------- 1. owners
create table public.owners (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null check (length(btrim(name)) between 1 and 120),
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organization_id)
);

-- One owner per name in an organization, whatever the capitals or spaces.
create unique index owners_org_name_key on public.owners (organization_id, lower(btrim(name)));

create trigger set_updated_at before update on public.owners
  for each row execute function private.set_updated_at();

alter table public.owners enable row level security;
create policy owners_all on public.owners for all to authenticated
  using (organization_id = private.user_org_id())
  with check (organization_id = private.user_org_id());
-- Every member can read the names (they label payments the member can
-- already see); only an admin adds, renames or removes an owner.
create policy owners_admin_insert on public.owners
  as restrictive for insert to authenticated
  with check ((select private.user_is_admin()));
create policy owners_admin_update on public.owners
  as restrictive for update to authenticated
  using ((select private.user_is_admin()))
  with check ((select private.user_is_admin()));
create policy owners_admin_delete on public.owners
  as restrictive for delete to authenticated
  using ((select private.user_is_admin()));

-- ---------------------------------------------------------------- 2. shares of a property
create table public.property_owners (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  property_id      uuid not null,
  owner_id         uuid not null,
  share_pct        numeric(7, 4) not null check (share_pct > 0 and share_pct <= 100),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (property_id, owner_id),
  foreign key (property_id, organization_id)
    references public.properties (id, organization_id) on delete cascade,
  foreign key (owner_id, organization_id)
    references public.owners (id, organization_id) on delete cascade
);

create index property_owners_property_idx on public.property_owners (property_id);
create index property_owners_owner_idx    on public.property_owners (owner_id);

create trigger set_updated_at before update on public.property_owners
  for each row execute function private.set_updated_at();

alter table public.property_owners enable row level security;
create policy property_owners_all on public.property_owners for all to authenticated
  using (organization_id = private.user_org_id())
  with check (organization_id = private.user_org_id());
-- Read follows the property; only an admin changes who owns what.
create policy property_owners_entity_scope on public.property_owners
  as restrictive for all to authenticated
  using ((select private.user_is_admin())
         or property_id = any((select private.user_accessible_property_ids())::uuid[]))
  with check ((select private.user_is_admin()));
create policy property_owners_admin_delete on public.property_owners
  as restrictive for delete to authenticated
  using ((select private.user_is_admin()));

-- ---------------------------------------------------------------- 3. who paid, and the receipt
alter table public.tax_payments
  add column if not exists paid_by_owner_id    uuid,
  add column if not exists receipt_document_id uuid references public.documents (id) on delete set null;

-- Composite-FK target for tax_reimbursements.
alter table public.tax_payments
  add constraint tax_payments_id_org_key unique (id, organization_id);

-- Removing an owner leaves the payment, without a payer.
alter table public.tax_payments
  add constraint tax_payments_paid_by_owner_fkey
  foreign key (paid_by_owner_id, organization_id)
  references public.owners (id, organization_id)
  on delete set null (paid_by_owner_id);

create index tax_payments_paid_by_idx on public.tax_payments (paid_by_owner_id);
create index tax_payments_receipt_idx on public.tax_payments (receipt_document_id);

comment on column public.tax_payments.paid_by_owner_id is
  'The owner who paid the county personally. Null when the entity paid.';
comment on column public.tax_payments.receipt_document_id is
  'The receipt for this payment (documents row, doc_type tax_receipt). One receipt can cover many payments.';

-- ---------------------------------------------------------------- 4. reimbursements between owners
create table public.tax_reimbursements (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  tax_payment_id   uuid not null,
  owner_id         uuid not null,          -- the co-owner who paid their share back
  amount           numeric(14, 2) not null check (amount > 0),
  paid_date        date not null,
  method           text,                   -- e.g. "check 2210"
  memo             text,
  created_at       timestamptz not null default now(),
  foreign key (tax_payment_id, organization_id)
    references public.tax_payments (id, organization_id) on delete cascade,
  foreign key (owner_id, organization_id)
    references public.owners (id, organization_id) on delete cascade
);

create index tax_reimbursements_payment_idx on public.tax_reimbursements (tax_payment_id);
create index tax_reimbursements_owner_idx   on public.tax_reimbursements (owner_id);

alter table public.tax_reimbursements enable row level security;
create policy tax_reimbursements_all on public.tax_reimbursements for all to authenticated
  using (organization_id = private.user_org_id())
  with check (organization_id = private.user_org_id());
-- Money between family members: admins only, to read or to write.
create policy tax_reimbursements_entity_scope on public.tax_reimbursements
  as restrictive for all to authenticated
  using ((select private.user_is_admin()))
  with check ((select private.user_is_admin()));

-- ---------------------------------------------------------------- 5. pages and name positions
alter table public.tax_statements
  add column if not exists source_pages integer[],
  add column if not exists located_at   timestamptz;

comment on column public.tax_statements.source_pages is
  'Pages of the uploaded file that are this statement, 1-based, in order. Null until known (uploads before 0057 learn them from the locate read).';
comment on column public.tax_statements.located_at is
  'When the statement''s pages were last searched for its parcel blocks (tax_locate).';

alter table public.tax_statement_lines
  add column if not exists note_page  integer,
  add column if not exists note_x     numeric(7, 5) check (note_x is null or (note_x >= 0 and note_x <= 1)),
  add column if not exists note_y     numeric(7, 5) check (note_y is null or (note_y >= 0 and note_y <= 1)),
  add column if not exists note_width numeric(7, 5) check (note_width is null or (note_width >= 0 and note_width <= 1));

comment on column public.tax_statement_lines.note_page is
  'Page of the stored bill file (1-based) where this parcel''s block is printed.';
comment on column public.tax_statement_lines.note_x is
  'Where the owner''s name for the parcel is written on that page: left end, as a fraction of the page width.';
comment on column public.tax_statement_lines.note_y is
  'Vertical middle of the name, as a fraction of the page height from the top.';
comment on column public.tax_statement_lines.note_width is
  'Blank width to the right of note_x, as a fraction of the page width.';
