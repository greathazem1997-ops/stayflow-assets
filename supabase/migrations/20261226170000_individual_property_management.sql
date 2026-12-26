-- Individual SaaS Property Management foundation.
-- This migration is branch-only until separately reviewed and approved for Production.

-- Personal property access is granted only while the owner's subscription is active
-- or inside the agreed 7-day grace window.
create or replace function private.sf_pm_personal_account_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $function$
  select a.id
  from public.billing_accounts a
  join public.marketplace_host_accounts h
    on h.user_id = a.owner_user_id and h.status = 'active'
  join public.profiles p
    on p.id = a.owner_user_id and p.is_active = true
  join lateral (
    select s.id, s.status, s.current_period_end
    from public.subscriptions s
    where s.billing_account_id = a.id
      and s.status in ('active','grace_period')
      and s.unit_count between 1 and 20
      and s.current_period_end is not null
      and s.current_period_end + interval '7 days' > now()
    order by s.current_period_end desc
    limit 1
  ) sub on true
  where a.owner_user_id = auth.uid()
    and a.account_type = 'personal'
    and a.status = 'active'
  limit 1
$function$;

revoke all on function private.sf_pm_personal_account_id() from public, anon;
grant execute on function private.sf_pm_personal_account_id() to authenticated;

create or replace function public.sf_pm_get_personal_property_context()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_account_id uuid;
  v_subscription_id uuid;
  v_unit_count integer;
  v_status text;
  v_period_end timestamptz;
  v_property_count integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select a.id into v_account_id
  from public.billing_accounts a
  join public.marketplace_host_accounts h
    on h.user_id = a.owner_user_id and h.status = 'active'
  join public.profiles p
    on p.id = a.owner_user_id and p.is_active = true
  where a.owner_user_id = auth.uid()
    and a.account_type = 'personal'
    and a.status = 'active';

  if v_account_id is null then
    raise exception 'An active Individual SaaS billing account is required' using errcode = '42501';
  end if;

  select s.id, s.unit_count, s.status, s.current_period_end
    into v_subscription_id, v_unit_count, v_status, v_period_end
  from public.subscriptions s
  where s.billing_account_id = v_account_id
    and s.status in ('active','grace_period')
    and s.unit_count between 1 and 20
    and s.current_period_end is not null
    and s.current_period_end + interval '7 days' > now()
  order by s.current_period_end desc
  limit 1;

  if v_subscription_id is null or v_unit_count is null or v_unit_count < 1 then
    raise exception 'An active Individual SaaS subscription is required before managing properties' using errcode = '42501';
  end if;

  select count(*)::integer into v_property_count
  from public.properties p
  where p.billing_account_id = v_account_id
    and lower(pg_catalog.btrim(p.status)) = 'active';

  return jsonb_build_object(
    'billing_account_id', v_account_id,
    'subscription_id', v_subscription_id,
    'subscription_status', v_status,
    'current_period_end', v_period_end,
    'unit_count', v_unit_count,
    'property_count', v_property_count,
    'remaining_capacity', greatest(0, v_unit_count - v_property_count)
  );
end;
$function$;

revoke all on function public.sf_pm_get_personal_property_context() from public, anon;
grant execute on function public.sf_pm_get_personal_property_context() to authenticated;

-- Existing company properties keep company_id. Personal properties use billing_account_id.
alter table public.property_details alter column company_id drop not null;
alter table public.property_locations alter column company_id drop not null;
alter table public.property_beds alter column company_id drop not null;
alter table public.property_amenities alter column company_id drop not null;
alter table public.property_media alter column company_id drop not null;
alter table public.property_utilities alter column company_id drop not null;
alter table public.property_inventory alter column company_id drop not null;

