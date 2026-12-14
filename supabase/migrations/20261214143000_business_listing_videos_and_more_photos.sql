-- Allow up to 30 photos and 2 videos (MP4/MOV/WebM, up to 50 MB) per business listing.

-- Storage: raise the per-file limit to the free-plan maximum (50 MB) and accept video types.
-- Photos stay limited to 5 MB by the site.
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf','video/mp4','video/quicktime','video/webm']
where id = 'seller-submissions';

-- Listing files: new 'video' kind.
alter table public.listing_files drop constraint listing_files_file_kind_check;
alter table public.listing_files add constraint listing_files_file_kind_check
  check (file_kind = any (array['photo'::text, 'video'::text, 'business_document'::text]));

-- Approved listing videos are public, like approved listing photos.
drop policy "public reads approved listing photos" on public.listing_files;
create policy "public reads approved listing photos" on public.listing_files
  for select to anon, authenticated using (
    file_kind = any (array['photo'::text, 'video'::text])
    and exists (select 1 from public.business_listings l
                where l.id = listing_files.listing_id and l.publication_status = 'approved')
  );

drop policy "public reads approved listing photos" on storage.objects;
create policy "public reads approved listing photos" on storage.objects
  for select to anon, authenticated using (
    bucket_id = 'seller-submissions'
    and exists (select 1 from public.listing_files f
                join public.business_listings l on l.id = f.listing_id
                where f.storage_path = objects.name
                  and f.file_kind = any (array['photo'::text, 'video'::text])
                  and l.publication_status = 'approved')
  );

-- Edit requests: photo_files may now hold up to 30 photos + 2 videos (items carry kind = 'video').
alter table public.business_listing_edit_requests drop constraint business_listing_edit_photo_count_check;
alter table public.business_listing_edit_requests add constraint business_listing_edit_photo_count_check
  check (jsonb_array_length(photo_files) between 0 and 32);

drop policy "owners submit listing edit requests" on public.business_listing_edit_requests;
create policy "owners submit listing edit requests" on public.business_listing_edit_requests
  for insert to authenticated with check (
    owner_id = (select auth.uid())
    and status = 'pending'
    and ((license_storage_path is null and license_original_name is null)
      or (license_storage_path is not null and license_original_name is not null
          and split_part(license_storage_path, '/', 1) = owner_id::text
          and nullif(trim(license_original_name), '') is not null))
    and jsonb_array_length(coalesce(proposed_changes -> 'remove_photo_paths', '[]'::jsonb)) <= 32
    and not exists (
      select 1 from jsonb_array_elements_text(coalesce(business_listing_edit_requests.proposed_changes -> 'remove_photo_paths', '[]'::jsonb)) removed(path)
      where not exists (
        select 1 from public.listing_files f
        where f.listing_id = business_listing_edit_requests.listing_id
          and f.owner_id = (select auth.uid())
          and f.file_kind = any (array['photo'::text, 'video'::text])
          and f.storage_path = removed.path)
    )
    and not exists (
      select 1 from jsonb_array_elements(business_listing_edit_requests.photo_files) p(item)
      where coalesce(split_part(p.item ->> 'storage_path', '/', 1), '') <> business_listing_edit_requests.owner_id::text
         or nullif(trim(p.item ->> 'original_name'), '') is null
         or coalesce(p.item ->> 'kind', 'photo') not in ('photo', 'video'))
    and exists (
      select 1 from public.business_listings l
      where l.id = business_listing_edit_requests.listing_id
        and l.owner_id = (select auth.uid())
        and l.publication_status = 'approved')
  );

create or replace function public.review_business_listing_edit(p_request_id uuid, p_action text, p_admin_note text default ''::text)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  edit_request public.business_listing_edit_requests%rowtype;
  changes jsonb;
  removed_photo_paths text[];
  final_photo_count integer;
  final_video_count integer;
begin
  if not public.is_marketplace_admin() then
    raise exception 'Administrator access is required';
  end if;

  select * into edit_request
  from public.business_listing_edit_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Edit request was not found';
  end if;
  if edit_request.status <> 'pending' then
    raise exception 'Edit request has already been reviewed';
  end if;

  if p_action = 'approve' then
    changes := edit_request.proposed_changes;
    update public.business_listings
    set industry = changes->>'industry',
        state = changes->>'location',
        area = changes->>'area',
        asking_price = (changes->>'price')::numeric,
        annual_revenue = (changes->>'revenue')::numeric,
        annual_profit = (changes->>'profit')::numeric,
        employees = nullif(nullif(changes->>'employees', 'N/A'), '')::integer,
        years_operating = coalesce(nullif(changes->>'age', '')::numeric, 0),
        description = coalesce(changes->>'desc', ''),
        updated_at = now()
    where id = edit_request.listing_id and publication_status = 'approved';

    if not found then
      raise exception 'The listing is no longer approved';
    end if;

    update public.business_listing_private
    set business_name = changes->>'name'
    where listing_id = edit_request.listing_id and owner_id = edit_request.owner_id;

    if edit_request.license_storage_path is not null then
      delete from public.listing_files
      where listing_id = edit_request.listing_id
        and file_kind = 'business_document'
        and document_kind = 'biz_reg';

      insert into public.listing_files
        (listing_id, owner_id, file_kind, document_kind, storage_path, original_name)
      values
        (edit_request.listing_id, edit_request.owner_id, 'business_document', 'biz_reg',
         edit_request.license_storage_path, edit_request.license_original_name);
    end if;

    removed_photo_paths := array(
      select jsonb_array_elements_text(coalesce(changes->'remove_photo_paths', '[]'::jsonb))
    );
    if cardinality(removed_photo_paths) > 0 then
      delete from public.listing_files
      where listing_id = edit_request.listing_id
        and owner_id = edit_request.owner_id
        and file_kind in ('photo', 'video')
        and storage_path = any(removed_photo_paths);
    end if;

    if jsonb_array_length(edit_request.photo_files) > 0 then
      insert into public.listing_files
        (listing_id, owner_id, file_kind, document_kind, storage_path, original_name)
      select edit_request.listing_id, edit_request.owner_id,
             case when p.item->>'kind' = 'video' then 'video' else 'photo' end, null,
             p.item->>'storage_path', p.item->>'original_name'
      from jsonb_array_elements(edit_request.photo_files) as p(item);
    end if;

    if cardinality(removed_photo_paths) > 0 or jsonb_array_length(edit_request.photo_files) > 0 then
      select count(*) filter (where file_kind = 'photo'), count(*) filter (where file_kind = 'video')
      into final_photo_count, final_video_count
      from public.listing_files
      where listing_id = edit_request.listing_id;
      if final_photo_count < 2 or final_photo_count > 30 then
        raise exception 'A listing must have between 2 and 30 photos after edits';
      end if;
      if final_video_count > 2 then
        raise exception 'A listing can have at most 2 videos after edits';
      end if;
    end if;

    update public.business_listing_edit_requests
    set status = 'approved', admin_note = coalesce(p_admin_note, ''),
        reviewed_at = now(), reviewed_by = (select auth.uid())
    where id = p_request_id;
  elsif p_action = 'reject' then
    update public.business_listing_edit_requests
    set status = 'rejected', admin_note = coalesce(p_admin_note, ''),
        reviewed_at = now(), reviewed_by = (select auth.uid())
    where id = p_request_id;
  else
    raise exception 'Action must be approve or reject';
  end if;
end;
$function$;
