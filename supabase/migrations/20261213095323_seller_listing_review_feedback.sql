create table if not exists public.business_listing_review_notes (
  listing_id uuid primary key references public.business_listings(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  admin_note text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.business_listing_review_notes enable row level security;
revoke all on table public.business_listing_review_notes from public, anon, authenticated;
grant select, insert, update on table public.business_listing_review_notes to authenticated;

drop policy if exists "owners and admins read listing review notes" on public.business_listing_review_notes;
create policy "owners and admins read listing review notes"
on public.business_listing_review_notes
for select
to authenticated
using (
  owner_id = (select auth.uid())
  or (select public.is_marketplace_admin())
);

drop policy if exists "admins insert listing review notes" on public.business_listing_review_notes;
create policy "admins insert listing review notes"
on public.business_listing_review_notes
for insert
to authenticated
with check ((select public.is_marketplace_admin()));

drop policy if exists "admins update listing review notes" on public.business_listing_review_notes;
create policy "admins update listing review notes"
on public.business_listing_review_notes
for update
to authenticated
using ((select public.is_marketplace_admin()))
with check ((select public.is_marketplace_admin()));

create index if not exists business_listing_review_notes_owner_id_idx
on public.business_listing_review_notes(owner_id);
