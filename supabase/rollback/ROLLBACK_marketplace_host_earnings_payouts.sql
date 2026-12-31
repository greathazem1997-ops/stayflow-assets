-- Pre-live rollback only. This disables automated host earnings creation and payout actions.
-- It intentionally retains payout tables, commission rules, proof files and audit records.
DROP FUNCTION IF EXISTS public.hv_host_payouts_workflow_ready();
DROP FUNCTION IF EXISTS public.hv_host_refresh_earnings();
DROP FUNCTION IF EXISTS public.hv_host_request_payout(text,jsonb,text);
DROP FUNCTION IF EXISTS public.hv_platform_approve_host_payout(uuid,boolean,text);
DROP FUNCTION IF EXISTS public.hv_platform_execute_host_payout(uuid,text,text,text);
DROP FUNCTION IF EXISTS public.hv_platform_fail_host_payout(uuid,text);
DROP FUNCTION IF EXISTS public.hv_platform_list_host_payouts(text,integer);
DROP FUNCTION IF EXISTS public.hv_platform_set_commission_rule(text,text,numeric);
DROP FUNCTION IF EXISTS public.hv_platform_hold_host_earning(uuid,text);
DROP FUNCTION IF EXISTS public.hv_platform_release_host_earning(uuid,text);
DROP FUNCTION IF EXISTS private.hv_is_host_earning_payout_eligible(uuid);

DROP POLICY IF EXISTS host_payout_proofs_insert ON storage.objects;
DROP POLICY IF EXISTS host_payout_proofs_delete ON storage.objects;

CREATE OR REPLACE FUNCTION public.hv_confirm_homes_booking_payment(p_booking_id uuid, p_provider text, p_provider_transaction_id text, p_amount numeric, p_currency_code text, p_idempotency_key text, p_verified_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.booking_core%rowtype;
  v_existing public.booking_payments%rowtype;
  v_payment_id uuid;
  v_booking_mode text;
  v_now timestamptz := clock_timestamp();
begin
  -- This function is for a trusted server/webhook only, after provider signature
  -- and payment success have been verified outside the database.
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Trusted payment processor required' using errcode='42501';
  end if;

  if p_booking_id is null or p_provider is null or
     p_provider_transaction_id is null or length(trim(p_provider_transaction_id))=0 or
     p_idempotency_key is null or length(trim(p_idempotency_key)) < 12 or
     p_amount is null or p_amount <= 0 or p_currency_code is null then
    raise exception 'Invalid payment confirmation details' using errcode='22023';
  end if;

  select * into v_booking
  from public.booking_core
  where id=p_booking_id
  for update;

  if not found or v_booking.source <> 'homes' then
    raise exception 'Homes booking not found' using errcode='P0002';
  end if;

  select l.booking_mode into v_booking_mode
  from public.marketplace_listings l where l.id=v_booking.listing_id;

  select * into v_existing
  from public.booking_payments
  where idempotency_key=p_idempotency_key
  for update;

  if found then
    if v_existing.booking_id <> p_booking_id or
       v_existing.provider <> p_provider or
       v_existing.provider_transaction_id is distinct from p_provider_transaction_id or
       v_existing.amount <> p_amount or
       v_existing.currency_code <> p_currency_code or
       v_existing.status <> 'succeeded' then
      raise exception 'Payment idempotency key conflicts with existing payment' using errcode='23505';
    end if;
    if v_booking.booking_status='confirmed' and v_booking.payment_status='paid' then
      return v_booking.id;
    end if;
  end if;

  if not ((v_booking_mode='instant' and v_booking.booking_status='pending')
       or (v_booking_mode='request_to_book' and v_booking.booking_status='accepted')) then
    raise exception 'Booking is not approved for payment' using errcode='55000';
  end if;
  if v_booking.pending_expires_at is null or v_booking.pending_expires_at <= v_now then
    raise exception 'Booking payment hold has expired' using errcode='57014';
  end if;
  if p_currency_code <> v_booking.booking_currency or
     p_amount <> v_booking.total_amount then
    raise exception 'Verified payment amount or currency does not match booking total'
      using errcode='22023';
  end if;

  -- Recheck availability at confirmation time, excluding this booking.
  if exists (
    select 1 from public.booking_core b
    where b.id <> v_booking.id
      and b.listing_id=v_booking.listing_id
      and b.check_in < v_booking.check_out
      and b.check_out > v_booking.check_in
      and (
        (b.booking_status in ('confirmed','checked_in') or (b.booking_status='accepted' and b.pending_expires_at>v_now))
        or (v_booking_mode='instant' and b.booking_status='pending' and
            (b.pending_expires_at is null or b.pending_expires_at > v_now))
      )
  ) then
    raise exception 'Dates are no longer available; payment requires manual reconciliation'
      using errcode='23P01';
  end if;

  -- Recheck the linked Hostavation unit calendar as well as marketplace bookings.
  if v_booking.source_property_id is not null and exists (
    select 1 from public.reservations r
    where r.property_id=v_booking.source_property_id
      and r.archived_at is null
      and r.reservation_status in ('Confirmed','Checked In')
      and r.check_in < v_booking.check_out
      and r.check_out > v_booking.check_in
  ) then
    raise exception 'Dates are no longer available on the Hostavation unit calendar; payment requires manual reconciliation'
      using errcode='23P01';
  end if;

  insert into public.booking_payments(
    booking_id,provider,provider_transaction_id,idempotency_key,
    amount,currency_code,status,provider_payload,succeeded_at
  ) values (
    p_booking_id,p_provider,p_provider_transaction_id,p_idempotency_key,
    p_amount,p_currency_code,'succeeded',coalesce(p_verified_payload,'{}'::jsonb),v_now
  )
  on conflict (idempotency_key) do nothing
  returning id into v_payment_id;

  if v_payment_id is null then
    raise exception 'Payment event already processed or conflicts with an existing event'
      using errcode='23505';
  end if;

  update public.booking_core
  set booking_status='confirmed',
      payment_status='paid',
      pending_expires_at=null,
      updated_at=v_now
  where id=p_booking_id;

  insert into public.booking_status_history(
    booking_id,status_type,old_status,new_status,changed_by,reason
  ) values (
    p_booking_id,'booking',v_booking.booking_status,'confirmed',null,'Payment verified by trusted provider webhook'
  );

  insert into public.booking_status_history(
    booking_id,status_type,old_status,new_status,changed_by,reason
  ) values (
    p_booking_id,'payment','unpaid','paid',null,'Payment verified by trusted provider webhook'
  );

  return p_booking_id;
end;
$function$;


-- Do not remove the XPay-only booking payment provider constraint or payout audit data.