alter table public.property_details add column if not exists billing_account_id uuid references public.billing_accounts(id);
alter table public.property_locations add column if not exists billing_account_id uuid references public.billing_accounts(id);
alter table public.property_beds add column if not exists billing_account_id uuid references public.billing_accounts(id);
alter table public.property_amenities add column if not exists billing_account_id uuid references public.billing_accounts(id);
alter table public.property_media add column if not exists billing_account_id uuid references public.billing_accounts(id);
alter table public.property_utilities add column if not exists billing_account_id uuid references public.billing_accounts(id);
alter table public.property_inventory add column if not exists billing_account_id uuid references public.billing_accounts(id);

-- The parent property id is globally unique. These indexes support personal upserts
-- without changing the existing company-scoped unique constraints.
create unique index if not exists property_details_property_billing_unique
  on public.property_details(property_id, billing_account_id);
create unique index if not exists property_locations_property_billing_unique
  on public.property_locations(property_id, billing_account_id);
create unique index if not exists property_utilities_property_billing_unique
  on public.property_utilities(property_id, billing_account_id);
create unique index if not exists property_beds_property_billing_type_unique
  on public.property_beds(property_id, billing_account_id, bed_type);

-- Verify each child row is attached to the same tenant as its parent property.
create or replace function private.sf_pm_validate_property_child_tenant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_company_id uuid;
  v_billing_account_id uuid;
begin
  select p.company_id, p.billing_account_id
    into v_company_id, v_billing_account_id
  from public.properties p
  where p.id = new.property_id;

  if not found then
    raise exception 'Property not found' using errcode = '23503';
  end if;

  if v_company_id is null and v_billing_account_id is not null then
    if new.company_id is not null
       or new.billing_account_id is distinct from v_billing_account_id
       or private.sf_pm_personal_account_id() is distinct from v_billing_account_id then
      raise exception 'Personal property access denied' using errcode = '42501';
    end if;
  elsif v_company_id is not null then
    if new.company_id is distinct from v_company_id
       or new.billing_account_id is not null then
      raise exception 'Property tenant mismatch' using errcode = '42501';
    end if;
  else
    raise exception 'Property tenant is not configured' using errcode = '23514';
  end if;

  return new;
end;
$function$;

revoke all on function private.sf_pm_validate_property_child_tenant() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'property_details','property_locations','property_beds','property_amenities',
    'property_media','property_utilities','property_inventory'
  ] loop
    execute format('drop trigger if exists sf_pm_validate_tenant on public.%I', t);
    execute format(
      'create trigger sf_pm_validate_tenant before insert or update of property_id, company_id, billing_account_id on public.%I for each row execute function private.sf_pm_validate_property_child_tenant()',
      t
    );
  end loop;
end $$;

-- Lock the subscription row while checking capacity to prevent concurrent over-allocation.
create or replace function private.sf_pm_enforce_property_capacity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_subscription_id uuid;
  v_unit_count integer;
  v_period_end timestamptz;
  v_count integer;
begin
  if tg_op = 'UPDATE' then
    if (old.company_id is null and
        (new.company_id is not null or old.billing_account_id is distinct from new.billing_account_id))
       or (old.company_id is not null and new.company_id is distinct from old.company_id) then
      raise exception 'Property ownership cannot be reassigned between tenants' using errcode = '42501';
    end if;
  end if;

  -- Company properties may also carry their company's billing_account_id.
  -- Only rows with company_id IS NULL are treated as personal SaaS properties.
  if new.company_id is not null then
    if new.billing_account_id is not null and not exists (
      select 1 from public.billing_accounts a
      where a.id = new.billing_account_id
        and a.company_id = new.company_id
        and a.account_type = 'company'
    ) then
      raise exception 'Company billing account does not match property company' using errcode = '23514';
    end if;
    return new;
  end if;

  if new.billing_account_id is null then
    raise exception 'A property must belong to a company or a personal billing account' using errcode = '23514';
  end if;

  if private.sf_pm_personal_account_id() is distinct from new.billing_account_id then
    raise exception 'Active Individual SaaS subscription required' using errcode = '42501';
  end if;

  select s.id, s.unit_count, s.current_period_end
    into v_subscription_id, v_unit_count, v_period_end
  from public.subscriptions s
  join public.billing_accounts a on a.id = s.billing_account_id
  where s.billing_account_id = new.billing_account_id
    and a.owner_user_id = auth.uid()
    and a.account_type = 'personal'
    and a.status = 'active'
    and s.status in ('active','grace_period')
    and s.current_period_end + interval '7 days' > now()
  order by s.current_period_end desc
  limit 1
  for update of s;

  if v_subscription_id is null or v_unit_count is null or v_unit_count < 1 then
    raise exception 'An active Individual SaaS subscription with property capacity is required' using errcode = '42501';
  end if;

  if lower(pg_catalog.btrim(new.status)) <> 'active' then
    return new;
  end if;

  select count(*)::integer into v_count
  from public.properties p
  where p.billing_account_id = new.billing_account_id
    and lower(pg_catalog.btrim(p.status)) = 'active'
    and (tg_op = 'INSERT' or p.id <> new.id);

  if v_count >= v_unit_count then
    raise exception 'Property capacity reached. Upgrade your subscription to add another property.' using errcode = '23514';
  end if;

  return new;
