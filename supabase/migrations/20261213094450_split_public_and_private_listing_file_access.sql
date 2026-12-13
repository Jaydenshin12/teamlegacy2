drop policy if exists "owners and admins read listing files" on public.listing_files;
drop policy if exists "public reads approved listing photos" on public.listing_files;

create policy "public reads approved listing photos"
on public.listing_files
for select
to anon, authenticated
using (
  file_kind = 'photo'
  and exists (
    select 1
    from public.business_listings l
    where l.id = listing_files.listing_id
      and l.publication_status = 'approved'
  )
);

create policy "owners and admins read listing files"
on public.listing_files
for select
to authenticated
using (
  owner_id = (select auth.uid())
  or (select public.is_marketplace_admin())
);

drop policy if exists "owners and admins read seller files" on storage.objects;
drop policy if exists "public reads approved listing photos" on storage.objects;

create policy "public reads approved listing photos"
on storage.objects
for select
to anon, authenticated
using (
  bucket_id = 'seller-submissions'
  and exists (
    select 1
    from public.listing_files f
    join public.business_listings l on l.id = f.listing_id
    where f.storage_path = objects.name
      and f.file_kind = 'photo'
      and l.publication_status = 'approved'
  )
);

create policy "owners and admins read seller files"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'seller-submissions'
  and (
    exists (
      select 1
      from public.listing_files f
      where f.storage_path = objects.name
        and (
          f.owner_id = (select auth.uid())
          or (select public.is_marketplace_admin())
        )
    )
    or exists (
      select 1
      from public.business_listing_edit_requests r
      where (
        r.owner_id = (select auth.uid())
        or (select public.is_marketplace_admin())
      )
      and (
        r.license_storage_path = objects.name
        or exists (
          select 1
          from jsonb_array_elements(r.photo_files) p(item)
          where p.item ->> 'storage_path' = objects.name
        )
      )
    )
  )
);