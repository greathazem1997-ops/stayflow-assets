create or replace function public.sf_adjust_reservation_payment_balance(
  p_reservation_id uuid, p_new_paid_amount numeric, p_reason text
)
returns table (reservation_id uuid, old_paid_amount numeric, new_paid_amount numeric, new_payment_status text)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_company_id uuid;
  v_profile_role text;
  v_is_super_admin boolean;
  v_reservation public.reservations%rowtype;
  v_new_status text;
  v_ledger_net numeric(14,2);
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if p_new_paid_amount is null or p_new_paid_amount < 0 or p_new_paid_amount <> round(p_new_paid_amount, 2) then
    raise exception 'Enter a valid paid amount (zero or greater, up to two decimals)';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'Adjustment reason is required'; end if;

  select p.company_id, p.role, p.is_super_admin into v_company_id, v_profile_role, v_is_super_admin
  from public.profiles p join public.companies c on c.id = p.company_id
  where p.id = v_uid and p.is_active = true and c.is_active = true;

  if not found or v_company_id is null or v_is_super_admin is distinct from true then
    raise exception 'Only an active company Super Admin can adjust reservation payment balances';
  end if;

  select * into v_reservation from public.reservations r
  where r.id = p_reservation_id and r.company_id = v_company_id for update;
  if not found then raise exception 'Reservation not found or access denied'; end if;
  if p_new_paid_amount > coalesce(v_reservation.total_amount, 0) then raise exception 'Paid amount cannot exceed reservation total'; end if;

  select coalesce(sum(case
    when rpt.transaction_type in ('Payment','Legacy Import') then rpt.amount
    when rpt.transaction_type = 'Refund' then -rpt.amount
    else 0 end),0)
  into v_ledger_net
  from public.reservation_payment_transactions rpt
  where rpt.reservation_id = p_reservation_id and rpt.company_id = v_company_id;

  if p_new_paid_amount < v_ledger_net then
    raise exception 'Paid amount cannot be lower than the recorded payment ledger balance (%)', v_ledger_net;
  end if;

  if p_new_paid_amount = 0 then v_new_status := 'Unpaid';
  elsif p_new_paid_amount >= v_reservation.total_amount then v_new_status := 'Paid';
  else v_new_status := 'Partially Paid'; end if;

  if v_reservation.paid_amount is not distinct from p_new_paid_amount
     and v_reservation.payment_status is not distinct from v_new_status then
    raise exception 'No payment balance change detected';
  end if;

  perform pg_catalog.set_config('hostavation.reservation_mutation', 'payment', true);
  update public.reservations set paid_amount = p_new_paid_amount, payment_status = v_new_status, updated_at = now()
  where id = p_reservation_id and company_id = v_company_id;

  insert into public.reservation_audit_logs (
    company_id, reservation_id, actor_user_id, actor_auth_role, actor_profile_role,
    action, source, external_booking_id, changed_fields, old_values, new_values, request_id
  ) values (
    v_company_id, p_reservation_id, v_uid,
    nullif(current_setting('request.jwt.claim.role', true), ''), v_profile_role,
    'UPDATE', 'admin_payment_adjustment', v_reservation.external_booking_id,
    array['paid_amount','payment_status','adjustment_reason']::text[],
    jsonb_build_object('paid_amount',v_reservation.paid_amount,'payment_status',v_reservation.payment_status),
    jsonb_build_object('paid_amount',p_new_paid_amount,'payment_status',v_new_status,'adjustment_reason',btrim(p_reason)),
    nullif((nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-request-id'), '')
  );
  return query select p_reservation_id, v_reservation.paid_amount, p_new_paid_amount, v_new_status;
end;
$function$;
revoke all on function public.sf_adjust_reservation_payment_balance(uuid,numeric,text) from public, anon;
grant execute on function public.sf_adjust_reservation_payment_balance(uuid,numeric,text) to authenticated;