end;
$function$;

revoke all on function private.sf_pm_enforce_property_capacity() from public, anon, authenticated;
drop trigger if exists sf_pm_enforce_property_capacity on public.properties;
create trigger sf_pm_enforce_property_capacity
before insert or update of billing_account_id, company_id, status
on public.properties
for each row execute function private.sf_pm_enforce_property_capacity();

-- Preserve the restrictive company permission layer. Personal rows pass this layer
-- only when their billing account is the authenticated owner's active account;
-- the permissive tenant policies above still enforce the same account scope.
drop policy if exists sf_perm_select on public.properties;
create policy sf_perm_select on public.properties as restrictive
for select to authenticated
using (
  company_id is null
  or sf_has_company_permission(company_id, (select auth.uid()), 'properties', 'view')
);

drop policy if exists sf_perm_insert on public.properties;
create policy sf_perm_insert on public.properties as restrictive
for insert to authenticated
with check (
  company_id is null
  or sf_has_company_permission(company_id, (select auth.uid()), 'properties', 'create')
);

drop policy if exists sf_perm_update on public.properties;
create policy sf_perm_update on public.properties as restrictive
for update to authenticated
using (
  company_id is null
  or sf_has_company_permission(company_id, (select auth.uid()), 'properties', 'edit')
)
with check (
  company_id is null
  or sf_has_company_permission(company_id, (select auth.uid()), 'properties', 'edit')
);

drop policy if exists sf_perm_delete on public.properties;
create policy sf_perm_delete on public.properties as restrictive
for delete to authenticated
using (
  company_id is null
  or sf_has_company_permission(company_id, (select auth.uid()), 'properties', 'delete')
);

-- Personal property rows also need permissive policies on the parent table.
-- The restrictive sf_perm_* policies above preserve employee permission checks for
-- company rows; these policies grant only the current owner's personal account.
drop policy if exists sf_pm_personal_properties_select on public.properties;
create policy sf_pm_personal_properties_select on public.properties
for select to authenticated
using (
  company_id is null
  and billing_account_id = (select private.sf_pm_personal_account_id())
);

drop policy if exists sf_pm_personal_properties_insert on public.properties;
create policy sf_pm_personal_properties_insert on public.properties
for insert to authenticated
with check (
  company_id is null
  and billing_account_id = (select private.sf_pm_personal_account_id())
);

drop policy if exists sf_pm_personal_properties_update on public.properties;
create policy sf_pm_personal_properties_update on public.properties
for update to authenticated
using (
  company_id is null
  and billing_account_id = (select private.sf_pm_personal_account_id())
)
with check (
  company_id is null
  and billing_account_id = (select private.sf_pm_personal_account_id())
);

drop policy if exists sf_pm_personal_properties_delete on public.properties;
create policy sf_pm_personal_properties_delete on public.properties
for delete to authenticated
using (
  company_id is null
  and billing_account_id = (select private.sf_pm_personal_account_id())
);

