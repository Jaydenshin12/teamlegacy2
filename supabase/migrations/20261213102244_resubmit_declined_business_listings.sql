create or replace function public.resubmit_rejected_business_listing(
  p_listing_id uuid,
  p_business_name text,
  p_industry text,
  p_state text,
  p_area text,
  p_asking_price numeric,
  p_annual_revenue numeric,
  p_annual_profit numeric,
  p_employees integer,
  p_years_operating numeric,
  p_description text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

revoke all on function public.resubmit_rejected_business_listing(uuid,text,text,text,text,numeric,numeric,numeric,integer,numeric,text) from public, anon, authenticated;
grant execute on function public.resubmit_rejected_business_listing(uuid,text,text,text,text,numeric,numeric,numeric,integer,numeric,text) to authenticated;
