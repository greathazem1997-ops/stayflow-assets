-- Individual SaaS purchases are capacity purchases, not property-linked purchases.
-- A personal subscription may be paid before the host has added any properties.
create or replace function private.sf_billing_finalize_paid_payment(
  p_payment_id uuid,
  p_actor_user_id uuid,
  p_actor_role text,
  p_provider_transaction_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_payment public.payments%rowtype;
  v_invoice public.invoices%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_account_type text;
  v_active_count integer;
  v_linked_count integer;
  v_unit_price numeric(14,2);
begin
  select * into v_payment
  from public.payments
  where id=p_payment_id
  for update;
  if not found then raise exception 'Payment not found' using errcode='P0002'; end if;

  select ba.account_type into v_account_type
  from public.billing_accounts ba
  where ba.id=v_payment.billing_account_id;
  if not found then raise exception 'Billing account not found' using errcode='P0002'; end if;

  if v_payment.status='succeeded' then
    return jsonb_build_object('success',true,'already_processed',true,
      'payment_id',v_payment.id,'subscription_id',v_payment.subscription_id,
      'invoice_id',v_payment.invoice_id);
  end if;
  if v_payment.status <> 'pending' then
    raise exception 'Only pending payments can be confirmed' using errcode='22023';
  end if;
  if v_payment.invoice_id is null or v_payment.subscription_id is null then
    raise exception 'Payment is not linked to a subscription invoice' using errcode='23514';
  end if;

  select * into v_invoice from public.invoices
  where id=v_payment.invoice_id and billing_account_id=v_payment.billing_account_id
  for update;
  if not found or v_invoice.status not in ('issued','overdue') then
    raise exception 'Invoice is not payable' using errcode='23514';
  end if;
  if v_payment.amount <> v_invoice.total_amount or v_payment.currency <> v_invoice.currency then
    raise exception 'Payment amount or currency does not match invoice' using errcode='23514';
  end if;

  select * into v_subscription from public.subscriptions
  where id=v_payment.subscription_id
    and billing_account_id=v_payment.billing_account_id
  for update;
  if not found or v_subscription.status <> 'scheduled' then
    raise exception 'Subscription is not awaiting payment' using errcode='23514';
  end if;
  if v_subscription.total_snapshot <> v_invoice.total_amount then
    raise exception 'Subscription total does not match invoice' using errcode='23514';
  end if;

  select count(*)::integer into v_active_count
  from public.properties pr
  where pr.billing_account_id=v_payment.billing_account_id
    and lower(btrim(pr.status))='active';

  if v_account_type='personal' then
    -- Individual users buy property capacity up front. Zero active properties
    -- is valid, and inactive properties do not consume an active slot.
    if v_active_count > v_subscription.unit_count then
      raise exception 'Active properties exceed purchased capacity' using errcode='23514';
    end if;
  else
    -- Preserve the existing company subscription contract.
    if v_active_count <> v_subscription.unit_count then
      raise exception 'Active unit count changed after checkout; regenerate checkout before payment confirmation' using errcode='23514';
    end if;

    select count(*)::integer into v_linked_count
    from public.properties pr
    join public.subscription_items si on si.property_id=pr.id and si.status='active'
    where pr.billing_account_id=v_payment.billing_account_id
      and lower(btrim(pr.status))='active';
    if v_linked_count > 0 then
      raise exception 'One or more active properties already have an active subscription item' using errcode='23505';
    end if;
  end if;

  v_unit_price := case
    when v_subscription.unit_count > 0
      then round(v_subscription.subtotal_snapshot / v_subscription.unit_count,2)
    else 0
  end;

  update public.payments
  set status='succeeded',
      provider_transaction_id=coalesce(p_provider_transaction_id,provider_transaction_id),
      processed_at=now(),failure_code=null,failure_message=null
  where id=v_payment.id;

  update public.invoices
  set status='paid',amount_paid=total_amount,paid_at=now()
  where id=v_invoice.id;

  update public.subscriptions
  set status='active',starts_at=now(),current_period_start=now(),updated_at=now()
  where id=v_subscription.id;

  if v_account_type <> 'personal' then
    insert into public.subscription_items(
      subscription_id,billing_account_id,property_id,status,
      unit_price_snapshot,currency,started_at,created_by
    )
    select v_subscription.id,v_payment.billing_account_id,pr.id,'active',
      v_unit_price,v_subscription.currency,now(),p_actor_user_id
    from public.properties pr
    where pr.billing_account_id=v_payment.billing_account_id
      and lower(btrim(pr.status))='active';
  end if;

  insert into public.subscription_audit_logs(
    billing_account_id,subscription_id,action,reason,old_values,new_values,performed_by
  ) values (
    v_payment.billing_account_id,v_subscription.id,'payment_confirmed',
    'Payment confirmed by trusted payment workflow.',
    jsonb_build_object('subscription_status','scheduled','payment_status','pending'),
    jsonb_build_object('subscription_status','active','payment_status','succeeded',
      'invoice_status','paid','provider_transaction_id',p_provider_transaction_id,
      'account_type',v_account_type,'active_properties',v_active_count,
      'purchased_capacity',v_subscription.unit_count),
    p_actor_user_id
  );

  insert into public.billing_audit_logs(
    billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,new_values
  ) values (
    v_payment.billing_account_id,p_actor_user_id,p_actor_role,
    'subscription_payment_confirmed','payment',v_payment.id,
    jsonb_build_object('invoice_id',v_invoice.id,'subscription_id',v_subscription.id,
      'amount',v_payment.amount,'currency',v_payment.currency,
      'provider_transaction_id',p_provider_transaction_id)
  );

  return jsonb_build_object('success',true,'already_processed',false,
    'payment_id',v_payment.id,'invoice_id',v_invoice.id,
    'subscription_id',v_subscription.id,'subscription_status','active',
    'payment_status','succeeded','linked_units',
    case when v_account_type='personal' then 0 else v_active_count end,
    'purchased_capacity',v_subscription.unit_count);
end;
$function$;