-- Preserve employee-level company permissions while allowing only the personal
-- account owner through the restrictive layer for personal property child rows.
do $$
declare
  t text;
begin
  foreach t in array array[
    'property_details','property_locations','property_beds','property_amenities',
    'property_media','property_utilities','property_inventory'
  ] loop
    execute format('drop policy if exists sf_perm_select on public.%I', t);
    execute format(
      'create policy sf_perm_select on public.%I as restrictive for select to authenticated using ((company_id is null and billing_account_id = (select private.sf_pm_personal_account_id())) or sf_has_company_permission(company_id, (select auth.uid()), ''properties'', ''view''))',
      t
    );
    execute format('drop policy if exists sf_perm_insert on public.%I', t);
    execute format(
      'create policy sf_perm_insert on public.%I as restrictive for insert to authenticated with check ((company_id is null and billing_account_id = (select private.sf_pm_personal_account_id())) or sf_has_company_permission(company_id, (select auth.uid()), ''properties'', ''edit''))',
      t
    );
    execute format('drop policy if exists sf_perm_update on public.%I', t);
    execute format(
      'create policy sf_perm_update on public.%I as restrictive for update to authenticated using ((company_id is null and billing_account_id = (select private.sf_pm_personal_account_id())) or sf_has_company_permission(company_id, (select auth.uid()), ''properties'', ''edit'')) with check ((company_id is null and billing_account_id = (select private.sf_pm_personal_account_id())) or sf_has_company_permission(company_id, (select auth.uid()), ''properties'', ''edit''))',
      t
    );
    execute format('drop policy if exists sf_perm_delete on public.%I', t);
    execute format(
      'create policy sf_perm_delete on public.%I as restrictive for delete to authenticated using ((company_id is null and billing_account_id = (select private.sf_pm_personal_account_id())) or sf_has_company_permission(company_id, (select auth.uid()), ''properties'', ''delete''))',
      t
    );
  end loop;
end $$;

-- Company policies remain in place. Personal policies are strictly owner/account scoped.
do $$
declare
  t text;
begin
  foreach t in array array[
    'property_details','property_locations','property_beds','property_amenities',
    'property_media','property_utilities','property_inventory'
  ] loop
    execute format(
      'create policy sf_pm_personal_select on public.%I for select to authenticated using (billing_account_id = (select private.sf_pm_personal_account_id()) and exists (select 1 from public.properties p where p.id = property_id and p.billing_account_id = (select private.sf_pm_personal_account_id()) and p.company_id is null))',
      t
    );
    execute format(
      'create policy sf_pm_personal_insert on public.%I for insert to authenticated with check (billing_account_id = (select private.sf_pm_personal_account_id()) and company_id is null and exists (select 1 from public.properties p where p.id = property_id and p.billing_account_id = (select private.sf_pm_personal_account_id()) and p.company_id is null))',
      t
    );
    execute format(
      'create policy sf_pm_personal_update on public.%I for update to authenticated using (billing_account_id = (select private.sf_pm_personal_account_id()) and exists (select 1 from public.properties p where p.id = property_id and p.billing_account_id = (select private.sf_pm_personal_account_id()) and p.company_id is null)) with check (billing_account_id = (select private.sf_pm_personal_account_id()) and company_id is null and exists (select 1 from public.properties p where p.id = property_id and p.billing_account_id = (select private.sf_pm_personal_account_id()) and p.company_id is null))',
      t
    );
    execute format(
      'create policy sf_pm_personal_delete on public.%I for delete to authenticated using (billing_account_id = (select private.sf_pm_personal_account_id()) and exists (select 1 from public.properties p where p.id = property_id and p.billing_account_id = (select private.sf_pm_personal_account_id()) and p.company_id is null))',
      t
    );
  end loop;
end $$;

-- Extend the existing media validator to recognize personal-property tenancy.
-- Keep the existing 5 MB, MIME type, immutability and 30-image safeguards.
create or replace function public.sf_validate_property_media()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_property_id uuid;
  v_company_id uuid;
  v_billing_account_id uuid;
  v_media_count integer;
