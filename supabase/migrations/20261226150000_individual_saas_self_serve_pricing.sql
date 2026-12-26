-- Individual SaaS self-service subscription catalog and checkout.
-- Branch-only migration: do not apply to Production until separately approved.

-- Retire the previous Individual price tiers. No subscriptions currently exist.
update public.subscription_prices sp
set is_active = false,
    effective_to = coalesce(sp.effective_to, current_date - 1)
where sp.plan_id in (
  select id from public.subscription_plans where account_type = 'personal'
)
and sp.is_active = true;

update public.subscription_plans
set is_active = false, updated_at = now()
where account_type = 'personal';

insert into public.subscription_plans
  (plan_code, plan_name, account_type, min_units, max_units, is_unlimited, is_active, display_order)
values
  ('personal_1', 'Individual · 1 Property', 'personal', 1, 1, false, true, 1),
  ('personal_2_3', 'Individual · 2–3 Properties', 'personal', 2, 3, false, true, 2),
  ('personal_4_5', 'Individual · 4–5 Properties', 'personal', 4, 5, false, true, 3),
  ('personal_6_10', 'Individual · 6–10 Properties', 'personal', 6, 10, false, true, 4),
  ('personal_11_20', 'Individual · 11–20 Properties', 'personal', 11, 20, false, true, 5)
on conflict (plan_code) do update
set plan_name = excluded.plan_name,
    account_type = excluded.account_type,
    min_units = excluded.min_units,
    max_units = excluded.max_units,
    is_unlimited = false,
    is_active = true,
    display_order = excluded.display_order,
    updated_at = now();

-- Per-property prices: annual base; monthly +20% divided by 12;
-- semiannual +10% divided by 2. VAT is added to the invoice, not the catalog price.
insert into public.subscription_prices
  (plan_id, billing_cycle, unit_price, fixed_price, currency,
   annual_discount_percent, effective_from, effective_to, is_active)
select p.id, v.billing_cycle, v.unit_price, null, 'EGP', 0, current_date, null, true
from (values
  ('personal_1',     'annual',     2500.00::numeric),
  ('personal_1',     'monthly',     250.00::numeric),
  ('personal_1',     'semiannual', 1375.00::numeric),
  ('personal_2_3',   'annual',     2250.00::numeric),
  ('personal_2_3',   'monthly',     225.00::numeric),
  ('personal_2_3',   'semiannual', 1237.50::numeric),
  ('personal_4_5',   'annual',     2000.00::numeric),
  ('personal_4_5',   'monthly',     200.00::numeric),
  ('personal_4_5',   'semiannual', 1100.00::numeric),
  ('personal_6_10',  'annual',     1750.00::numeric),
  ('personal_6_10',  'monthly',     175.00::numeric),
  ('personal_6_10',  'semiannual',  962.50::numeric),
  ('personal_11_20', 'annual',     1500.00::numeric),
  ('personal_11_20', 'monthly',     150.00::numeric),
  ('personal_11_20', 'semiannual',  825.00::numeric)
) as v(plan_code, billing_cycle, unit_price)
join public.subscription_plans p on p.plan_code = v.plan_code
where not exists (
  select 1 from public.subscription_prices old
  where old.plan_id = p.id
    and old.billing_cycle = v.billing_cycle
    and old.is_active = true
    and old.effective_to is null
);

-- Ensure the singleton VAT configuration exists in clean Staging databases.
-- Preserve an existing currency and invoice prefix; only enforce the approved VAT settings.
insert into public.billing_settings (id, vat_enabled, vat_rate)
values (1, true, 14)
on conflict (id) do update
set vat_enabled = excluded.vat_enabled,
    vat_rate = excluded.vat_rate,
    updated_at = now();

