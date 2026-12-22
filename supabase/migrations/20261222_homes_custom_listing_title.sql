-- Hostavation: custom Homes listing title for company property publishing
-- Keeps the existing 8-argument RPC intact for backward compatibility.
create or replace function public.hv_publish_company_property_to_homes(
  p_property_id uuid,
  p_nightly_price numeric,
  p_currency text default 'EGP',
  p_weekend_price numeric default null,
  p_cleaning_fee numeric default 0,
  p_minimum_nights integer default 1,
  p_maximum_nights integer default 365,
  p_booking_mode text default 'anytime',
  p_listing_title text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_company_id uuid;
  v_title text := btrim(coalesce(p_listing_title, ''));
  v_result jsonb;
  v_listing_id uuid;
  v_previous_title text;
  v_status text;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;
  select p.company_id into v_company_id
  from public.profiles p
  where p.id=v_actor and p.is_active=true and p.role in ('owner','admin');
  if v_company_id is null then
    raise exception 'Only active company owners and admins can publish properties' using errcode='42501';
  end if;
  if v_title = '' then
    raise exception 'Enter a listing title for Homes' using errcode='22023';
  end if;
  if char_length(v_title) > 100 then
    raise exception 'Listing title must be 100 characters or fewer' using errcode='22023';
  end if;

  select l.title into v_previous_title
  from public.marketplace_listings l
  where l.source_property_id=p_property_id and l.company_id=v_company_id
  for update;

  v_result := public.hv_publish_company_property_to_homes(
    p_property_id,p_nightly_price,p_currency,p_weekend_price,p_cleaning_fee,
    p_minimum_nights,p_maximum_nights,p_booking_mode
  );
  v_listing_id := (v_result->>'listing_id')::uuid;
  v_status := v_result->>'publication_status';
  if v_previous_title is distinct from v_title then
    v_status := 'pending_review';
  end if;

  update public.marketplace_listings l
  set title=v_title,
      listing_data=jsonb_set(l.listing_data,'{basic_information,title}',to_jsonb(v_title),true),
      publication_status=v_status,
      submitted_at=case when v_status='pending_review' and v_previous_title is distinct from v_title then now() else l.submitted_at end,
      updated_at=now()
  where l.id=v_listing_id and l.company_id=v_company_id;

  return v_result || jsonb_build_object('publication_status',v_status,'listing_title',v_title);
end;
$function$;
revoke all on function public.hv_publish_company_property_to_homes(uuid,numeric,text,numeric,numeric,integer,integer,text,text) from public, anon;
grant execute on function public.hv_publish_company_property_to_homes(uuid,numeric,text,numeric,numeric,integer,integer,text,text) to authenticated;