begin
  if tg_op = 'UPDATE' then
    if new.property_id is distinct from old.property_id
       or new.company_id is distinct from old.company_id
       or new.billing_account_id is distinct from old.billing_account_id
       or new.storage_path is distinct from old.storage_path then
      raise exception 'Property media ownership and storage path are immutable';
    end if;
  end if;

  if new.file_size > 5242880 or new.file_size <= 0 then
    raise exception 'Each property image must be between 1 byte and 5 MB';
  end if;

  if new.mime_type not in ('image/jpeg','image/png','image/webp') then
    raise exception 'Unsupported property image format';
  end if;

  select p.id, p.company_id, p.billing_account_id
    into v_property_id, v_company_id, v_billing_account_id
  from public.properties p
  where p.id = new.property_id
    and (
      (p.company_id is not null
        and p.company_id = new.company_id
        and new.billing_account_id is null)
      or
      (p.company_id is null
        and new.company_id is null
        and p.billing_account_id = new.billing_account_id
        and new.billing_account_id = private.sf_pm_personal_account_id())
    )
  for update;

  if v_property_id is null then
    raise exception 'Property does not exist in the specified tenant';
  end if;

  select count(*)::integer
    into v_media_count
  from public.property_media m
  where m.property_id = new.property_id
    and m.company_id is not distinct from new.company_id
    and m.billing_account_id is not distinct from new.billing_account_id
    and m.id is distinct from new.id;

  if v_media_count >= 30 then
    raise exception 'A property cannot have more than 30 images';
  end if;

  return new;
end;
$function$;

-- Personal media uses billing_account_id/property_id as its two-segment storage path.
drop policy if exists sf_pm_personal_property_media_select on storage.objects;
drop policy if exists sf_pm_personal_property_media_insert on storage.objects;
drop policy if exists sf_pm_personal_property_media_update on storage.objects;
drop policy if exists sf_pm_personal_property_media_delete on storage.objects;

create policy sf_pm_personal_property_media_select on storage.objects
for select to authenticated
using (
  bucket_id = 'property-media'
  and array_length(storage.foldername(name), 1) = 2
  and exists (
    select 1 from public.properties p
    where p.id::text = (storage.foldername(name))[2]
      and p.billing_account_id::text = (storage.foldername(name))[1]
      and p.billing_account_id = (select private.sf_pm_personal_account_id())
      and p.company_id is null
  )
);

create policy sf_pm_personal_property_media_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'property-media'
  and array_length(storage.foldername(name), 1) = 2
  and exists (
    select 1 from public.properties p
    where p.id::text = (storage.foldername(name))[2]
      and p.billing_account_id::text = (storage.foldername(name))[1]
      and p.billing_account_id = (select private.sf_pm_personal_account_id())
      and p.company_id is null
  )
);

create policy sf_pm_personal_property_media_update on storage.objects
for update to authenticated
using (
  bucket_id = 'property-media'
  and array_length(storage.foldername(name), 1) = 2
  and exists (
    select 1 from public.properties p
    where p.id::text = (storage.foldername(name))[2]
      and p.billing_account_id::text = (storage.foldername(name))[1]
      and p.billing_account_id = (select private.sf_pm_personal_account_id())
      and p.company_id is null
  )
)
with check (
  bucket_id = 'property-media'
  and array_length(storage.foldername(name), 1) = 2
  and exists (
    select 1 from public.properties p
    where p.id::text = (storage.foldername(name))[2]
      and p.billing_account_id::text = (storage.foldername(name))[1]
      and p.billing_account_id = (select private.sf_pm_personal_account_id())
      and p.company_id is null
  )
);

create policy sf_pm_personal_property_media_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'property-media'
  and array_length(storage.foldername(name), 1) = 2
  and exists (
    select 1 from public.properties p
    where p.id::text = (storage.foldername(name))[2]
      and p.billing_account_id::text = (storage.foldername(name))[1]
      and p.billing_account_id = (select private.sf_pm_personal_account_id())
      and p.company_id is null
  )
);
