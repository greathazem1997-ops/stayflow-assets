-- XPay integration foundation. Review and apply only after Test Mode validation.
create table if not exists public.xpay_checkout_sessions (
  id uuid primary key default gen_random_uuid(),
  checkout_type text not null check (checkout_type in ('saas','homes')),
  payment_id uuid null references public.payments(id) on delete restrict,
  booking_id uuid null,
  created_by uuid not null references auth.users(id) on delete restrict,
  request_key text not null unique,
  xpay_session_id text unique,
  checkout_url text,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'creating'
    check (status in ('creating','open','awaiting_payment','paid','failed','expired','reconciliation_required')),
  payment_intent_id text,
  last_event_id text,
  provider_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint xpay_checkout_flow_target_check check (
    (checkout_type='saas' and payment_id is not null and booking_id is null)
    or (checkout_type='homes' and booking_id is not null and payment_id is null)
  )
);

-- Production has booking_core. Some isolated test baselines do not; keep the
-- Homes foreign key where that table exists without fabricating a placeholder.
do $$
begin
  if to_regclass('public.booking_core') is not null
     and not exists (
       select 1
       from pg_constraint
       where conrelid = 'public.xpay_checkout_sessions'::regclass
         and conname = 'xpay_checkout_sessions_booking_id_fkey'
     ) then
    alter table public.xpay_checkout_sessions
      add constraint xpay_checkout_sessions_booking_id_fkey
      foreign key (booking_id) references public.booking_core(id) on delete restrict;
  end if;
end $$;

create index if not exists xpay_checkout_sessions_payment_idx
  on public.xpay_checkout_sessions(payment_id) where payment_id is not null;
create index if not exists xpay_checkout_sessions_booking_idx
  on public.xpay_checkout_sessions(booking_id) where booking_id is not null;

-- Prevent concurrent requests from creating more than one active checkout
-- for the same SaaS payment or Homes booking.
create unique index if not exists xpay_one_active_checkout_per_payment
  on public.xpay_checkout_sessions(payment_id)
  where payment_id is not null and status in ('creating','open','awaiting_payment');
create unique index if not exists xpay_one_active_checkout_per_booking
  on public.xpay_checkout_sessions(booking_id)
  where booking_id is not null and status in ('creating','open','awaiting_payment');

create table if not exists public.xpay_webhook_events (
  event_id text primary key,
  event_type text not null,
  session_id text,
  processing_status text not null default 'received'
    check (processing_status in ('received','processing','processed','ignored','failed')),
  error_message text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

alter table public.xpay_checkout_sessions enable row level security;
alter table public.xpay_webhook_events enable row level security;

revoke all on public.xpay_checkout_sessions from anon, authenticated;
revoke all on public.xpay_webhook_events from anon, authenticated;
grant all on public.xpay_checkout_sessions to service_role;
grant all on public.xpay_webhook_events to service_role;

insert into public.payment_methods
  (method_code, display_name, method_type, provider, is_active, is_customer_visible, display_order, configuration)
values
  ('xpay_card', 'Online Payment', 'card', 'xpay', false, false, 15, '{"integration":"hosted_checkout"}'::jsonb)
on conflict (method_code) do update
set display_name=excluded.display_name,
    method_type=excluded.method_type,
    provider='xpay',
    is_active=false,
    is_customer_visible=false,
    configuration=excluded.configuration,
    updated_at=now();

-- Keep booking_payments provider explicit at insert sites; do not change the table-wide default.

-- Atomically claim each webhook event. Concurrent deliveries cannot process the same event.
create or replace function public.xpay_claim_webhook_event(
  p_event_id text, p_event_type text, p_session_id text
) returns text
language plpgsql security definer set search_path = ''
as $$
declare v_status text;
begin
  insert into public.xpay_webhook_events(event_id,event_type,session_id,processing_status)
  values (p_event_id,p_event_type,p_session_id,'processing')
  on conflict (event_id) do nothing;
  if found then return 'claimed'; end if;

  update public.xpay_webhook_events
     set processing_status='processing', event_type=p_event_type,
         session_id=p_session_id, error_message=null, received_at=now()
   where event_id=p_event_id
     and (processing_status in ('received','failed')
          or (processing_status='processing' and received_at < now()-interval '5 minutes'));
  if found then return 'claimed'; end if;

  select processing_status into v_status
    from public.xpay_webhook_events where event_id=p_event_id;
  if v_status in ('processed','ignored') then return 'duplicate'; end if;
  return 'busy';
end;
$$;
revoke all on function public.xpay_claim_webhook_event(text,text,text) from public, anon, authenticated;
grant execute on function public.xpay_claim_webhook_event(text,text,text) to service_role;
