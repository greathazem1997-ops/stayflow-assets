-- Platform permission helper: prevent authenticated callers from probing
-- another user's company permissions. Existing RLS policies and RPCs call this
-- helper with auth.uid(), so legitimate self-checks remain unchanged.
CREATE OR REPLACE FUNCTION public.sf_has_company_permission(
  p_company_id uuid,
  p_user_id uuid,
  p_module text,
  p_action text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT
    (SELECT auth.uid()) IS NOT NULL
    AND p_user_id = (SELECT auth.uid())
    AND (
      EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.companies c
          ON c.id = p.company_id
         AND c.is_active = true
        WHERE p.id = p_user_id
          AND p.company_id = p_company_id
          AND p.is_active = true
          AND p.company_saas_access = true
          AND (p.role IN ('owner', 'admin') OR p.is_super_admin = true)
      )
      OR EXISTS (
        SELECT 1
        FROM public.company_user_permissions cup
        JOIN public.permission_catalog pc ON pc.id = cup.permission_id
        JOIN public.profiles p
          ON p.id = cup.user_id
         AND p.company_id = cup.company_id
         AND p.is_active = true
         AND p.company_saas_access = true
        JOIN public.companies c
          ON c.id = cup.company_id
         AND c.is_active = true
        WHERE cup.company_id = p_company_id
          AND cup.user_id = p_user_id
          AND p.role = 'employee'
          AND COALESCE(p.is_super_admin, false) = false
          AND pc.module_key = p_module
          AND pc.action_key = p_action
          AND pc.is_active = true
          AND cup.is_allowed = true
      )
    );
$function$;

COMMENT ON FUNCTION public.sf_has_company_permission(uuid,uuid,text,text)
IS 'Checks company permissions for the authenticated user only; prevents cross-user permission probing.';

-- is_platform_admin() is an authenticated policy helper, not a public API.
-- Keep it available to signed-in users for existing RLS policies, but not anon.
REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;

-- These are trigger-only SECURITY DEFINER functions. Do not expose direct
-- invocation to anon; retain execution for authenticated/service operations.
REVOKE ALL ON FUNCTION public.hv_sync_homes_booking_to_saas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hv_sync_homes_booking_to_saas() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.sf_ensure_ota_reservation_deposit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sf_ensure_ota_reservation_deposit() TO authenticated, service_role;

-- Internal-only equivalent for trusted SECURITY DEFINER triggers that must
-- evaluate permissions for multiple company users. The public helper remains
-- self-only to prevent authenticated cross-user permission probing.
CREATE OR REPLACE FUNCTION private.sf_has_company_permission_for_user(
  p_company_id uuid,p_user_id uuid,p_module text,p_action text
)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.companies c ON c.id=p.company_id AND c.is_active=true
    WHERE p.id=p_user_id AND p.company_id=p_company_id
      AND p.is_active=true AND p.company_saas_access=true
      AND (p.role IN ('owner','admin') OR p.is_super_admin=true)
  ) OR EXISTS (
    SELECT 1 FROM public.company_user_permissions cup
    JOIN public.permission_catalog pc ON pc.id=cup.permission_id
    JOIN public.profiles p ON p.id=cup.user_id AND p.company_id=cup.company_id
      AND p.is_active=true AND p.company_saas_access=true
    JOIN public.companies c ON c.id=cup.company_id AND c.is_active=true
    WHERE cup.company_id=p_company_id AND cup.user_id=p_user_id
      AND p.role='employee' AND coalesce(p.is_super_admin,false)=false
      AND pc.module_key=p_module AND pc.action_key=p_action
      AND pc.is_active=true AND cup.is_allowed=true
  );
$function$;
REVOKE ALL ON FUNCTION private.sf_has_company_permission_for_user(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;


CREATE OR REPLACE FUNCTION public.sf_notify_direct_booking_payment_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_res record;
  v_guest text;
  v_property text;
  v_method text;
  v_event text;
  v_title text;
  v_message text;
  v_severity text := 'Info';
  v_user record;
  v_amount text;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then return new; end if;
    v_event := 'DirectBookingPaymentSubmitted';
    v_title := 'Direct Booking Payment Submitted';
  else
    if old.status is not distinct from new.status then return new; end if;
    if old.status <> 'pending' then return new; end if;
    if new.status = 'approved' then
      v_event := 'DirectBookingPaymentApproved';
      v_title := 'Direct Booking Payment Approved';
    elsif new.status = 'rejected' then
      v_event := 'DirectBookingPaymentRejected';
      v_title := 'Direct Booking Payment Rejected';
      v_severity := 'Warning';
    elsif new.status = 'expired' then
      v_event := 'DirectBookingPaymentExpired';
      v_title := 'Direct Booking Payment Expired';
      v_severity := 'Warning';
    else
      return new;
    end if;
  end if;

  select r.id, r.company_id, r.property_id, r.guest_id, r.check_in, r.check_out,
         r.currency, r.total_amount, r.reservation_status,
         g.full_name as guest_name, p.property_name
    into v_res
    from public.reservations r
    left join public.guests g on g.id = r.guest_id and g.company_id = r.company_id
    left join public.properties p on p.id = r.property_id and p.company_id = r.company_id
   where r.id = new.reservation_id and r.company_id = new.company_id;

  if not found then return new; end if;

  select display_name into v_method
    from public.company_payment_methods
   where id = new.payment_method_id and company_id = new.company_id;

  v_amount := to_char(new.submitted_amount, 'FM999,999,999,990.00') || ' ' || new.currency;
  v_message := 'Unit: ' || coalesce(v_res.property_name,'Property')
    || ' | Guest: ' || coalesce(v_res.guest_name,'Guest')
    || ' | Reservation: ' || v_res.id::text
    || ' | Amount: ' || v_amount
    || ' | Method: ' || coalesce(v_method,'Payment method')
    || ' | Status: ' || new.status;

  for v_user in
    select p.id
      from public.profiles p
     where p.company_id = new.company_id
       and p.is_active = true
       and private.sf_has_company_permission_for_user(new.company_id,p.id,'payment_verification','manage')
  loop
    perform public.stayflow_create_notification(
      p_company_id := new.company_id,
      p_source_module := 'Reservations',
      p_event_type := v_event,
      p_title := v_title,
      p_message := v_message,
      p_severity := v_severity,
      p_entity_type := 'reservation',
      p_entity_id := new.reservation_id,
      p_action_url := '/reservations',
      p_dedupe_key := 'direct-payment:' || new.id::text || ':' || new.status || ':' || v_user.id::text,
      p_metadata := jsonb_build_object(
        'verification_id',new.id,
        'reservation_id',new.reservation_id,
        'payment_method',v_method,
        'submitted_amount',new.submitted_amount,
        'currency',new.currency,
        'verification_status',new.status,
        'review_deadline',new.review_deadline,
        'rejection_reason',new.rejection_reason
      ),
      p_recipient_user_id := v_user.id
    );
  end loop;

  return new;
end;
$function$
;
