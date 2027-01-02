-- Hostavation Request-to-Book lifecycle
-- Request-to-book: 24-hour host review hold -> host accepts -> 35-minute guest payment hold -> paid confirmation.
-- Instant booking: 35-minute guest payment hold -> paid confirmation.
-- Host decisions are atomic, scoped to the authenticated host's authorized listings, and audited.

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  -- 1) Set the initial hold based on listing booking mode.
  select pg_get_functiondef('public.hv_create_homes_booking_v2(uuid,date,date,integer,text)'::regprocedure)
    into v_definition;
  v_old := 'v_now+interval ''35 minutes''';
  v_new := 'case when v_listing.booking_mode = ''request_to_book'' then v_now + interval ''24 hours'' else v_now + interval ''35 minutes'' end';
  if position(v_old in v_definition)=0 then
    raise exception 'Expected 35-minute hold expression not found in hv_create_homes_booking_v2';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  -- accommodation_net is a STORED generated column (accommodation_gross - discount_amount);
  -- remove it from the INSERT target and values to avoid PostgreSQL generated-column errors.
  v_old := 'accommodation_gross,discount_amount,accommodation_net,cleaning_amount,addons_amount,taxes_amount,fees_amount,';
  v_new := 'accommodation_gross,discount_amount,cleaning_amount,addons_amount,taxes_amount,fees_amount,';
  if position(v_old in v_definition)=0 then raise exception 'Generated accommodation_net column target not found'; end if;
  v_definition := replace(v_definition,v_old,v_new);
  v_old := 'round(v_gross+v_extra,2),v_discount,round(v_gross+v_extra-v_discount,2),v_cleaning,0,0,v_security,v_total,';
  v_new := 'round(v_gross+v_extra,2),v_discount,v_cleaning,0,0,v_security,v_total,';
  if position(v_old in v_definition)=0 then raise exception 'Generated accommodation_net value not found'; end if;
  v_definition := replace(v_definition,v_old,v_new);
  v_definition := replace(v_definition,'b.booking_status in (''confirmed'',''checked_in'')','(b.booking_status in (''confirmed'',''checked_in'') or (b.booking_status=''accepted'' and b.pending_expires_at>v_now))');
  execute v_definition;

  -- 2) Permit payment confirmation only for instant/pending or request-to-book/accepted.
  select pg_get_functiondef('public.hv_confirm_homes_booking_payment(uuid,text,text,numeric,text,text,jsonb)'::regprocedure)
    into v_definition;
  if position('v_payment_id uuid;' in v_definition)=0 then
    raise exception 'Could not locate payment variable in hv_confirm_homes_booking_payment';
  end if;
  v_definition := replace(v_definition,'v_payment_id uuid;','v_payment_id uuid;' || E'\n  v_booking_mode text;');
  v_old := E'  if not found or v_booking.source <> ''homes'' then\n    raise exception ''Homes booking not found'' using errcode=''P0002'';\n  end if;';
  v_new := v_old || E'\n\n  select l.booking_mode into v_booking_mode\n  from public.marketplace_listings l where l.id=v_booking.listing_id;';
  if position(v_old in v_definition)=0 then
    raise exception 'Could not locate booking source validation in payment confirmation';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  v_old := E'  if v_booking.booking_status <> ''pending'' then\n    raise exception ''Booking is not pending'' using errcode=''55000'';\n  end if;';
  v_new := E'  if not ((v_booking_mode=''instant'' and v_booking.booking_status=''pending'')\n       or (v_booking_mode=''request_to_book'' and v_booking.booking_status=''accepted'')) then\n    raise exception ''Booking is not approved for payment'' using errcode=''55000'';\n  end if;';
  if position(v_old in v_definition)=0 then
    raise exception 'Could not locate pending status check in payment confirmation';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  v_definition := replace(v_definition,'b.booking_status in (''confirmed'',''checked_in'')','(b.booking_status in (''confirmed'',''checked_in'') or (b.booking_status=''accepted'' and b.pending_expires_at>v_now))');
  v_definition := replace(v_definition,'b.booking_status=''pending'' and','v_booking_mode=''instant'' and b.booking_status=''pending'' and');
  v_definition := replace(v_definition,'p_booking_id,''booking'',''pending'',''confirmed'',null','p_booking_id,''booking'',v_booking.booking_status,''confirmed'',null');
  execute v_definition;

  -- 3) Accepted requests continue to block availability until paid or expired.
  select pg_get_functiondef('public.hv_homes_public_availability(uuid)'::regprocedure)
    into v_definition;
  v_old := 'b.booking_status in (''confirmed'',''checked_in'')';
  if position(v_old in v_definition)=0 then
    raise exception 'Could not locate booking availability status filter';
  end if;
  v_definition := replace(v_definition,v_old,'(b.booking_status in (''confirmed'',''checked_in'') or (b.booking_status=''accepted'' and b.pending_expires_at>now()))');
  execute v_definition;

  -- 4) Include booking mode in the host feed and distinguish host review from guest payment.
  select pg_get_functiondef('public.hv_host_dashboard_bookings(integer,integer)'::regprocedure)
    into v_definition;
  v_old := 'item.value->>''listing_currency'' as listing_currency';
  v_new := v_old || E',\n      item.value->>''booking_mode'' as listing_booking_mode';
  if position(v_old in v_definition)=0 then raise exception 'Host bookings listing currency mapping not found'; end if;
  v_definition := replace(v_definition,v_old,v_new);
  v_old := 'b.id,b.listing_id,s.title as listing_title,s.listing_currency,';
  v_new := 'b.id,b.listing_id,s.title as listing_title,s.listing_currency,s.listing_booking_mode,';
  if position(v_old in v_definition)=0 then raise exception 'Host bookings listing projection not found'; end if;
  v_definition := replace(v_definition,v_old,v_new);
  v_old := '''listing_currency'',b.listing_currency,''source'',b.source,';
  v_new := '''listing_currency'',b.listing_currency,''listing_booking_mode'',b.listing_booking_mode,''source'',b.source,';
  if position(v_old in v_definition)=0 then raise exception 'Host bookings JSON projection not found'; end if;
  v_definition := replace(v_definition,v_old,v_new);
  v_old := '''pending'',count(*) filter(where booking_status=''pending'' and (pending_expires_at is null or pending_expires_at>now())),';
  v_new := '''pending'',count(*) filter(where booking_status=''pending'' and listing_booking_mode=''request_to_book'' and (pending_expires_at is null or pending_expires_at>now())),'
    || E'\n      '
    || '''awaiting_payment'',count(*) filter(where payment_status=''unpaid'' and ((booking_status=''accepted'' and listing_booking_mode=''request_to_book'') or (booking_status=''pending'' and listing_booking_mode=''instant'')) and pending_expires_at>now()),';
  if position(v_old in v_definition)=0 then raise exception 'Host booking summary pending metric not found'; end if;
  v_definition := replace(v_definition,v_old,v_new);
  execute v_definition;

  -- 5) Overview KPI counts only requests that genuinely need a host decision.
  select pg_get_functiondef('public.hv_host_dashboard_overview(date,date,uuid)'::regprocedure)
    into v_definition;
  v_old := E'and b.booking_status = ''pending''\n    and (b.pending_expires_at is null or b.pending_expires_at > now());';
  v_new := E'and b.booking_status = ''pending''\n    and exists (select 1 from public.marketplace_listings l where l.id=b.listing_id and l.booking_mode=''request_to_book'')\n    and (b.pending_expires_at is null or b.pending_expires_at > now());';
  if position(v_old in v_definition)=0 then raise exception 'Overview pending request KPI filter not found'; end if;
  v_definition := replace(v_definition,v_old,v_new);
  execute v_definition;
end;
$migration$;

-- The booking lifecycle needs explicit host decision states.
alter table public.booking_core
  drop constraint if exists booking_core_booking_status_check;
alter table public.booking_core
  add constraint booking_core_booking_status_check
  check (booking_status = any (array[
    'pending'::text,'accepted'::text,'confirmed'::text,'checked_in'::text,
    'completed'::text,'cancelled'::text,'rejected'::text
  ]));

create or replace function public.hv_host_review_booking(
  p_booking_id uuid,
  p_decision text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_scope jsonb;
  v_listing_id uuid;
  v_listing public.marketplace_listings%rowtype;
  v_booking public.booking_core%rowtype;
  v_now timestamptz := clock_timestamp();
  v_reason text := nullif(left(trim(coalesce(p_reason,'')),500),'');
  v_new_status text;
  v_new_expiry timestamptz;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode='28000';
  end if;
  if p_booking_id is null or p_decision is null or p_decision not in ('accept','reject') then
    raise exception 'Invalid booking decision' using errcode='22023';
  end if;

  -- The canonical scope handles Individual Hosts, Company Hosts and active co-hosts.
  v_scope := public.hv_host_dashboard_overview(null,null,null);

  select b.listing_id into v_listing_id
  from public.booking_core b
  where b.id=p_booking_id;
  if not found or v_listing_id is null then
    raise exception 'Booking not found' using errcode='P0002';
  end if;

  if not exists (
    select 1
    from jsonb_array_elements(coalesce(v_scope->'listings','[]'::jsonb)) as item(value)
    where item.value->>'id'=v_listing_id::text
  ) then
    raise exception 'Booking access denied' using errcode='42501';
  end if;

  -- Serialize host decisions against new bookings for this listing.
  select * into v_listing
  from public.marketplace_listings l
  where l.id=v_listing_id
  for update;
  if not found or v_listing.booking_mode<>'request_to_book' then
    raise exception 'This listing does not use Request to Book' using errcode='22023';
  end if;

  select * into v_booking
  from public.booking_core b
  where b.id=p_booking_id and b.listing_id=v_listing_id
  for update;
  if not found or v_booking.source<>'homes' then
    raise exception 'Homes booking not found' using errcode='P0002';
  end if;
  if v_booking.booking_status<>'pending' or v_booking.payment_status<>'unpaid' then
    raise exception 'Only unpaid pending requests can be reviewed' using errcode='55000';
  end if;
  if v_booking.pending_expires_at is null or v_booking.pending_expires_at<=v_now then
    raise exception 'The host review hold has expired' using errcode='57014';
  end if;

  if p_decision='accept' then
    -- Recheck both Marketplace bookings and the linked Hostavation property calendar.
    if exists (
      select 1 from public.booking_core b
      where b.id<>v_booking.id
        and b.listing_id=v_listing_id
        and b.check_in<v_booking.check_out
        and b.check_out>v_booking.check_in
        and (
          (b.booking_status in ('confirmed','checked_in') or (b.booking_status='accepted' and b.pending_expires_at>v_now))
          or (v_listing.booking_mode='instant' and b.booking_status='pending' and (b.pending_expires_at is null or b.pending_expires_at>v_now))
        )
    ) then
      raise exception 'Selected dates are no longer available' using errcode='23P01';
    end if;
    if v_booking.source_property_id is not null and exists (
      select 1 from public.reservations r
      where r.property_id=v_booking.source_property_id
        and r.archived_at is null
        and r.reservation_status in ('Confirmed','Checked In')
        and r.check_in<v_booking.check_out
        and r.check_out>v_booking.check_in
    ) then
      raise exception 'Selected dates are no longer available on the property calendar' using errcode='23P01';
    end if;
    v_new_status:='accepted';
    v_new_expiry:=v_now+interval '35 minutes';
  else
    v_new_status:='rejected';
    v_new_expiry:=null;
  end if;

  update public.booking_core
  set booking_status=v_new_status,
      pending_expires_at=v_new_expiry,
      updated_at=v_now
  where id=v_booking.id and booking_status='pending';

  if not found then
    raise exception 'Booking status changed before the decision could be saved' using errcode='40001';
  end if;

  insert into public.booking_status_history(
    booking_id,status_type,old_status,new_status,changed_by,reason
  ) values (
    v_booking.id,'booking','pending',v_new_status,v_uid,
    case when p_decision='accept' then 'Host accepted Request to Book'
      else coalesce(v_reason,'Host declined Request to Book') end
  );

  return jsonb_build_object(
    'success',true,
    'booking_id',v_booking.id,
    'booking_status',v_new_status,
    'payment_status',v_booking.payment_status,
    'payment_deadline',v_new_expiry,
    'reason',case when p_decision='reject' then v_reason else null end
  );
end;
$function$;

revoke all on function public.hv_host_review_booking(uuid,text,text) from public;
grant execute on function public.hv_host_review_booking(uuid,text,text) to authenticated;
