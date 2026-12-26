CREATE OR REPLACE FUNCTION public.hv_public_published_homes()
 RETURNS TABLE(id uuid, title text, listing_currency text, booking_mode text, listing_data jsonb, company_name text, source_property_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select
   l.id,
   l.title,
   l.listing_currency,
   l.booking_mode,
   (
     (l.listing_data
       #- '{location,street_address}'
       #- '{location,address}'
       #- '{location,latitude}'
       #- '{location,longitude}')
     || jsonb_build_object(
       'host_profile', jsonb_strip_nulls(jsonb_build_object('full_name', hp.full_name)),
       'property_record', jsonb_strip_nulls(jsonb_build_object(
         'bedrooms', pd.bedrooms,
         'bathrooms', pd.bathrooms,
         'area_sqm', pd.area_sqm,
         'floor_number', pd.floor_number,
         'description', nullif(pd.description,'')
       )),
       'host_company', c.name
     )
   ) as listing_data,
   c.name,
   l.source_property_id
 from public.marketplace_listings l
 left join public.companies c on c.id=l.company_id
 left join public.profiles hp on hp.id=l.host_user_id and hp.is_active=true
 left join public.property_details pd on pd.property_id=l.source_property_id
 where l.publication_status='published'
 order by l.created_at desc
$function$
;

CREATE OR REPLACE FUNCTION public.hv_homes_public_availability(p_listing_id uuid)
 RETURNS TABLE(check_in date, check_out date, source text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select b.check_in,b.check_out,b.source
 from public.booking_core b
 join public.marketplace_listings l on l.id=b.listing_id
 where l.id=p_listing_id
   and l.publication_status='published'
   and (
     b.booking_status in ('confirmed','checked_in')
     or (b.booking_status='pending' and (b.pending_expires_at is null or b.pending_expires_at>now()))
   )
 union all
 select r.check_in,r.check_out,coalesce(r.booking_source,'Hostavation')
 from public.marketplace_listings l
 join public.reservations r on r.property_id=l.source_property_id
 where l.id=p_listing_id
   and l.publication_status='published'
   and l.source_property_id is not null
   and r.archived_at is null
   and r.reservation_status in ('Confirmed','Checked In')
 union all
 select d::date,(d::date + 1),'blocked'
 from public.marketplace_listings l
 cross join lateral jsonb_array_elements_text(coalesce(l.listing_data->'availability'->'blocked_dates','[]'::jsonb)) d
 where l.id=p_listing_id and l.publication_status='published'
$function$
;

CREATE OR REPLACE FUNCTION public.hv_create_homes_booking_v2(p_listing_id uuid, p_check_in date, p_check_out date, p_guest_count integer, p_idempotency_key text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_uid uuid := (select auth.uid());
 v_listing public.marketplace_listings%rowtype;
 v_data jsonb;
 v_basic jsonb;
 v_price jsonb;
 v_avail jsonb;
 v_nights integer;
 v_max_guests integer;
 v_included_guests integer;
 v_currency text;
 v_nightly numeric;
 v_weekend numeric;
 v_extra_fee numeric;
 v_cleaning numeric;
 v_security numeric;
 v_discount_pct numeric := 0;
 v_gross numeric := 0;
 v_extra numeric := 0;
 v_discount numeric := 0;
 v_total numeric := 0;
 v_booking_id uuid;
 v_hash text;
 v_existing public.booking_idempotency_keys%rowtype;
 v_now timestamptz := clock_timestamp();
 v_max_date date;
begin
 if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if not exists(select 1 from public.profiles p where p.id=v_uid and p.is_active=true) then
   raise exception 'Active account required' using errcode='42501';
 end if;
 if p_check_in is null or p_check_out is null or p_check_out<=p_check_in then
   raise exception 'Invalid booking dates' using errcode='22007';
 end if;
 if p_guest_count is null or p_guest_count<1 then raise exception 'Guest count must be at least one' using errcode='22023'; end if;
 if p_idempotency_key is null or length(trim(p_idempotency_key))<12 then
   raise exception 'A valid idempotency key is required' using errcode='22023';
 end if;
 select * into v_listing from public.marketplace_listings where id=p_listing_id for update;
 if not found or v_listing.publication_status<>'published' then
   raise exception 'Listing is not available for booking' using errcode='P0002';
 end if;
 if v_listing.host_user_id=v_uid then raise exception 'Hosts cannot book their own listing' using errcode='42501'; end if;
 v_data:=coalesce(v_listing.listing_data,'{}'::jsonb);
 v_basic:=coalesce(v_data->'basic_information','{}'::jsonb);
 v_price:=coalesce(v_data->'pricing','{}'::jsonb);
 v_avail:=coalesce(v_data->'availability','{}'::jsonb);
 v_max_guests:=coalesce(nullif(v_basic->>'maximum_guests','')::integer,1);
 v_included_guests:=coalesce(nullif(v_basic->>'included_guest_count','')::integer,v_max_guests);
 if p_guest_count>v_max_guests then raise exception 'Guest count exceeds this listing capacity' using errcode='22023'; end if;
 if v_included_guests<1 or v_included_guests>v_max_guests then raise exception 'Listing guest pricing settings are invalid' using errcode='22023'; end if;
 v_nights:=p_check_out-p_check_in;
 if v_nights<coalesce(nullif(v_avail->>'minimum_nights','')::integer,1)
    or v_nights>coalesce(nullif(v_avail->>'maximum_nights','')::integer,365) then
   raise exception 'Stay length does not meet this listing minimum or maximum nights' using errcode='22023';
 end if;
 case coalesce(v_avail->>'advance_booking','anytime')
   when '3_months' then v_max_date:=(current_date + interval '3 months')::date;
   when '6_months' then v_max_date:=(current_date + interval '6 months')::date;
   when '12_months' then v_max_date:=(current_date + interval '12 months')::date;
   else v_max_date:=null;
 end case;
 if p_check_in<current_date then raise exception 'Check-in date cannot be in the past' using errcode='22007'; end if;
 if v_max_date is not null and p_check_in>v_max_date then raise exception 'Check-in date is outside this listing advance booking window' using errcode='22007'; end if;
 if exists(select 1 from jsonb_array_elements_text(coalesce(v_avail->'blocked_dates','[]'::jsonb)) d
           where d::date>=p_check_in and d::date<p_check_out) then
   raise exception 'Selected dates include blocked dates' using errcode='23P01';
 end if;
 if v_listing.listing_currency is null or length(v_listing.listing_currency)<>3 then
   raise exception 'Listing currency is invalid' using errcode='22023';
 end if;
 v_currency:=coalesce(v_price->>'currency',v_listing.listing_currency);
 if v_currency<>v_listing.listing_currency then raise exception 'Listing currency configuration mismatch' using errcode='22023'; end if;
 v_nightly:=coalesce(nullif(v_price->>'nightly_price','')::numeric,0);
 v_weekend:=nullif(v_price->>'weekend_price','')::numeric;
 v_extra_fee:=coalesce(nullif(v_price->>'extra_guest_fee','')::numeric,0);
 v_cleaning:=coalesce(nullif(v_price->>'cleaning_fee','')::numeric,0);
 v_security:=coalesce(nullif(v_price->>'security_deposit','')::numeric,0);
 if v_nightly<=0 or v_extra_fee<0 or v_cleaning<0 or v_security<0 or (v_weekend is not null and v_weekend<0) then
   raise exception 'Listing pricing is invalid' using errcode='22023';
 end if;
 select coalesce(sum(case when extract(dow from d)::integer in (4,5) and v_weekend is not null then v_weekend else v_nightly end),0)
 into v_gross
 from generate_series(p_check_in,p_check_out-1,interval '1 day') as days(d);
 v_extra:=v_extra_fee*greatest(p_guest_count-v_included_guests,0)*v_nights;
 if v_nights>=30 then v_discount_pct:=coalesce(nullif(v_price->>'monthly_discount_percent','')::numeric,0);
 elsif v_nights>=7 then v_discount_pct:=coalesce(nullif(v_price->>'weekly_discount_percent','')::numeric,0);
 end if;
 v_discount:=round((v_gross+v_extra)*v_discount_pct/100,2);
 v_total:=round(v_gross+v_extra-v_discount+v_cleaning+v_security,2);
 v_hash:=md5(concat_ws('|',p_listing_id,p_check_in,p_check_out,p_guest_count,v_currency));
 select * into v_existing from public.booking_idempotency_keys
 where scope='homes_booking:'||v_uid::text and idempotency_key=p_idempotency_key for update;
 if found then
   if v_existing.request_hash<>v_hash then raise exception 'Idempotency key reused with different booking details' using errcode='23505'; end if;
   if v_existing.booking_id is not null then return v_existing.booking_id; end if;
   raise exception 'Booking request is already being processed' using errcode='40001';
 end if;
 insert into public.booking_idempotency_keys(scope,idempotency_key,request_hash)
 values('homes_booking:'||v_uid::text,p_idempotency_key,v_hash);
 if exists(select 1 from public.booking_core b where b.listing_id=p_listing_id
   and b.check_in<p_check_out and b.check_out>p_check_in
   and (b.booking_status in ('confirmed','checked_in')
     or (b.booking_status='pending' and (b.pending_expires_at is null or b.pending_expires_at>v_now)))) then
   raise exception 'Selected dates are not available' using errcode='23P01';
 end if;
 if v_listing.source_property_id is not null and exists(
   select 1 from public.reservations r
   where r.property_id=v_listing.source_property_id
     and r.archived_at is null
     and r.reservation_status in ('Confirmed','Checked In')
     and r.check_in<p_check_out and r.check_out>p_check_in
 ) then
   raise exception 'Selected dates are already reserved on the property calendar' using errcode='23P01';
 end if;
 insert into public.booking_core(
   listing_id,source,guest_user_id,host_user_id,source_property_id,
   check_in,check_out,guest_count,booking_status,payment_status,listing_currency,booking_currency,
   accommodation_gross,discount_amount,accommodation_net,cleaning_amount,addons_amount,taxes_amount,fees_amount,
   total_amount,cancellation_policy_snapshot,pending_expires_at
 ) values(
   v_listing.id,'homes',v_uid,v_listing.host_user_id,v_listing.source_property_id,
   p_check_in,p_check_out,p_guest_count,'pending','unpaid',v_currency,v_currency,
   round(v_gross+v_extra,2),v_discount,round(v_gross+v_extra-v_discount,2),v_cleaning,0,0,v_security,v_total,
   coalesce(v_listing.cancellation_policy,'{}'::jsonb),v_now+interval '35 minutes'
 ) returning id into v_booking_id;
 insert into public.booking_status_history(booking_id,status_type,old_status,new_status,changed_by,reason)
 values(v_booking_id,'booking',null,'pending',v_uid,'Homes booking request created using server-calculated pricing');
 update public.booking_idempotency_keys set booking_id=v_booking_id,
   response_payload=jsonb_build_object('booking_id',v_booking_id,'guest_count',p_guest_count,'total_amount',v_total,'currency',v_currency)
 where scope='homes_booking:'||v_uid::text and idempotency_key=p_idempotency_key;
 return v_booking_id;
end;
$function$
;
revoke all on function public.hv_homes_public_availability(uuid) from public;
grant execute on function public.hv_homes_public_availability(uuid) to anon, authenticated;
