-- Platform-only Marketplace Hosts management.
create table if not exists public.marketplace_host_admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  host_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null,
  reason text,
  old_values jsonb not null default '{}'::jsonb,
  new_values jsonb not null default '{}'::jsonb,
  performed_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists marketplace_host_admin_audit_logs_host_created_idx
  on public.marketplace_host_admin_audit_logs(host_user_id,created_at desc);
alter table public.marketplace_host_admin_audit_logs enable row level security;
revoke all on public.marketplace_host_admin_audit_logs from anon,authenticated;
grant select on public.marketplace_host_admin_audit_logs to authenticated;
drop policy if exists marketplace_host_admin_audit_read on public.marketplace_host_admin_audit_logs;
create policy marketplace_host_admin_audit_read on public.marketplace_host_admin_audit_logs
for select to authenticated
using (
  exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active=true and p.is_platform_admin=true)
  and public.hv_has_admin_permission('manage_listings_review')
);

create or replace function public.platform_admin_list_marketplace_hosts()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_actor uuid := auth.uid(); v_hosts jsonb;
begin
  if v_actor is null or not exists(
    select 1 from public.profiles p
    where p.id=v_actor and p.is_active=true and p.is_platform_admin=true
  ) or not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to manage Marketplace Hosts.' using errcode='42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb)
  into v_hosts
  from (
    select h.user_id as id,'individual'::text as host_kind,h.host_type,h.status,
      coalesce(nullif(pr.full_name,''),u.email,'Individual Host') as display_name,
      u.email,pr.phone,h.created_at,null::uuid as company_id,
      (select count(*) from public.marketplace_listings l where l.host_user_id=h.user_id) as listing_count
    from public.marketplace_host_accounts h
    left join public.profiles pr on pr.id=h.user_id
    left join auth.users u on u.id=h.user_id
    union all
    select h.company_id as id,'company'::text as host_kind,'company'::text as host_type,h.status,
      c.name as display_name,c.email,c.phone,h.created_at,h.company_id,
      (select count(*) from public.marketplace_listings l where l.company_id=h.company_id) as listing_count
    from public.marketplace_company_host_accounts h
    join public.companies c on c.id=h.company_id
  ) x;

  return v_hosts;
end;
$function$;

create or replace function public.platform_admin_set_individual_host_status(
  p_user_id uuid,
  p_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_old public.marketplace_host_accounts%rowtype;
  v_new public.marketplace_host_accounts%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason,'')),'');
begin
  if v_actor is null or not exists(
    select 1 from public.profiles p
    where p.id=v_actor and p.is_active=true and p.is_platform_admin=true
  ) or not public.hv_has_admin_permission('manage_listings_review') then
    raise exception 'Not authorized to manage Marketplace Hosts.' using errcode='42501';
  end if;
  if p_user_id is null or p_status not in ('active','suspended') then
    raise exception 'Invalid Host or status.' using errcode='22023';
  end if;
  if p_status='suspended' and length(coalesce(v_reason,''))<3 then
    raise exception 'A suspension reason of at least 3 characters is required.' using errcode='22023';
  end if;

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
$function$;

revoke all on function public.platform_admin_list_marketplace_hosts() from public,anon;
grant execute on function public.platform_admin_list_marketplace_hosts() to authenticated;
revoke all on function public.platform_admin_set_individual_host_status(uuid,text,text) from public,anon;
grant execute on function public.platform_admin_set_individual_host_status(uuid,text,text) to authenticated;
