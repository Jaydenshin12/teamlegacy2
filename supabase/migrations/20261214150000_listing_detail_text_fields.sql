-- Sellers write their own overview, highlights, succession context and
-- "included in the transition" text instead of fixed placeholder copy.
alter table public.business_listings
  add column if not exists overview text not null default '',
  add column if not exists highlights text not null default '',
  add column if not exists succession_context text not null default '',
  add column if not exists included_assets text not null default '';

alter table public.business_listings
  add constraint business_listings_overview_length check (char_length(overview) <= 3000),
  add constraint business_listings_highlights_length check (char_length(highlights) <= 2000),
  add constraint business_listings_succession_context_length check (char_length(succession_context) <= 3000),
  add constraint business_listings_included_assets_length check (char_length(included_assets) <= 3000);

grant insert (overview, highlights, succession_context, included_assets)
  on public.business_listings to authenticated;

-- Approved edits now carry the four text fields, and an edit to a listing that
-- is still awaiting review ("Edit pending listing") can be approved too. Requests made before this
-- change have no such keys, so they keep the listing's current text.
create or replace function public.review_business_listing_edit(p_request_id uuid, p_action text, p_admin_note text default '')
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
        overview = coalesce(changes->>'overview', overview),
        highlights = coalesce(changes->>'highlights', highlights),
        succession_context = coalesce(changes->>'succession_context', succession_context),
        included_assets = coalesce(changes->>'included_assets', included_assets),
        updated_at = now()
    where id = edit_request.listing_id and publication_status in ('approved', 'pending');

    if not found then
      raise exception 'The listing is no longer approved or awaiting review';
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
      select count(*) into final_photo_count
      from public.listing_files
      where listing_id = edit_request.listing_id and file_kind = 'photo';
      if final_photo_count < 2 then
        raise exception 'A listing must keep at least 2 photos after edits';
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

-- Resubmitting a declined listing can also update the four text fields.
-- A null value keeps the current text, so older callers still work.
drop function if exists public.resubmit_rejected_business_listing(uuid, text, text, text, text, numeric, numeric, numeric, integer, numeric, text);
create function public.resubmit_rejected_business_listing(
  p_listing_id uuid, p_business_name text, p_industry text, p_state text, p_area text,
  p_asking_price numeric, p_annual_revenue numeric, p_annual_profit numeric,
  p_employees integer, p_years_operating numeric, p_description text,
  p_overview text default null, p_highlights text default null,
  p_succession_context text default null, p_included_assets text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_owner_id uuid := auth.uid();
begin
  if v_owner_id is null then
    raise exception 'Sign in to resubmit a listing.';
  end if;
  if nullif(trim(p_business_name), '') is null
    or nullif(trim(p_industry), '') is null
    or nullif(trim(p_state), '') is null
    or nullif(trim(p_area), '') is null then
    raise exception 'Complete the business name, industry, state, and area.';
  end if;
  if p_asking_price is null or p_asking_price <= 0
    or p_annual_revenue is null or p_annual_revenue <= 0
    or p_annual_profit is null
    or p_years_operating is null or p_years_operating < 0
    or (p_employees is not null and p_employees < 0) then
    raise exception 'Check the price, revenue, profit, years operating, and employees.';
  end if;

  update public.business_listings
  set anonymous_title = trim(p_industry) || ' business in ' || trim(p_area),
      industry = trim(p_industry),
      state = trim(p_state),
      area = trim(p_area),
      asking_price = p_asking_price,
      annual_revenue = p_annual_revenue,
      annual_profit = p_annual_profit,
      employees = p_employees,
      years_operating = p_years_operating,
      description = coalesce(trim(p_description), ''),
      overview = coalesce(trim(p_overview), overview),
      highlights = coalesce(trim(p_highlights), highlights),
      succession_context = coalesce(trim(p_succession_context), succession_context),
      included_assets = coalesce(trim(p_included_assets), included_assets),
      publication_status = 'pending',
      updated_at = now()
  where id = p_listing_id
    and owner_id = v_owner_id
    and publication_status = 'rejected';

  if not found then
    raise exception 'Only the owner can resubmit a declined listing.';
  end if;

  update public.business_listing_private
  set business_name = trim(p_business_name)
  where listing_id = p_listing_id
    and owner_id = v_owner_id;

  if not found then
    raise exception 'The private business details could not be updated.';
  end if;
end;
$function$;

revoke all on function public.resubmit_rejected_business_listing(uuid, text, text, text, text, numeric, numeric, numeric, integer, numeric, text, text, text, text, text) from public, anon;
grant execute on function public.resubmit_rejected_business_listing(uuid, text, text, text, text, numeric, numeric, numeric, integer, numeric, text, text, text, text, text) to authenticated;
