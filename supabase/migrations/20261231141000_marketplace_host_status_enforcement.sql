CREATE OR REPLACE FUNCTION private.hv_is_active_marketplace_host(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=p_user_id AND p.is_active=true
      AND (
        EXISTS (SELECT 1 FROM public.marketplace_host_accounts h WHERE h.user_id=p.id AND h.status='active')
        OR EXISTS (
          SELECT 1 FROM public.companies c
          JOIN public.marketplace_company_host_accounts h ON h.company_id=c.id
          WHERE c.id=p.company_id AND c.is_active=true AND h.status='active'
        )
      )
  );
$function$;
REVOKE ALL ON FUNCTION private.hv_is_active_marketplace_host(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.hv_is_active_marketplace_host(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT private.hv_is_active_marketplace_host(p_user_id);
$function$;
REVOKE ALL ON FUNCTION public.hv_is_active_marketplace_host(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_is_active_marketplace_host(uuid) TO authenticated, service_role;

-- Listing-scoped check: company listings must use their own active company host
-- account; an unrelated active individual host account cannot keep them public.
CREATE OR REPLACE FUNCTION private.hv_is_active_marketplace_host(p_user_id uuid,p_company_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=p_user_id AND p.is_active=true
      AND (
        (p_company_id IS NULL AND EXISTS (
          SELECT 1 FROM public.marketplace_host_accounts h
          WHERE h.user_id=p.id AND h.status='active'
        ))
        OR
        (p_company_id IS NOT NULL AND p.company_id=p_company_id AND EXISTS (
          SELECT 1 FROM public.companies c
          JOIN public.marketplace_company_host_accounts h ON h.company_id=c.id
          WHERE c.id=p_company_id AND c.is_active=true AND h.status='active'
        ))
      )
  );
$function$;
REVOKE ALL ON FUNCTION private.hv_is_active_marketplace_host(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.hv_is_active_marketplace_host(p_user_id uuid,p_company_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT private.hv_is_active_marketplace_host(p_user_id,p_company_id);
$function$;
REVOKE ALL ON FUNCTION public.hv_is_active_marketplace_host(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.hv_is_active_marketplace_host(uuid,uuid) TO authenticated,service_role;


-- Keep direct authenticated listing reads aligned with the public feed's active-host rule.
DROP POLICY IF EXISTS hv_listings_read ON public.marketplace_listings;
CREATE POLICY hv_listings_read ON public.marketplace_listings
FOR SELECT TO authenticated
USING (
  (publication_status='published' AND public.hv_is_active_marketplace_host(host_user_id,company_id))
  OR host_user_id=(SELECT auth.uid())
  OR public.hv_is_listing_cohost(id)
  OR public.hv_has_platform_permission('marketplace_view')
);
DROP POLICY IF EXISTS marketplace_listings_platform_admin_dashboard_read ON public.marketplace_listings;

-- Company-host records are visible to staff with the explicit host/marketplace view permission.

-- Listing creation is performed through validated SECURITY DEFINER publish/draft RPCs.
-- Do not permit direct PostgREST inserts that can bypass listing validation.
DROP POLICY IF EXISTS hv_listings_insert ON public.marketplace_listings;
DROP POLICY IF EXISTS hv_listings_update ON public.marketplace_listings;
CREATE POLICY hv_listings_update ON public.marketplace_listings
FOR UPDATE TO authenticated
USING (
  host_user_id=(SELECT auth.uid())
  AND public.hv_is_active_marketplace_host(host_user_id,company_id)
  AND company_id IS NOT DISTINCT FROM (
    SELECT p.company_id FROM public.profiles p WHERE p.id=(SELECT auth.uid()) AND p.is_active=true
  )
)
WITH CHECK (
  host_user_id=(SELECT auth.uid())
  AND public.hv_is_active_marketplace_host(host_user_id,company_id)
  AND company_id IS NOT DISTINCT FROM (
    SELECT p.company_id FROM public.profiles p WHERE p.id=(SELECT auth.uid()) AND p.is_active=true
  )
);

DROP POLICY IF EXISTS marketplace_company_host_admin_read ON public.marketplace_company_host_accounts;
CREATE POLICY marketplace_company_host_admin_read ON public.marketplace_company_host_accounts
FOR SELECT TO authenticated
USING (
  public.hv_has_platform_permission('hosts_view')
  OR public.hv_has_platform_permission('marketplace_view')
);


CREATE OR REPLACE FUNCTION public.hv_approve_company_host(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_company_name text;
  v_old jsonb;
  v_new jsonb;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not (public.hv_has_platform_permission('hosts_view') OR public.hv_has_platform_permission('manage_listings_review')) then
    raise exception 'Platform permission hosts_view required' using errcode='42501';
  end if;
  if not public.hv_has_platform_permission('hosts_approve') then
    raise exception 'Platform permission hosts_approve required' using errcode='42501';
  end if;
  if exists (select 1 from public.company_account_conversions c where c.company_id=p_company_id and c.status='completed') then
    raise exception 'Company Host access cannot be reactivated after a company conversion.' using errcode = '42501';
  end if;

  select c.name into v_company_name
  from public.companies c
  where c.id = p_company_id and c.is_active = true;
  if v_company_name is null then
    raise exception 'Active company not found' using errcode = 'P0002';
  end if;

  select jsonb_build_object(
    'status',status,'approved_at',approved_at,'approved_by',approved_by,
    'suspended_at',suspended_at,'suspension_reason',suspension_reason
  ) into v_old
  from public.marketplace_company_host_accounts
  where company_id=p_company_id
  for update;

  insert into public.marketplace_company_host_accounts
    (company_id, status, approved_at, approved_by, suspended_at, suspension_reason, updated_at)
  values
    (p_company_id, 'active', now(), v_actor, null, null, now())
  on conflict (company_id) do update
    set status = 'active',
        approved_at = now(),
        approved_by = v_actor,
        suspended_at = null,
        suspension_reason = null,
        updated_at = now();

  select jsonb_build_object(
    'status',status,'approved_at',approved_at,'approved_by',approved_by,
    'suspended_at',suspended_at,'suspension_reason',suspension_reason
  ) into v_new
  from public.marketplace_company_host_accounts
  where company_id=p_company_id;

  insert into public.platform_marketplace_admin_audit_logs
    (entity_type,entity_id,action,reason,old_values,new_values,performed_by)
  values (
    'company_host',p_company_id,
    case when v_old is null then 'host_approved' else 'host_reactivated' end,
    null,coalesce(v_old,'{}'::jsonb),coalesce(v_new,'{}'::jsonb),v_actor
  );

  return jsonb_build_object(
    'success', true,
    'company_id', p_company_id,
    'company_name', v_company_name,
    'status', 'active'
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.hv_approve_marketplace_listing(p_listing_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_listing public.marketplace_listings%rowtype;
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  if v_actor is null or not public.hv_has_platform_permission('marketplace_approve') then
    raise exception 'Platform permission marketplace_approve required' using errcode='42501';
  end if;

  select * into v_listing
  from public.marketplace_listings
  where id = p_listing_id
  for update;

  if not found then raise exception 'Listing not found'; end if;
  if not private.hv_is_active_marketplace_host(v_listing.host_user_id,v_listing.company_id) then raise exception 'Host account is not active.' using errcode='42501'; end if;
  if v_listing.publication_status <> 'pending_review' then
    raise exception 'Only pending listings can be approved';
  end if;

  update public.marketplace_listings
  set publication_status = 'published', updated_at = now()
  where id = p_listing_id;

  insert into public.hv_listing_moderation_events(listing_id, actor_user_id, action)
  values (p_listing_id, v_actor, 'approved');

  return jsonb_build_object('success', true, 'listing_id', p_listing_id, 'status', 'published');
end;
$function$
;

CREATE OR REPLACE FUNCTION public.hv_can_read_published_listing_media(p_bucket_id text, p_object_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN p_bucket_id = 'marketplace-listing-media' THEN EXISTS (
      SELECT 1
      FROM public.marketplace_listings l
      WHERE l.publication_status = 'published'
        AND private.hv_is_active_marketplace_host(l.host_user_id,l.company_id)
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(
            coalesce(l.listing_data -> 'photos', '[]'::jsonb)
          ) photo(value)
          WHERE photo.value ->> 'path' = p_object_name
        )
    )
    WHEN p_bucket_id = 'property-media' THEN EXISTS (
      SELECT 1
      FROM public.marketplace_listings l
      WHERE (
          (l.publication_status = 'published' AND private.hv_is_active_marketplace_host(l.host_user_id,l.company_id))
          OR (
            l.publication_status = 'pending_review'
            AND public.hv_has_platform_permission('marketplace_moderate')
          )
        )
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(
            coalesce(l.listing_data -> 'photos', '[]'::jsonb)
          ) photo(value)
          WHERE photo.value ->> 'path' = p_object_name
        )
    )
    ELSE false
  END;
$function$
;


CREATE OR REPLACE FUNCTION private.hv_guard_marketplace_listing_source_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF (OLD.source_property_id IS DISTINCT FROM NEW.source_property_id
      OR OLD.source_draft_id IS DISTINCT FROM NEW.source_draft_id)
     AND NOT public.hv_has_platform_permission('companies_edit') THEN
    RAISE EXCEPTION 'Listing source links can only be changed by authorized platform staff.' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS hv_guard_marketplace_listing_source_mutation ON public.marketplace_listings;
CREATE TRIGGER hv_guard_marketplace_listing_source_mutation
BEFORE UPDATE OF source_property_id,source_draft_id ON public.marketplace_listings
FOR EACH ROW EXECUTE FUNCTION private.hv_guard_marketplace_listing_source_mutation();
REVOKE ALL ON FUNCTION private.hv_guard_marketplace_listing_source_mutation() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.hv_guard_marketplace_listing_publication_transition()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_host_owner boolean := false;
  v_company_admin boolean := false;
BEGIN
  IF OLD.publication_status IS DISTINCT FROM NEW.publication_status THEN
    v_host_owner := OLD.host_user_id=v_actor AND private.hv_is_active_marketplace_host(OLD.host_user_id,OLD.company_id);
    IF OLD.company_id IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id=v_actor AND p.company_id=OLD.company_id
          AND p.is_active=true AND p.role IN ('owner','admin')
      ) AND private.hv_is_active_marketplace_host(OLD.host_user_id,OLD.company_id)
      INTO v_company_admin;
    END IF;
    IF NEW.publication_status='published' THEN
      IF NOT public.hv_has_platform_permission('marketplace_approve') THEN
        RAISE EXCEPTION 'Only authorized Marketplace Moderators can publish listings.' USING ERRCODE='42501';
      END IF;
    ELSIF NEW.publication_status='rejected' THEN
      IF NOT public.hv_has_platform_permission('marketplace_reject') THEN
        RAISE EXCEPTION 'Marketplace rejection permission required.' USING ERRCODE='42501';
      END IF;
    ELSIF NEW.publication_status IN ('draft','pending_review','archived') THEN
      IF NOT (v_host_owner OR v_company_admin) THEN
        RAISE EXCEPTION 'Active host access is required to change listing publication state.' USING ERRCODE='42501';
      END IF;
    ELSIF NEW.publication_status='suspended' THEN
      IF NOT public.hv_has_platform_permission('hosts_suspend') THEN
        RAISE EXCEPTION 'Host suspension permission required.' USING ERRCODE='42501';
      END IF;
    ELSE
      RAISE EXCEPTION 'Unsupported listing publication transition.' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS hv_guard_marketplace_listing_publication_transition ON public.marketplace_listings;
CREATE TRIGGER hv_guard_marketplace_listing_publication_transition
BEFORE UPDATE OF publication_status ON public.marketplace_listings
FOR EACH ROW EXECUTE FUNCTION private.hv_guard_marketplace_listing_publication_transition();
REVOKE ALL ON FUNCTION private.hv_guard_marketplace_listing_publication_transition() FROM PUBLIC,anon,authenticated,service_role;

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
 if not private.hv_is_active_marketplace_host(v_listing.host_user_id,v_listing.company_id) then
   raise exception 'Host account is not active for bookings' using errcode='55000';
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
   and ((b.booking_status in ('confirmed','checked_in') or (b.booking_status='accepted' and b.pending_expires_at>v_now))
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
   accommodation_gross,discount_amount,cleaning_amount,addons_amount,taxes_amount,fees_amount,
   total_amount,cancellation_policy_snapshot,pending_expires_at
 ) values(
   v_listing.id,'homes',v_uid,v_listing.host_user_id,v_listing.source_property_id,
   p_check_in,p_check_out,p_guest_count,'pending','unpaid',v_currency,v_currency,
   round(v_gross+v_extra,2),v_discount,v_cleaning,0,0,v_security,v_total,
   coalesce(v_listing.cancellation_policy,'{}'::jsonb),case when v_listing.booking_mode = 'request_to_book' then v_now + interval '24 hours' else v_now + interval '35 minutes' end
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
   and private.hv_is_active_marketplace_host(l.host_user_id,l.company_id)
   and (
     (b.booking_status in ('confirmed','checked_in') or (b.booking_status='accepted' and b.pending_expires_at>now()))
     or (b.booking_status='pending' and (b.pending_expires_at is null or b.pending_expires_at>now()))
   )
 union all
 select r.check_in,r.check_out,coalesce(r.booking_source,'Hostavation')
 from public.marketplace_listings l
 join public.reservations r on r.property_id=l.source_property_id
 where l.id=p_listing_id
   and l.publication_status='published'
   and private.hv_is_active_marketplace_host(l.host_user_id,l.company_id)
   and l.source_property_id is not null
   and r.archived_at is null
   and r.reservation_status in ('Confirmed','Checked In')
 union all
 select d::date,(d::date + 1),'blocked'
 from public.marketplace_listings l
 cross join lateral jsonb_array_elements_text(coalesce(l.listing_data->'availability'->'blocked_dates','[]'::jsonb)) d
 where l.id=p_listing_id and l.publication_status='published'
   and private.hv_is_active_marketplace_host(l.host_user_id,l.company_id)
$function$
;

CREATE OR REPLACE FUNCTION public.hv_host_review_booking(p_booking_id uuid, p_decision text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if not private.hv_is_active_marketplace_host(v_listing.host_user_id,v_listing.company_id) then
    raise exception 'Host account is not active for booking decisions' using errcode='42501';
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
    v_new_expiry:=v_now+interval '60 minutes';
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
$function$
;

CREATE OR REPLACE FUNCTION public.hv_host_update_listing_pricing(p_listing_id uuid, p_pricing jsonb, p_availability jsonb, p_included_guest_count integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_listing public.marketplace_listings%rowtype; v_data jsonb; v_basic jsonb;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_included_guest_count is null or p_included_guest_count < 1 then raise exception 'Included guests must be at least 1' using errcode='22023'; end if;
  select * into v_listing from public.marketplace_listings where id=p_listing_id for update;
  if not found or v_listing.host_user_id <> (select auth.uid()) then raise exception 'Listing not found or not owned by this host' using errcode='42501'; end if;
  if not private.hv_is_active_marketplace_host((select auth.uid())) then raise exception 'Active Marketplace Host account required' using errcode='42501'; end if;
  if coalesce(p_pricing->>'currency',v_listing.listing_currency) <> v_listing.listing_currency then
    raise exception 'Pricing currency must match the listing currency' using errcode='22023';
  end if;
  v_data:=coalesce(v_listing.listing_data,'{}'::jsonb);
  v_basic:=coalesce(v_data->'basic_information','{}'::jsonb);
  if p_included_guest_count > coalesce(nullif(v_basic->>'maximum_guests','')::integer,0) then raise exception 'Included guests cannot exceed maximum capacity' using errcode='22023'; end if;
  if jsonb_typeof(coalesce(p_pricing,'{}'::jsonb))<>'object' or jsonb_typeof(coalesce(p_availability,'{}'::jsonb))<>'object' then raise exception 'Pricing and availability must be objects' using errcode='22023'; end if;
  if coalesce(nullif(p_pricing->>'nightly_price','')::numeric,0)<=0
     or coalesce(nullif(p_pricing->>'cleaning_fee','')::numeric,0)<0
     or coalesce(nullif(p_pricing->>'extra_guest_fee','')::numeric,0)<0
     or coalesce(nullif(p_pricing->>'weekend_price','')::numeric,0)<0
     or coalesce(nullif(p_pricing->>'weekly_discount_percent','')::numeric,0) not between 0 and 100
     or coalesce(nullif(p_pricing->>'monthly_discount_percent','')::numeric,0) not between 0 and 100
     or coalesce(nullif(p_pricing->>'security_deposit','')::numeric,0)<0 then
    raise exception 'Invalid pricing values' using errcode='22023';
  end if;
  if coalesce(nullif(p_availability->>'minimum_nights','')::integer,1)<1
     or coalesce(nullif(p_availability->>'maximum_nights','')::integer,365)<coalesce(nullif(p_availability->>'minimum_nights','')::integer,1)
     or coalesce(p_availability->>'advance_booking','anytime') not in ('anytime','3_months','6_months','12_months')
     or jsonb_typeof(coalesce(p_availability->'blocked_dates','[]'::jsonb))<>'array' then
    raise exception 'Invalid availability settings' using errcode='22023';
  end if;
  v_data:=jsonb_set(v_data,'{pricing}',coalesce(p_pricing,'{}'::jsonb),true);
  v_data:=jsonb_set(v_data,'{availability}',coalesce(p_availability,'{}'::jsonb),true);
  v_data:=jsonb_set(v_data,'{basic_information,included_guest_count}',to_jsonb(p_included_guest_count),true);
  update public.marketplace_listings set listing_data=v_data,updated_at=now() where id=p_listing_id;
  return jsonb_build_object('listing_id',p_listing_id,'saved',true);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.hv_public_host_branding(p_listing_id uuid)
 RETURNS TABLE(company_name text, company_logo_url text, host_name text, host_avatar_url text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    c.name,
    case when c.logo_url ~* '^https?://' then c.logo_url else null end,
    p.full_name,
    case
      when coalesce(u.raw_user_meta_data->>'avatar_url', '') ~* '^https?://' then u.raw_user_meta_data->>'avatar_url'
      when coalesce(u.raw_user_meta_data->>'picture', '') ~* '^https?://' then u.raw_user_meta_data->>'picture'
      else null
    end
  from public.marketplace_listings l
  left join public.companies c on c.id = l.company_id
  left join public.profiles p on p.id = l.host_user_id and p.is_active = true
  left join auth.users u on u.id = l.host_user_id
  where l.id = p_listing_id
    and l.publication_status = 'published'
    and private.hv_is_active_marketplace_host(l.host_user_id,l.company_id)
  limit 1;
$function$
;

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
     (
       l.listing_data
         #- '{location,street_address}'
         #- '{location,address}'
         #- '{location,latitude}'
         #- '{location,longitude}'
     )
     || jsonb_build_object(
       'host_user_id', l.host_user_id,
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
   and private.hv_is_active_marketplace_host(l.host_user_id,l.company_id)
 order by l.created_at desc
$function$
;

CREATE OR REPLACE FUNCTION public.hv_reject_marketplace_listing(p_listing_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_listing public.marketplace_listings%rowtype;
  v_reason text := btrim(coalesce(p_reason,''));
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  if v_actor is null or not public.hv_has_platform_permission('marketplace_reject') then
    raise exception 'Platform permission marketplace_reject required' using errcode='42501';
  end if;
  if length(v_reason) < 3 then raise exception 'A rejection reason of at least 3 characters is required'; end if;

  select * into v_listing
  from public.marketplace_listings
  where id = p_listing_id
  for update;

  if not found then raise exception 'Listing not found'; end if;
  if v_listing.publication_status <> 'pending_review' then
    raise exception 'Only pending listings can be rejected';
  end if;

  update public.marketplace_listings
  set publication_status = 'rejected', updated_at = now()
  where id = p_listing_id;

  insert into public.hv_listing_moderation_events(listing_id, actor_user_id, action, reason)
  values (p_listing_id, v_actor, 'rejected', v_reason);

  return jsonb_build_object('success', true, 'listing_id', p_listing_id, 'status', 'rejected');
end;
$function$
;

CREATE OR REPLACE FUNCTION public.hv_suspend_company_host(p_company_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_reason text := nullif(btrim(coalesce(p_reason,'')),'');
  v_old jsonb;
  v_new jsonb;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not (public.hv_has_platform_permission('hosts_view') OR public.hv_has_platform_permission('manage_listings_review')) then
    raise exception 'Platform permission hosts_view required' using errcode='42501';
  end if;
  if not public.hv_has_platform_permission('hosts_suspend') then
    raise exception 'Platform permission hosts_suspend required' using errcode='42501';
  end if;
  if length(coalesce(v_reason,''))<3 then
    raise exception 'A suspension reason of at least 3 characters is required.' using errcode='22023';
  end if;

  select jsonb_build_object(
    'status',status,'approved_at',approved_at,'approved_by',approved_by,
    'suspended_at',suspended_at,'suspension_reason',suspension_reason
  ) into v_old
  from public.marketplace_company_host_accounts
  where company_id=p_company_id
  for update;
  if not found then
    raise exception 'Company Host account not found' using errcode = 'P0002';
  end if;

  update public.marketplace_company_host_accounts
  set status = 'suspended',
      suspended_at = now(),
      suspension_reason = v_reason,
      updated_at = now()
  where company_id = p_company_id;

  select jsonb_build_object(
    'status',status,'approved_at',approved_at,'approved_by',approved_by,
    'suspended_at',suspended_at,'suspension_reason',suspension_reason
  ) into v_new
  from public.marketplace_company_host_accounts
  where company_id=p_company_id;

  insert into public.platform_marketplace_admin_audit_logs
    (entity_type,entity_id,action,reason,old_values,new_values,performed_by)
  values ('company_host',p_company_id,'host_suspended',v_reason,coalesce(v_old,'{}'::jsonb),coalesce(v_new,'{}'::jsonb),v_actor);

  return jsonb_build_object('success', true, 'company_id', p_company_id, 'status', 'suspended');
end;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_admin_list_marketplace_hosts()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := auth.uid(); v_hosts jsonb;
begin
  if v_actor is null or not (public.hv_has_platform_permission('hosts_view') OR public.hv_has_platform_permission('manage_listings_review')) then
    raise exception 'Marketplace Host view permission required' using errcode='42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb)
  into v_hosts
  from (
    select h.user_id as id,'individual'::text as host_kind,h.host_type,case when coalesce(pr.is_active,false) then h.status else 'profile_inactive' end as status,
      coalesce(nullif(pr.full_name,''),u.email,'Individual Host') as display_name,
      u.email,pr.phone,h.created_at,null::uuid as company_id,
      (select count(*) from public.marketplace_listings l where l.host_user_id=h.user_id) as listing_count
    from public.marketplace_host_accounts h
    left join public.profiles pr on pr.id=h.user_id
    left join auth.users u on u.id=h.user_id
    union all
    select h.company_id as id,'company'::text as host_kind,'company'::text as host_type,case when c.is_active then h.status else 'company_inactive' end as status,
      c.name as display_name,c.email,c.phone,h.created_at,h.company_id,
      (select count(*) from public.marketplace_listings l where l.company_id=h.company_id) as listing_count
    from public.marketplace_company_host_accounts h
    join public.companies c on c.id=h.company_id
  ) x;

  return v_hosts;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.platform_admin_set_individual_host_status(p_user_id uuid, p_status text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_old public.marketplace_host_accounts%rowtype;
  v_new public.marketplace_host_accounts%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason,'')),'');
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode='42501';
  end if;
  if p_user_id is null or p_status not in ('active','suspended') then
    raise exception 'Invalid Host or status.' using errcode='22023';
  end if;
  if not (public.hv_has_platform_permission('hosts_view') OR public.hv_has_platform_permission('manage_listings_review')) then
    raise exception 'Platform permission hosts_view required' using errcode='42501';
  end if;
  if p_status='active' and not public.hv_has_platform_permission('hosts_approve') then
    raise exception 'Platform permission hosts_approve required' using errcode='42501';
  elsif p_status='suspended' and not public.hv_has_platform_permission('hosts_suspend') then
    raise exception 'Platform permission hosts_suspend required' using errcode='42501';
  end if;
  if p_status='suspended' and length(coalesce(v_reason,''))<3 then
    raise exception 'A suspension reason of at least 3 characters is required.' using errcode='22023';
  end if;

  IF p_status='active' AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=p_user_id AND p.is_active=true) THEN
    RAISE EXCEPTION 'An active user profile is required to activate a Marketplace Host.' USING ERRCODE='42501';
  END IF;

  select * into v_old from public.marketplace_host_accounts
  where user_id=p_user_id for update;
  if not found then raise exception 'Individual Host account not found.' using errcode='P0002'; end if;

  update public.marketplace_host_accounts
  set status=p_status,
      approved_at=case when p_status='active' then coalesce(approved_at,now()) else approved_at end,
      approved_by=case when p_status='active' then v_actor else approved_by end,
      suspended_at=case when p_status='suspended' then now() else null end,
      suspension_reason=case when p_status='suspended' then v_reason else null end,
      updated_at=now()
  where user_id=p_user_id
  returning * into v_new;

  insert into public.marketplace_host_admin_audit_logs
    (host_user_id,action,reason,old_values,new_values,performed_by)
  values (
    p_user_id,
    case when p_status='suspended' then 'host_suspended' else 'host_activated' end,
    v_reason,
    jsonb_build_object('status',v_old.status,'suspended_at',v_old.suspended_at,'suspension_reason',v_old.suspension_reason),
    jsonb_build_object('status',v_new.status,'approved_at',v_new.approved_at,'suspended_at',v_new.suspended_at,'suspension_reason',v_new.suspension_reason),
    v_actor
  );

  return jsonb_build_object('success',true,'user_id',p_user_id,'status',v_new.status);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.sfpm_admin_set_host_status(p_host_kind text, p_entity_id uuid, p_status text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid:=auth.uid(); v_old jsonb; v_new jsonb;
begin
 if v_actor is null then
    raise exception 'Authentication required.' using errcode='42501';
  end if;
 if p_entity_id is null or p_host_kind not in ('individual','company') or p_status not in ('active','suspended') then raise exception 'Invalid Host or status.' using errcode='22023'; end if;
 if not (public.hv_has_platform_permission('hosts_view') OR public.hv_has_platform_permission('manage_listings_review')) then
    raise exception 'Platform permission hosts_view required' using errcode='42501';
 end if;
 if p_status='active' and not public.hv_has_platform_permission('hosts_approve') then
    raise exception 'Platform permission hosts_approve required' using errcode='42501';
 elsif p_status='suspended' and not public.hv_has_platform_permission('hosts_suspend') then
    raise exception 'Platform permission hosts_suspend required' using errcode='42501';
 end if;
 if p_status='suspended' and length(btrim(coalesce(p_reason,'')))<3 then raise exception 'A suspension reason of at least 3 characters is required.' using errcode='22023'; end if;
 if p_host_kind='individual' then
  if p_status='active' and not exists(select 1 from public.profiles p where p.id=p_entity_id and p.is_active=true) then
    raise exception 'An active user profile is required to activate a Marketplace Host.' using errcode='42501';
  end if;
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_old from public.marketplace_host_accounts where user_id=p_entity_id for update;
  if not found then raise exception 'Individual Host account not found.' using errcode='P0002'; end if;
  update public.marketplace_host_accounts set status=p_status,approved_at=case when p_status='active' then coalesce(approved_at,now()) else approved_at end,approved_by=case when p_status='active' then v_actor else approved_by end,suspended_at=case when p_status='suspended' then now() else null end,suspension_reason=case when p_status='suspended' then btrim(p_reason) else null end,updated_at=now() where user_id=p_entity_id;
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_new from public.marketplace_host_accounts where user_id=p_entity_id;
  insert into public.marketplace_host_admin_audit_logs(host_user_id,action,reason,old_values,new_values,performed_by) values(p_entity_id,case when p_status='suspended' then 'host_suspended' else 'host_activated' end,nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new,v_actor);
  insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by) values('individual_host',p_entity_id,'host_status_changed',nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new,v_actor);
 else
  if p_status='active' and exists(select 1 from public.company_account_conversions c where c.company_id=p_entity_id and c.status='completed') then
    raise exception 'Company Host access cannot be reactivated after a company conversion.' using errcode='42501';
  end if;
  if p_status='active' and not exists(select 1 from public.companies c where c.id=p_entity_id and c.is_active=true) then
    raise exception 'Active company not found.' using errcode='P0002';
  end if;
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_old from public.marketplace_company_host_accounts where company_id=p_entity_id for update;
  if not found then raise exception 'Company Host account not found.' using errcode='P0002'; end if;
  update public.marketplace_company_host_accounts set status=p_status,approved_at=case when p_status='active' then coalesce(approved_at,now()) else approved_at end,approved_by=case when p_status='active' then v_actor else approved_by end,suspended_at=case when p_status='suspended' then now() else null end,suspension_reason=case when p_status='suspended' then btrim(p_reason) else null end,updated_at=now() where company_id=p_entity_id;
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_new from public.marketplace_company_host_accounts where company_id=p_entity_id;
  insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by) values('company_host',p_entity_id,'host_status_changed',nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new,v_actor);
 end if;
 return jsonb_build_object('success',true,'host_kind',p_host_kind,'id',p_entity_id,'status',p_status);
end; $function$
;

CREATE OR REPLACE FUNCTION public.sfpm_admin_update_host(p_host_kind text, p_entity_id uuid, p_display_name text, p_email text, p_phone text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := auth.uid(); v_old jsonb; v_new jsonb; v_user_id uuid;
begin
  if v_actor is null or not ((public.hv_has_platform_permission('hosts_view') OR public.hv_has_platform_permission('manage_listings_review')) AND (public.hv_has_platform_permission('manage_listings_review') OR public.hv_has_platform_permission('hosts_edit'))) then
    raise exception 'Platform permission hosts_edit required' using errcode='42501';
  end if;
  if p_entity_id is null or p_host_kind not in ('individual','company') or length(btrim(coalesce(p_display_name,'')))<2 then
    raise exception 'Invalid Host details.' using errcode='22023';
  end if;
  if p_host_kind='individual' then
    if not exists(select 1 from public.marketplace_host_accounts h where h.user_id=p_entity_id) then
      raise exception 'Individual Host account not found.' using errcode='P0002';
    end if;
    select jsonb_build_object('full_name',full_name,'phone',phone) into v_old
      from public.profiles where id=p_entity_id for update;
    update public.profiles set full_name=btrim(p_display_name),phone=nullif(btrim(coalesce(p_phone,'')),'')
      where id=p_entity_id;
    select jsonb_build_object('full_name',full_name,'phone',phone) into v_new
      from public.profiles where id=p_entity_id;
    insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by)
      values('individual_host',p_entity_id,'host_profile_updated',nullif(btrim(coalesce(p_reason,'')),''),coalesce(v_old,'{}'::jsonb),coalesce(v_new,'{}'::jsonb),v_actor);
  else
    if not exists(select 1 from public.marketplace_company_host_accounts h where h.company_id=p_entity_id) then
      raise exception 'Company Host account not found.' using errcode='P0002';
    end if;
    select jsonb_build_object('name',name,'email',email,'phone',phone) into v_old
      from public.companies where id=p_entity_id for update;
    update public.companies set name=btrim(p_display_name),
      email=nullif(btrim(coalesce(p_email,'')),''),phone=nullif(btrim(coalesce(p_phone,'')),''),
      updated_at=now() where id=p_entity_id;
    select jsonb_build_object('name',name,'email',email,'phone',phone) into v_new
      from public.companies where id=p_entity_id;
    insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by)
      values('company_host',p_entity_id,'company_host_profile_updated',nullif(btrim(coalesce(p_reason,'')),''),coalesce(v_old,'{}'::jsonb),coalesce(v_new,'{}'::jsonb),v_actor);
  end if;
  return jsonb_build_object('success',true,'host_kind',p_host_kind,'id',p_entity_id);
end; $function$
;

CREATE OR REPLACE FUNCTION public.hv_confirm_homes_booking_payment(
  p_booking_id uuid,p_provider text,p_provider_transaction_id text,p_amount numeric,
  p_currency_code text,p_idempotency_key text,p_verified_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_booking public.booking_core%ROWTYPE;
  v_existing public.booking_payments%ROWTYPE;
  v_payment_id uuid;
  v_booking_mode text;
  v_listing_company_id uuid;
  v_now timestamptz:=clock_timestamp();
  v_commission_rate numeric(6,5);
  v_accommodation_net numeric(14,2);
  v_commission_amount numeric(14,2);
BEGIN
  IF coalesce(auth.role(),'')<>'service_role' THEN
    RAISE EXCEPTION 'Trusted payment processor required' USING ERRCODE='42501';
  END IF;
  IF p_booking_id IS NULL OR p_provider<>'xpay' OR p_provider_transaction_id IS NULL OR
     length(trim(p_provider_transaction_id))=0 OR p_idempotency_key IS NULL OR
     length(trim(p_idempotency_key))<12 OR p_amount IS NULL OR p_amount<=0 OR p_currency_code IS NULL THEN
    RAISE EXCEPTION 'Invalid XPay payment confirmation details' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_booking FROM public.booking_core WHERE id=p_booking_id FOR UPDATE;
  IF NOT FOUND OR v_booking.source<>'homes' THEN RAISE EXCEPTION 'Homes booking not found' USING ERRCODE='P0002'; END IF;
  SELECT l.booking_mode,l.company_id INTO v_booking_mode,v_listing_company_id FROM public.marketplace_listings l WHERE l.id=v_booking.listing_id;
  SELECT * INTO v_existing FROM public.booking_payments WHERE idempotency_key=p_idempotency_key FOR UPDATE;
  IF FOUND THEN
    IF v_existing.booking_id<>p_booking_id OR v_existing.provider<>p_provider OR
       v_existing.provider_transaction_id IS DISTINCT FROM p_provider_transaction_id OR
       v_existing.amount<>p_amount OR v_existing.currency_code<>p_currency_code OR v_existing.status<>'succeeded' THEN
      RAISE EXCEPTION 'Payment idempotency key conflicts with existing payment' USING ERRCODE='23505';
    END IF;
    IF v_booking.booking_status='confirmed' AND v_booking.payment_status='paid' THEN RETURN v_booking.id; END IF;
  END IF;
  IF NOT private.hv_is_active_marketplace_host(v_booking.host_user_id,v_listing_company_id) THEN
    RAISE EXCEPTION 'Host account is not active; payment requires manual reconciliation.' USING ERRCODE='55000';
  END IF;
  IF NOT ((v_booking_mode='instant' AND v_booking.booking_status='pending')
       OR (v_booking_mode='request_to_book' AND v_booking.booking_status='accepted')) THEN
    RAISE EXCEPTION 'Booking is not approved for payment' USING ERRCODE='55000';
  END IF;
  IF v_booking.pending_expires_at IS NULL OR v_booking.pending_expires_at<=v_now THEN
    RAISE EXCEPTION 'Booking payment hold has expired' USING ERRCODE='57014';
  END IF;
  IF p_currency_code<>v_booking.booking_currency OR p_amount<>v_booking.total_amount THEN
    RAISE EXCEPTION 'Verified payment amount or currency does not match booking total' USING ERRCODE='22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.booking_core b
    WHERE b.id<>v_booking.id AND b.listing_id=v_booking.listing_id
      AND b.check_in<v_booking.check_out AND b.check_out>v_booking.check_in
      AND ((b.booking_status IN ('confirmed','checked_in') OR (b.booking_status='accepted' AND b.pending_expires_at>v_now))
        OR (v_booking_mode='instant' AND b.booking_status='pending' AND (b.pending_expires_at IS NULL OR b.pending_expires_at>v_now)))
  ) THEN RAISE EXCEPTION 'Dates are no longer available; payment requires manual reconciliation' USING ERRCODE='23P01'; END IF;
  IF v_booking.source_property_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.reservations r
    WHERE r.property_id=v_booking.source_property_id AND r.archived_at IS NULL
      AND r.reservation_status IN ('Confirmed','Checked In')
      AND r.check_in<v_booking.check_out AND r.check_out>v_booking.check_in
  ) THEN RAISE EXCEPTION 'Dates are no longer available on the Hostavation unit calendar; payment requires manual reconciliation' USING ERRCODE='23P01'; END IF;

  INSERT INTO public.booking_payments(
    booking_id,provider,provider_transaction_id,idempotency_key,amount,currency_code,status,provider_payload,succeeded_at
  ) VALUES (
    p_booking_id,p_provider,p_provider_transaction_id,p_idempotency_key,p_amount,p_currency_code,'succeeded',
    coalesce(p_verified_payload,'{}'::jsonb),v_now
  ) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id INTO v_payment_id;
  IF v_payment_id IS NULL THEN RAISE EXCEPTION 'Payment event already processed or conflicts with an existing event' USING ERRCODE='23505'; END IF;

  UPDATE public.booking_core SET booking_status='confirmed',payment_status='paid',pending_expires_at=NULL,updated_at=v_now
  WHERE id=p_booking_id;
  INSERT INTO public.booking_status_history(booking_id,status_type,old_status,new_status,changed_by,reason)
  VALUES(p_booking_id,'booking',v_booking.booking_status,'confirmed',NULL,'Payment verified by XPay webhook');
  INSERT INTO public.booking_status_history(booking_id,status_type,old_status,new_status,changed_by,reason)
  VALUES(p_booking_id,'payment','unpaid','paid',NULL,'Payment verified by XPay webhook');

  SELECT r.rate INTO v_commission_rate FROM public.hv_commission_rules r
  WHERE r.channel='homes' AND r.plan_code='default' AND r.is_active=true
    AND r.effective_from<=v_now AND (r.effective_to IS NULL OR r.effective_to>v_now)
  ORDER BY r.effective_from DESC LIMIT 1;
  IF v_commission_rate IS NULL THEN RAISE EXCEPTION 'Active Homes commission rule is missing.' USING ERRCODE='55000'; END IF;
  v_accommodation_net:=round(coalesce(v_booking.accommodation_net,greatest(v_booking.accommodation_gross-v_booking.discount_amount,0)),2);
  v_commission_amount:=round(v_accommodation_net*v_commission_rate,2);
  INSERT INTO public.host_earnings(
    booking_id,host_user_id,currency_code,accommodation_net,commission_rate,commission_amount,
    host_net_amount,release_at,status
  ) VALUES (
    v_booking.id,v_booking.host_user_id,v_booking.booking_currency,v_accommodation_net,
    v_commission_rate,v_commission_amount,greatest(v_accommodation_net-v_commission_amount,0),
    (v_booking.check_out::timestamp+interval '3 days') AT TIME ZONE 'UTC','pending'
  ) ON CONFLICT (booking_id) DO NOTHING;

  RETURN p_booking_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sfpm_admin_list_marketplace_audit(p_entity_type text, p_entity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid := auth.uid(); v_rows jsonb;
begin
  if v_actor is null or not (public.hv_has_platform_permission('marketplace_moderate') or public.hv_has_platform_permission('audit_logs_view') or public.hv_has_platform_permission('manage_listings_review')) then raise exception 'Marketplace audit permission required.' using errcode='42501'; end if;
  if p_entity_type not in ('guest','individual_host','company_host') or p_entity_id is null then
    raise exception 'Invalid audit target.' using errcode='22023';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into v_rows from (
    select a.id,a.action,a.reason,a.old_values,a.new_values,a.created_at,
      coalesce(nullif(p.full_name,''),u.email,'Platform Admin') as performed_by_name
    from public.platform_marketplace_admin_audit_logs a
    left join public.profiles p on p.id=a.performed_by
    left join auth.users u on u.id=a.performed_by
    where a.entity_type=p_entity_type and a.entity_id=p_entity_id
    order by a.created_at desc limit 100
  ) x;
  return v_rows;
end; $function$
;
