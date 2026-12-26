-- Platform Management: audited company profile and account status updates.
create table if not exists public.platform_company_audit_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  action text not null,
  old_values jsonb not null default '{}'::jsonb,
  new_values jsonb not null default '{}'::jsonb,
  performed_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists platform_company_audit_logs_company_created_idx
  on public.platform_company_audit_logs(company_id, created_at desc);

alter table public.platform_company_audit_logs enable row level security;
revoke all on public.platform_company_audit_logs from anon, authenticated;
grant select on public.platform_company_audit_logs to authenticated;

drop policy if exists platform_company_audit_logs_admin_read on public.platform_company_audit_logs;
create policy platform_company_audit_logs_admin_read
  on public.platform_company_audit_logs
  for select to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.is_active = true
        and p.is_platform_admin = true
    )
  );

create or replace function public.platform_admin_update_company(
  p_company_id uuid,
  p_name text,
  p_email text,
  p_phone text,
  p_address text,
  p_is_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_old public.companies%rowtype;
  v_new public.companies%rowtype;
  v_action text;
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_actor
      and p.is_active = true
      and p.is_platform_admin = true
  ) then
    raise exception 'Platform Management access is restricted to active platform administrators.'
      using errcode = '42501';
  end if;

  if p_company_id is null then
    raise exception 'Company ID is required.' using errcode = '22023';
  end if;
  if nullif(btrim(p_name), '') is null then
    raise exception 'Company name is required.' using errcode = '22023';
  end if;
  if length(btrim(p_name)) > 160 or length(coalesce(p_email,'')) > 254
     or length(coalesce(p_phone,'')) > 40 or length(coalesce(p_address,'')) > 500 then
    raise exception 'One or more company fields exceed the allowed length.' using errcode = '22023';
  end if;
  if p_email is not null and btrim(p_email) <> ''
     and p_email !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'A valid company email address is required.' using errcode = '22023';
  end if;

  select * into v_old
  from public.companies
  where id = p_company_id
  for update;

  if not found then
    raise exception 'Company not found.' using errcode = 'P0002';
  end if;

  update public.companies
  set name = btrim(p_name),
      email = nullif(btrim(coalesce(p_email,'')), ''),
      phone = nullif(btrim(coalesce(p_phone,'')), ''),
      address = nullif(btrim(coalesce(p_address,'')), ''),
      is_active = coalesce(p_is_active, v_old.is_active),
      updated_at = now()
  where id = p_company_id
  returning * into v_new;

  v_action := case
    when v_old.is_active is distinct from v_new.is_active then
      case when v_new.is_active then 'company_reactivated' else 'company_deactivated' end
    else 'company_profile_updated'
  end;

  insert into public.platform_company_audit_logs
    (company_id, action, old_values, new_values, performed_by)
  values (
    p_company_id,
    v_action,
    jsonb_build_object('name',v_old.name,'email',v_old.email,'phone',v_old.phone,'address',v_old.address,'is_active',v_old.is_active),
    jsonb_build_object('name',v_new.name,'email',v_new.email,'phone',v_new.phone,'address',v_new.address,'is_active',v_new.is_active),
    v_actor
  );

  return jsonb_build_object(
    'company_id', v_new.id,
    'name', v_new.name,
    'email', v_new.email,
    'phone', v_new.phone,
    'address', v_new.address,
    'is_active', v_new.is_active,
    'updated_at', v_new.updated_at
  );
end;
$function$;

revoke all on function public.platform_admin_update_company(uuid,text,text,text,text,boolean) from public, anon;
grant execute on function public.platform_admin_update_company(uuid,text,text,text,text,boolean) to authenticated;
