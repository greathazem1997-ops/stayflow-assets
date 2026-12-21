-- Hostavation: Property Utilities & Inventory
-- Applied to Production project lgqqdtbctaabhvokztmh on 2026-12-21.

create table if not exists public.property_utilities (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null,
  company_id uuid not null,
  landline_number text,
  internet_connection_type text,
  internet_provider text,
  internet_package_name text,
  internet_speed text,
  electricity_charging_method text,
  water_charging_method text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint property_utilities_property_company_unique unique (property_id, company_id),
  constraint property_utilities_property_company_fk foreign key (property_id, company_id)
    references public.properties(id, company_id) on delete cascade
);

create table if not exists public.property_inventory (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null,
  company_id uuid not null,
  item_name text not null,
  category text not null default 'Other',
  quantity integer not null default 1 check (quantity > 0),
  item_condition text not null default 'Good'
    check (item_condition in ('New','Good','Fair','Needs Replacement')),
  notes text,
  guest_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint property_inventory_property_company_fk foreign key (property_id, company_id)
    references public.properties(id, company_id) on delete cascade
);

create index if not exists property_inventory_property_company_idx
  on public.property_inventory(property_id, company_id);

alter table public.property_utilities enable row level security;
alter table public.property_inventory enable row level security;

revoke all on public.property_utilities from anon, authenticated;
revoke all on public.property_inventory from anon, authenticated;
grant select, insert, update, delete on public.property_utilities to authenticated;
grant select, insert, update, delete on public.property_inventory to authenticated;

create policy property_utilities_company_all on public.property_utilities
for all to authenticated
using (company_id = (select public.current_user_company_id()))
with check (company_id = (select public.current_user_company_id()));

create policy property_utilities_host_read on public.property_utilities
for select to authenticated
using (
  exists (select 1 from public.marketplace_listings l
    where l.source_property_id = property_utilities.property_id
      and l.host_user_id = (select auth.uid()))
  or exists (select 1 from public.marketplace_listings l
    where l.source_property_id = property_utilities.property_id
      and public.hv_is_listing_cohost(l.id))
);

create policy property_utilities_host_insert on public.property_utilities
for insert to authenticated
with check (exists (select 1 from public.marketplace_listings l
  where l.source_property_id = property_utilities.property_id
    and l.host_user_id = (select auth.uid())));

create policy property_utilities_host_update on public.property_utilities
for update to authenticated
using (exists (select 1 from public.marketplace_listings l
  where l.source_property_id = property_utilities.property_id
    and l.host_user_id = (select auth.uid())))
with check (exists (select 1 from public.marketplace_listings l
  where l.source_property_id = property_utilities.property_id
    and l.host_user_id = (select auth.uid())));

create policy property_utilities_host_delete on public.property_utilities
for delete to authenticated
using (exists (select 1 from public.marketplace_listings l
  where l.source_property_id = property_utilities.property_id
    and l.host_user_id = (select auth.uid())));

create policy property_inventory_company_all on public.property_inventory
for all to authenticated
using (company_id = (select public.current_user_company_id()))
with check (company_id = (select public.current_user_company_id()));

create policy property_inventory_host_read on public.property_inventory
for select to authenticated
using (
  exists (select 1 from public.marketplace_listings l
    where l.source_property_id = property_inventory.property_id
      and l.host_user_id = (select auth.uid()))
  or exists (select 1 from public.marketplace_listings l
    where l.source_property_id = property_inventory.property_id
      and public.hv_is_listing_cohost(l.id))
);

create policy property_inventory_host_insert on public.property_inventory
for insert to authenticated
with check (exists (select 1 from public.marketplace_listings l
  where l.source_property_id = property_inventory.property_id
    and l.host_user_id = (select auth.uid())));

create policy property_inventory_host_update on public.property_inventory
for update to authenticated
using (exists (select 1 from public.marketplace_listings l
  where l.source_property_id = property_inventory.property_id
    and l.host_user_id = (select auth.uid())))
with check (exists (select 1 from public.marketplace_listings l
  where l.source_property_id = property_inventory.property_id
    and l.host_user_id = (select auth.uid())));

create policy property_inventory_host_delete on public.property_inventory
for delete to authenticated
using (exists (select 1 from public.marketplace_listings l
  where l.source_property_id = property_inventory.property_id
    and l.host_user_id = (select auth.uid())));

create or replace function public.hv_get_guest_property_utilities(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_property_id uuid;
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Booking not found or not confirmed';
  end if;

  select coalesce(b.source_property_id, l.source_property_id)
    into v_property_id
  from public.booking_core b
  left join public.marketplace_listings l on l.id = b.listing_id
  where b.id = p_booking_id
    and b.guest_user_id = auth.uid()
    and b.booking_status in ('confirmed','checked_in','completed');

  if v_property_id is null then
    raise exception 'Booking not found or not confirmed';
  end if;

  select jsonb_build_object(
    'utilities',
    coalesce((
      select to_jsonb(u) - 'id' - 'property_id' - 'company_id' - 'created_at' - 'updated_at'
      from public.property_utilities u
      where u.property_id = v_property_id
      limit 1
    ), '{}'::jsonb),
    'inventory',
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'item_name', i.item_name,
        'category', i.category,
        'quantity', i.quantity,
        'condition', i.item_condition
      ) order by i.category, i.item_name)
      from public.property_inventory i
      where i.property_id = v_property_id and i.guest_visible = true
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$function$;

revoke all on function public.hv_get_guest_property_utilities(uuid) from public, anon;
grant execute on function public.hv_get_guest_property_utilities(uuid) to authenticated;

create or replace function public.hv_property_utilities_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

drop trigger if exists property_utilities_touch_updated_at on public.property_utilities;
create trigger property_utilities_touch_updated_at
before update on public.property_utilities
for each row execute function public.hv_property_utilities_touch_updated_at();

drop trigger if exists property_inventory_touch_updated_at on public.property_inventory;
create trigger property_inventory_touch_updated_at
before update on public.property_inventory
for each row execute function public.hv_property_utilities_touch_updated_at();

revoke all on function public.hv_property_utilities_touch_updated_at() from public, anon, authenticated;
