-- Hostavation Host Dashboard Overview
-- Read-only, user-scoped dashboard payload for Individual, Company and Co-host accounts.
create or replace function public.hv_host_dashboard_overview(
  p_period_start date default null,
  p_period_end date default null,
  p_listing_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_company_id uuid;
  v_role text;
  v_profile_active boolean := false;
  v_individual_active boolean := false;
  v_company_active boolean := false;
  v_cohost_active boolean := false;
  v_account_type text;
  v_start date := coalesce(p_period_start, current_date - 29);
  v_end date := coalesce(p_period_end, current_date);
  v_listings jsonb := '[]'::jsonb;
  v_listing_stats jsonb := '[]'::jsonb;
  v_recent jsonb := '[]'::jsonb;
  v_upcoming jsonb := '[]'::jsonb;
  v_currency_totals jsonb := '[]'::jsonb;
  v_booking_count bigint := 0;
  v_pending_count bigint := 0;
  v_upcoming_count bigint := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if v_start > v_end or v_end - v_start > 366 then
    raise exception 'Invalid reporting period' using errcode = '22023';
  end if;

  select p.company_id, p.role, p.is_active
    into v_company_id, v_role, v_profile_active
  from public.profiles p
  where p.id = v_uid;

  select exists (
    select 1 from public.marketplace_host_accounts h
    where h.user_id = v_uid and h.status = 'active'
  ) into v_individual_active;

  if v_company_id is not null and v_profile_active is true
     and v_role in ('owner','admin') then
    select exists (
      select 1
      from public.marketplace_company_host_accounts ch
      join public.companies c on c.id = ch.company_id
      where ch.company_id = v_company_id
        and ch.status = 'active'
        and c.is_active is true
    ) into v_company_active;
  end if;

  select exists (
    select 1 from public.marketplace_listing_cohosts c
    join public.profiles p on p.id = c.cohost_user_id
    where c.cohost_user_id = v_uid and c.status = 'active' and p.is_active is true
  ) into v_cohost_active;

  if not (v_individual_active or v_company_active or v_cohost_active) then
    raise exception 'Active Marketplace Host access required' using errcode = '42501';
  end if;

  v_account_type := case
    when v_company_active and not v_individual_active then 'company'
    when v_individual_active and v_company_active then 'individual_company'
    when v_individual_active then 'individual'
    else 'cohost'
  end;

  with scoped_listings as (
    select l.id, l.title, l.publication_status, l.booking_mode, l.listing_currency,
           l.created_at, l.listing_data
    from public.marketplace_listings l
    where (
      (v_individual_active and l.host_user_id = v_uid)
      or (v_company_active and l.company_id = v_company_id)
      or (v_cohost_active and exists (
        select 1 from public.marketplace_listing_cohosts c
        where c.listing_id = l.id and c.cohost_user_id = v_uid and c.status = 'active'
      ))
    )
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'title', s.title,
    'publication_status', s.publication_status,
    'booking_mode', s.booking_mode,
    'listing_currency', s.listing_currency,
    'created_at', s.created_at,
    'city', s.listing_data #>> '{location,city}',
    'neighborhood', s.listing_data #>> '{location,neighborhood}'
  ) order by s.created_at desc), '[]'::jsonb)
  into v_listings
  from scoped_listings s;

  with scoped_listings as (
    select l.id, l.title
    from public.marketplace_listings l
    where (
      (v_individual_active and l.host_user_id = v_uid)
      or (v_company_active and l.company_id = v_company_id)
      or (v_cohost_active and exists (
        select 1 from public.marketplace_listing_cohosts c
        where c.listing_id = l.id and c.cohost_user_id = v_uid and c.status = 'active'
      ))
    )
  )
  select count(*) into v_booking_count
  from public.booking_core b
  join scoped_listings s on s.id = b.listing_id
  where (p_listing_id is null or b.listing_id = p_listing_id)
    and b.created_at >= v_start::timestamptz
    and b.created_at < (v_end + 1)::timestamptz;

  with scoped_listings as (
    select l.id from public.marketplace_listings l
    where (
      (v_individual_active and l.host_user_id = v_uid)
      or (v_company_active and l.company_id = v_company_id)
      or (v_cohost_active and exists (
        select 1 from public.marketplace_listing_cohosts c
        where c.listing_id = l.id and c.cohost_user_id = v_uid and c.status = 'active'
      ))
    )
  )
  select count(*) into v_pending_count
  from public.booking_core b
  join scoped_listings s on s.id = b.listing_id
  where (p_listing_id is null or b.listing_id = p_listing_id)
    and b.booking_status = 'pending'
    and (b.pending_expires_at is null or b.pending_expires_at > now());

  with scoped_listings as (
    select l.id from public.marketplace_listings l
    where (
      (v_individual_active and l.host_user_id = v_uid)
      or (v_company_active and l.company_id = v_company_id)
      or (v_cohost_active and exists (
        select 1 from public.marketplace_listing_cohosts c
        where c.listing_id = l.id and c.cohost_user_id = v_uid and c.status = 'active'
      ))
    )
  )
  select count(*) into v_upcoming_count
  from public.booking_core b
  join scoped_listings s on s.id = b.listing_id
  where (p_listing_id is null or b.listing_id = p_listing_id)
    and b.booking_status in ('confirmed','checked_in')
    and b.check_in >= current_date
    and b.check_in < current_date + 15
    and b.check_out > current_date;

  with scoped_listings as (
    select l.id from public.marketplace_listings l
    where (
      (v_individual_active and l.host_user_id = v_uid)
      or (v_company_active and l.company_id = v_company_id)
      or (v_cohost_active and exists (
        select 1 from public.marketplace_listing_cohosts c
        where c.listing_id = l.id and c.cohost_user_id = v_uid and c.status = 'active'
      ))
    )
  )
  select coalesce(jsonb_agg(jsonb_build_object('currency', q.booking_currency, 'amount', q.amount)
                            order by q.booking_currency), '[]'::jsonb)
    into v_currency_totals
  from (
    select b.booking_currency, sum(coalesce(b.accommodation_net, b.accommodation_gross, 0)) as amount
    from public.booking_core b
    join scoped_listings s on s.id = b.listing_id
    where (p_listing_id is null or b.listing_id = p_listing_id)
      and b.created_at >= v_start::timestamptz
      and b.created_at < (v_end + 1)::timestamptz
      and b.booking_status in ('confirmed','checked_in','completed')
    group by b.booking_currency
  ) q;

  with scoped_listings as (
    select l.id, l.title
    from public.marketplace_listings l
    where (
      (v_individual_active and l.host_user_id = v_uid)
      or (v_company_active and l.company_id = v_company_id)
      or (v_cohost_active and exists (
        select 1 from public.marketplace_listing_cohosts c
        where c.listing_id = l.id and c.cohost_user_id = v_uid and c.status = 'active'
      ))
    )
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'title', s.title, 'bookings', coalesce(q.booking_count,0)
  ) order by coalesce(q.booking_count,0) desc, s.title), '[]'::jsonb)
  into v_listing_stats
  from scoped_listings s
  left join lateral (
    select count(*) as booking_count
    from public.booking_core b
    where b.listing_id = s.id
      and (p_listing_id is null or b.listing_id = p_listing_id)
      and b.created_at >= v_start::timestamptz
      and b.created_at < (v_end + 1)::timestamptz
  ) q on true;

  with scoped_listings as (
    select l.id, l.title
    from public.marketplace_listings l
    where (
      (v_individual_active and l.host_user_id = v_uid)
      or (v_company_active and l.company_id = v_company_id)
      or (v_cohost_active and exists (
        select 1 from public.marketplace_listing_cohosts c
        where c.listing_id = l.id and c.cohost_user_id = v_uid and c.status = 'active'
      ))
    )
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id, 'listing_id', b.listing_id, 'listing_title', s.title,
    'source', b.source, 'check_in', b.check_in, 'check_out', b.check_out,
    'booking_status', b.booking_status, 'payment_status', b.payment_status,
    'booking_currency', b.booking_currency, 'total_amount', b.total_amount,
    'created_at', b.created_at
  ) order by b.created_at desc), '[]'::jsonb)
  into v_recent
  from (
    select b.* from public.booking_core b
    join scoped_listings s on s.id = b.listing_id
    where (p_listing_id is null or b.listing_id = p_listing_id)
    order by b.created_at desc
    limit 8
  ) b
  join scoped_listings s on s.id = b.listing_id;

  with scoped_listings as (
    select l.id, l.title
    from public.marketplace_listings l
    where (
      (v_individual_active and l.host_user_id = v_uid)
      or (v_company_active and l.company_id = v_company_id)
      or (v_cohost_active and exists (
        select 1 from public.marketplace_listing_cohosts c
        where c.listing_id = l.id and c.cohost_user_id = v_uid and c.status = 'active'
      ))
    )
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id, 'listing_id', b.listing_id, 'listing_title', s.title,
    'source', b.source, 'check_in', b.check_in, 'check_out', b.check_out,
    'booking_status', b.booking_status, 'payment_status', b.payment_status,
    'booking_currency', b.booking_currency, 'total_amount', b.total_amount
  ) order by b.check_in asc), '[]'::jsonb)
  into v_upcoming
  from (
    select b.* from public.booking_core b
    join scoped_listings s on s.id = b.listing_id
    where (p_listing_id is null or b.listing_id = p_listing_id)
      and b.booking_status in ('confirmed','checked_in')
      and b.check_in >= current_date
      and b.check_in < current_date + 15
      and b.check_out > current_date
    order by b.check_in asc
    limit 8
  ) b
  join scoped_listings s on s.id = b.listing_id;

  return jsonb_build_object(
    'authorized', true,
    'account_type', v_account_type,
    'period_start', v_start,
    'period_end', v_end,
    'summary', jsonb_build_object(
      'active_listings', (select count(*) from jsonb_array_elements(v_listings) as elem(value) where elem.value->>'publication_status' = 'published'),
      'total_bookings', v_booking_count,
      'pending_requests', v_pending_count,
      'upcoming_stays_14d', v_upcoming_count
    ),
    'currency_totals', v_currency_totals,
    'listings', v_listings,
    'listing_performance', v_listing_stats,
    'recent_bookings', v_recent,
    'upcoming_bookings', v_upcoming
  );
end;
$function$;

revoke all on function public.hv_host_dashboard_overview(date,date,uuid) from public;
grant execute on function public.hv_host_dashboard_overview(date,date,uuid) to authenticated;
