-- Fixes found in the live site check on 2026-12-14.

-- 1. Sellers can edit a listing that is still awaiting review. The edit-request insert policy
--    only accepted approved listings, so "Edit listing" on a pending listing failed with a
--    row-level security error. The review RPC already accepts pending listings.
drop policy if exists "owners submit listing edit requests" on public.business_listing_edit_requests;
create policy "owners submit listing edit requests"
  on public.business_listing_edit_requests for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and status = 'pending'
    and (
      (license_storage_path is null and license_original_name is null)
      or (
        license_storage_path is not null
        and license_original_name is not null
        and split_part(license_storage_path, '/', 1) = owner_id::text
        and nullif(trim(license_original_name), '') is not null
      )
    )
    and not exists (
      select 1
      from jsonb_array_elements_text(coalesce(business_listing_edit_requests.proposed_changes -> 'remove_photo_paths', '[]'::jsonb)) as removed(path)
      where not exists (
        select 1 from public.listing_files f
        where f.listing_id = business_listing_edit_requests.listing_id
          and f.owner_id = (select auth.uid())
          and f.file_kind = any (array['photo', 'video'])
          and f.storage_path = removed.path
      )
    )
    and not exists (
      select 1
      from jsonb_array_elements(business_listing_edit_requests.photo_files) as p(item)
      where coalesce(split_part(p.item ->> 'storage_path', '/', 1), '') <> business_listing_edit_requests.owner_id::text
         or nullif(trim(p.item ->> 'original_name'), '') is null
         or coalesce(p.item ->> 'kind', 'photo') <> all (array['photo', 'video'])
    )
    and exists (
      select 1 from public.business_listings l
      where l.id = business_listing_edit_requests.listing_id
        and l.owner_id = (select auth.uid())
        and l.publication_status in ('approved', 'pending')
    )
  );

-- 2. Let owners see (and so delete) files in their own upload folder. Storage deletes need
--    read access, and a file whose listing or edit request was never saved had no policy
--    granting it, so the app's clean-up after a failed submission silently did nothing.
drop policy if exists "owners read own uploaded seller files" on storage.objects;
create policy "owners read own uploaded seller files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'seller-submissions'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- 3. Keep the contact email sellers enter on the listing form (private: owner and admins only).
alter table public.business_listing_private
  add column if not exists contact_email text;
alter table public.business_listing_private
  drop constraint if exists business_listing_private_contact_email_check;
alter table public.business_listing_private
  add constraint business_listing_private_contact_email_check
  check (contact_email is null or (char_length(contact_email) <= 254 and contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