-- Marketplace Hosts can provision their own Personal Billing Account after approval.
create or replace function public.sf_billing_get_or_create_personal_account()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_account_id uuid;
  v_account_name text;
  v_account_status text;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text, 0)
  );

  if not exists (
    select 1 from public.marketplace_host_accounts h
    where h.user_id = v_user_id and h.status = 'active'
  ) then
    raise exception 'An approved active Marketplace Host account is required'
      using errcode = '42501';
  end if;

  select b.id, b.status into v_account_id, v_account_status
  from public.billing_accounts b
  where b.owner_user_id = v_user_id
    and b.account_type = 'personal'
    and b.status <> 'closed'
  for update;

  if v_account_id is not null then
    if v_account_status <> 'active' then
      raise exception 'Your Personal Billing Account is not active. Contact Hostavation Support.'
        using errcode = '42501';
    end if;
    return jsonb_build_object(
      'success', true,
      'billing_account_id', v_account_id,
      'created', false
    );
  end if;

  select coalesce(nullif(pg_catalog.btrim(p.full_name), ''), 'Individual Host')
    into v_account_name
  from public.profiles p
  where p.id = v_user_id and p.is_active = true;

  if v_account_name is null then
    raise exception 'An active user profile is required' using errcode = '42501';
  end if;

  v_account_name := v_account_name || ' · Individual';

  insert into public.billing_accounts
    (account_type, owner_user_id, company_id, account_name, status)
  values
    ('personal', v_user_id, null, v_account_name, 'active')
  returning id into v_account_id;

  insert into public.billing_account_members
    (billing_account_id, user_id, member_role, added_by)
  values (v_account_id, v_user_id, 'owner', v_user_id);

  insert into public.wallets
    (billing_account_id, currency, balance, status)
  values (v_account_id, 'EGP', 0, 'active');

  insert into public.billing_audit_logs
    (billing_account_id, actor_user_id, actor_role, action, entity_type, entity_id, new_values)
  values (
    v_account_id, v_user_id, 'billing_admin',
    'personal_billing_account_self_created', 'billing_account', v_account_id,
    jsonb_build_object('account_type', 'personal', 'owner_user_id', v_user_id)
  );

  return jsonb_build_object(
    'success', true,
    'billing_account_id', v_account_id,
    'account_name', v_account_name,
    'created', true
  );
end;
$function$;

revoke all on function public.sf_billing_get_or_create_personal_account() from public, anon;
grant execute on function public.sf_billing_get_or_create_personal_account() to authenticated;

