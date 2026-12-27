-- Hostavation Host Dashboard Bookings
-- Read-only booking feed scoped through the same verified host authorization as the Overview RPC.
create or replace function public.hv_host_dashboard_bookings(
  p_limit integer default 1000,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_scope jsonb;
  v_total bigint := 0;
  v_bookings jsonb := '[]'::jsonb;
  v_summary jsonb := '{}'::jsonb;
  v_limit integer := least(greatest(coalesce(p_limit,1000),1),1000);
  v_offset integer := greatest(coalesce(p_offset,0),0);
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if v_offset > 100000 then
    raise exception 'Invalid booking offset' using errcode = '22023';
  end if;

  -- Reuse the canonical host authorization and listing scope.
  v_scope := public.hv_host_dashboard_overview(null,null,null);
  if coalesce(v_scope->>'authorized','false') <> 'true' then
    raise exception 'Active Marketplace Host access required' using errcode = '42501';
  end if;

  with scoped_listings as (
    select
      (item.value->>'id')::uuid as id,
      item.value->>'title' as title,
      item.value->>'listing_currency' as listing_currency
    from jsonb_array_elements(coalesce(v_scope->'listings','[]'::jsonb)) as item(value)
  ),
  scoped_bookings as (
    select
      b.id,b.listing_id,s.title as listing_title,s.listing_currency,
      b.source,b.external_booking_id,b.guest_user_id,
      nullif(trim(p.full_name),'') as guest_name,
      b.check_in,b.check_out,b.booking_status,b.payment_status,
      b.booking_currency,b.accommodation_gross,b.accommodation_net,
      b.cleaning_amount,b.addons_amount,b.taxes_amount,b.fees_amount,
      b.total_amount,b.guest_count,b.pending_expires_at,b.created_at,b.updated_at
    from public.booking_core b
    join scoped_listings s on s.id=b.listing_id
    left join public.profiles p on p.id=b.guest_user_id
  )
  select
    count(*),
    jsonb_build_object(
      'total',count(*),
      'pending',count(*) filter(where booking_status='pending' and (pending_expires_at is null or pending_expires_at>now())),
      'upcoming',count(*) filter(where booking_status in ('confirmed','checked_in') and check_in>current_date and check_out>current_date),
      'current',count(*) filter(where booking_status in ('confirmed','checked_in') and check_in<=current_date and check_out>current_date),
      'completed',count(*) filter(where booking_status='completed' or (booking_status in ('confirmed','checked_in') and check_out<=current_date)),
      'cancelled',count(*) filter(where booking_status ilike '%cancel%' or booking_status='rejected')
    )
  into v_total,v_summary
  from scoped_bookings;

  with scoped_listings as (
    select (item.value->>'id')::uuid as id,
           item.value->>'title' as title,
           item.value->>'listing_currency' as listing_currency
    from jsonb_array_elements(coalesce(v_scope->'listings','[]'::jsonb)) as item(value)
  ),
  scoped_bookings as (
    select
      b.id,b.listing_id,s.title as listing_title,s.listing_currency,
      b.source,b.external_booking_id,b.guest_user_id,
      nullif(trim(p.full_name),'') as guest_name,
      b.check_in,b.check_out,b.booking_status,b.payment_status,
      b.booking_currency,b.accommodation_gross,b.accommodation_net,
      b.cleaning_amount,b.addons_amount,b.taxes_amount,b.fees_amount,
      b.total_amount,b.guest_count,b.pending_expires_at,b.created_at,b.updated_at
    from public.booking_core b
    join scoped_listings s on s.id=b.listing_id
    left join public.profiles p on p.id=b.guest_user_id
    order by b.created_at desc,b.id desc
    limit v_limit offset v_offset
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',b.id,'listing_id',b.listing_id,'listing_title',b.listing_title,
    'listing_currency',b.listing_currency,'source',b.source,
    'external_booking_id',b.external_booking_id,'guest_user_id',b.guest_user_id,
    'guest_name',b.guest_name,'guest_count',b.guest_count,
    'check_in',b.check_in,'check_out',b.check_out,
    'booking_status',b.booking_status,'payment_status',b.payment_status,
    'booking_currency',b.booking_currency,'accommodation_gross',b.accommodation_gross,
    'accommodation_net',b.accommodation_net,'cleaning_amount',b.cleaning_amount,
    'addons_amount',b.addons_amount,'taxes_amount',b.taxes_amount,
    'fees_amount',b.fees_amount,'total_amount',b.total_amount,
    'pending_expires_at',b.pending_expires_at,
    'created_at',b.created_at,'updated_at',b.updated_at
  ) order by b.created_at desc,b.id desc),'[]'::jsonb)
  into v_bookings
  from scoped_bookings b;

  return jsonb_build_object(
    'authorized',true,
    'account_type',v_scope->>'account_type',
    'total_count',v_total,
    'returned_count',jsonb_array_length(v_bookings),
    'limit',v_limit,
    'offset',v_offset,
    'truncated',v_total>v_limit,
    'summary',v_summary,
    'bookings',v_bookings
  );
end;
$function$;

revoke all on function public.hv_host_dashboard_bookings(integer,integer) from public;
grant execute on function public.hv_host_dashboard_bookings(integer,integer) to authenticated;