-- Self-service checkout accepts a requested property capacity, including before
-- the host has added their first property. The selected capacity is snapshotted.
create or replace function public.sf_billing_create_personal_subscription_checkout(
  p_billing_account_id uuid,
  p_plan_id uuid,
  p_billing_cycle text,
  p_payment_method_id uuid,
  p_idempotency_key text,
  p_requested_unit_count integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_account public.billing_accounts%rowtype;
  v_plan public.subscription_plans%rowtype;
  v_price public.subscription_prices%rowtype;
  v_method public.payment_methods%rowtype;
  v_existing_payment_id uuid;
  v_existing_payment_status text;
  v_unit_count integer := p_requested_unit_count;
  v_active_properties integer;
  v_subtotal numeric(14,2);
  v_vat_rate numeric(5,2);
  v_vat numeric(14,2);
  v_total numeric(14,2);
  v_subscription_id uuid;
  v_invoice_id uuid;
  v_payment_id uuid;
  v_invoice_number text;
  v_period_end timestamptz;
  v_prefix text;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_idempotency_key is null or length(pg_catalog.btrim(p_idempotency_key)) < 12
     or length(p_idempotency_key) > 200 then
    raise exception 'A valid idempotency key is required' using errcode = '22023';
  end if;
  if p_billing_cycle not in ('monthly','semiannual','annual') then
    raise exception 'Unsupported billing cycle' using errcode = '22023';
  end if;
  if v_unit_count is null or v_unit_count < 1 or v_unit_count > 20 then
    raise exception 'Choose between 1 and 20 properties' using errcode = '22023';
  end if;

  select * into v_account
  from public.billing_accounts b
  where b.id = p_billing_account_id
    and b.account_type = 'personal'
    and b.owner_user_id = v_user_id
    and b.status = 'active'
  for update;

  if not found then
    raise exception 'Personal Billing Account access denied' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.marketplace_host_accounts h
    where h.user_id = v_user_id and h.status = 'active'
  ) then
    raise exception 'An approved active Marketplace Host account is required'
      using errcode = '42501';
  end if;

  select p.id, p.status into v_existing_payment_id, v_existing_payment_status
  from public.payments p
  where p.billing_account_id = p_billing_account_id
    and p.idempotency_key = p_idempotency_key;

  if found then
    if v_existing_payment_status in ('pending','processing','succeeded') then
      select p.invoice_id, p.subscription_id
        into v_invoice_id, v_subscription_id
      from public.payments p where p.id = v_existing_payment_id;
      return jsonb_build_object(
        'success', true, 'idempotent_replay', true,
        'payment_id', v_existing_payment_id,
        'invoice_id', v_invoice_id,
        'subscription_id', v_subscription_id
      );
    end if;
    raise exception 'This checkout attempt has already failed. Start a new attempt.'
      using errcode = '22023';
  end if;

  select count(*)::integer into v_active_properties
  from public.properties pr
  where pr.billing_account_id = p_billing_account_id
    and lower(pg_catalog.btrim(pr.status)) = 'active';

  if v_active_properties > v_unit_count then
    raise exception 'Selected capacity is below the number of active linked properties'
      using errcode = '22023';
  end if;

  select * into v_plan
  from public.subscription_plans pl
  where pl.id = p_plan_id
    and pl.account_type = 'personal'
    and pl.is_active
    and v_unit_count >= pl.min_units
    and (pl.is_unlimited or v_unit_count <= pl.max_units);

  if not found then
    raise exception 'Selected plan does not match the requested property capacity'
      using errcode = '22023';
  end if;

  select * into v_price
  from public.subscription_prices sp
  where sp.plan_id = v_plan.id
    and sp.billing_cycle = p_billing_cycle
    and sp.is_active
    and sp.effective_from <= current_date
    and (sp.effective_to is null or sp.effective_to >= current_date)
  order by sp.effective_from desc
  limit 1;

  if not found or v_price.unit_price is null or v_price.fixed_price is not null then
    raise exception 'No valid per-property price exists for this plan and billing cycle'
      using errcode = '22023';
  end if;

  v_subtotal := pg_catalog.round(v_price.unit_price * v_unit_count, 2);

  select bs.vat_rate, bs.invoice_prefix
    into v_vat_rate, v_prefix
  from public.billing_settings bs
  where bs.id = 1 and bs.vat_enabled;

  if not found then
    raise exception 'VAT settings are not configured' using errcode = '22023';
  end if;

  if v_vat_rate <> 14 then
    raise exception 'VAT configuration must be 14 percent before checkout'
      using errcode = '22023';
  end if;

  v_vat := pg_catalog.round(v_subtotal * v_vat_rate / 100, 2);
  v_total := v_subtotal + v_vat;

  select * into v_method
  from public.payment_methods pm
  where pm.id = p_payment_method_id
    and pm.method_code = 'xpay_card'
    and pm.provider = 'xpay'
    and pm.is_active
    and pm.is_customer_visible;

  if not found then
    raise exception 'XPay card checkout is not currently available'
      using errcode = '22023';
  end if;

  -- A failed prior attempt must not leave a scheduled subscription blocking retry.
  update public.subscriptions s
  set status = 'cancelled', updated_at = now()
  where s.billing_account_id = p_billing_account_id
    and s.status = 'scheduled'
    and exists (
      select 1 from public.payments oldp
      where oldp.subscription_id = s.id
        and oldp.status in ('failed','cancelled')
    );

  update public.invoices i
  set status = 'void'
  where i.billing_account_id = p_billing_account_id
    and i.status in ('issued','overdue')
    and exists (
      select 1 from public.payments oldp
      where oldp.invoice_id = i.id
        and oldp.status in ('failed','cancelled')
    );

  if exists (
    select 1 from public.subscriptions s
    where s.billing_account_id = p_billing_account_id
      and s.status in ('trialing','active','past_due','grace_period','scheduled','suspended')
  ) then
    raise exception 'This account already has a pending or current subscription'
      using errcode = '23505';
  end if;

  v_period_end := case p_billing_cycle
    when 'monthly' then now() + interval '1 month'
    when 'semiannual' then now() + interval '6 months'
    when 'annual' then now() + interval '1 year'
  end;

  insert into public.subscriptions (
    billing_account_id, plan_id, status, unit_count, billing_cycle,
    starts_at, current_period_start, current_period_end, auto_renew,
    currency, unit_price_snapshot, fixed_price_snapshot,
    discount_percent_snapshot, subtotal_snapshot, vat_rate_snapshot,
    total_snapshot, created_by
  ) values (
    p_billing_account_id, v_plan.id, 'scheduled', v_unit_count, p_billing_cycle,
    now(), now(), v_period_end, false,
    v_price.currency, v_price.unit_price, null,
    0, v_subtotal, v_vat_rate, v_total, v_user_id
  ) returning id into v_subscription_id;

  v_invoice_number := coalesce(v_prefix,'HV') || '-' ||
    to_char(now() at time zone 'UTC','YYYYMMDD') || '-' ||
    upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));

  insert into public.invoices (
    invoice_number,billing_account_id,subscription_id,invoice_type,status,currency,
    subtotal,discount_amount,taxable_amount,vat_rate,vat_amount,total_amount,
    issued_at,due_at,customer_snapshot,created_by
  ) values (
    v_invoice_number,p_billing_account_id,v_subscription_id,'subscription','issued',
    v_price.currency,v_subtotal,0,v_subtotal,v_vat_rate,v_vat,
    v_total,now(),now()+interval '1 day',
    jsonb_build_object('account_name',v_account.account_name,'account_type','personal'),
    v_user_id
  ) returning id into v_invoice_id;

  insert into public.invoice_items (
    invoice_id,item_type,description,quantity,unit_price,discount_amount,line_subtotal,metadata
  ) values (
    v_invoice_id,'subscription',
    v_plan.plan_name || ' (' || v_unit_count || ' properties · ' || p_billing_cycle || ')',
    v_unit_count,v_price.unit_price,0,v_subtotal,
    jsonb_build_object(
      'plan_code',v_plan.plan_code,'unit_count',v_unit_count,
      'billing_cycle',p_billing_cycle,'annual_price_per_property',
      case v_plan.plan_code
        when 'personal_1' then 2500
        when 'personal_2_3' then 2250
        when 'personal_4_5' then 2000
        when 'personal_6_10' then 1750
        when 'personal_11_20' then 1500
      end,
      'monthly_surcharge_percent',20,'semiannual_surcharge_percent',10
    )
  );

  insert into public.payments (
    billing_account_id,invoice_id,subscription_id,payment_method_id,payment_method_code,
    provider,idempotency_key,status,amount,currency,initiated_by
  ) values (
    p_billing_account_id,v_invoice_id,v_subscription_id,v_method.id,v_method.method_code,
    v_method.provider,p_idempotency_key,'pending',v_total,v_price.currency,v_user_id
  ) returning id into v_payment_id;

  insert into public.subscription_audit_logs (
    billing_account_id,subscription_id,action,reason,new_values,performed_by
  ) values (
    p_billing_account_id,v_subscription_id,'checkout_created',
    'Individual subscription checkout created; activation awaits trusted XPay confirmation.',
    jsonb_build_object('plan_code',v_plan.plan_code,'unit_count',v_unit_count,
      'billing_cycle',p_billing_cycle,'invoice_id',v_invoice_id,'payment_id',v_payment_id,
      'subtotal',v_subtotal,'vat_rate',v_vat_rate,'vat_amount',v_vat,'total_amount',v_total),
    v_user_id
  );

  insert into public.billing_audit_logs (
    billing_account_id,actor_user_id,actor_role,action,entity_type,entity_id,new_values
  ) values (
    p_billing_account_id,v_user_id,'billing_admin','personal_subscription_checkout_created',
    'subscription',v_subscription_id,
    jsonb_build_object('invoice_id',v_invoice_id,'payment_id',v_payment_id,
      'unit_count',v_unit_count,'amount',v_total,'currency',v_price.currency)
  );

  return jsonb_build_object(
    'success',true,'idempotent_replay',false,
    'subscription_id',v_subscription_id,'invoice_id',v_invoice_id,
    'payment_id',v_payment_id,'invoice_number',v_invoice_number,
    'unit_count',v_unit_count,'plan_code',v_plan.plan_code,
    'billing_cycle',p_billing_cycle,'subtotal',v_subtotal,
    'discount_amount',0,'taxable_amount',v_subtotal,
    'vat_rate',v_vat_rate,'vat_amount',v_vat,
    'total_amount',v_total,'currency',v_price.currency,
    'subscription_status','scheduled','payment_status','pending'
  );
end;
$function$;

revoke all on function public.sf_billing_create_personal_subscription_checkout(uuid,uuid,text,uuid,text,integer) from public, anon;
grant execute on function public.sf_billing_create_personal_subscription_checkout(uuid,uuid,text,uuid,text,integer) to authenticated;
