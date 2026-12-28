create table if not exists public.platform_marketplace_admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('guest','individual_host','company_host')),
  entity_id uuid not null,
  action text not null,
  reason text,
  old_values jsonb not null default '{}'::jsonb,
  new_values jsonb not null default '{}'::jsonb,
  performed_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists platform_marketplace_admin_audit_entity_idx on public.platform_marketplace_admin_audit_logs(entity_type,entity_id,created_at desc);
alter table public.platform_marketplace_admin_audit_logs enable row level security;
revoke all on public.platform_marketplace_admin_audit_logs from public,anon,authenticated;

create or replace function public.sfpm_admin_update_guest(p_user_id uuid,p_full_name text,p_phone text,p_is_active boolean,p_registration_status text,p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor uuid:=auth.uid(); v_old jsonb; v_new jsonb; v_request_id uuid; v_status text;
begin
 if v_actor is null or not exists(select 1 from public.profiles p where p.id=v_actor and p.is_active and p.is_platform_admin) or not public.hv_has_admin_permission('manage_listings_review') then raise exception 'Not authorized to manage Marketplace Guests.' using errcode='42501'; end if;
 if p_user_id is null or p_is_active is null or p_registration_status not in ('registered','pending','pending_review','rejected') or length(btrim(coalesce(p_full_name,'')))<2 then raise exception 'Invalid guest details or registration status.' using errcode='22023'; end if;
 v_status:=case when p_registration_status='pending' then 'pending_review' else p_registration_status end;
 select jsonb_build_object('full_name',full_name,'phone',phone,'is_active',is_active) into v_old from public.profiles where id=p_user_id for update;
 if not found then raise exception 'Guest profile not found.' using errcode='P0002'; end if;
 update public.profiles set full_name=btrim(p_full_name),phone=nullif(btrim(coalesce(p_phone,'')),''),is_active=p_is_active where id=p_user_id;
 select id into v_request_id from public.account_signup_requests where user_id=p_user_id and account_type='guest' order by requested_at desc,id desc limit 1 for update;
 if v_request_id is null then raise exception 'Guest registration record not found.' using errcode='P0002'; end if;
 update public.account_signup_requests set status=v_status,reviewed_at=now(),reviewed_by=v_actor,admin_notes=case when nullif(btrim(coalesce(p_reason,'')),'') is not null then btrim(p_reason) else admin_notes end where id=v_request_id;
 select jsonb_build_object('full_name',full_name,'phone',phone,'is_active',is_active) into v_new from public.profiles where id=p_user_id;
 insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by) values('guest',p_user_id,'guest_updated',nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new||jsonb_build_object('registration_status',v_status),v_actor);
 return jsonb_build_object('success',true,'user_id',p_user_id,'is_active',p_is_active,'registration_status',v_status);
end; $$;

create or replace function public.sfpm_admin_update_host(p_host_kind text,p_entity_id uuid,p_display_name text,p_email text,p_phone text,p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor uuid:=auth.uid(); v_old jsonb; v_new jsonb;
begin
 if v_actor is null or not exists(select 1 from public.profiles p where p.id=v_actor and p.is_active and p.is_platform_admin) or not public.hv_has_admin_permission('manage_listings_review') then raise exception 'Not authorized to manage Marketplace Hosts.' using errcode='42501'; end if;
 if p_entity_id is null or p_host_kind not in ('individual','company') or length(btrim(coalesce(p_display_name,'')))<2 then raise exception 'Invalid Host details.' using errcode='22023'; end if;
 if p_host_kind='individual' then
  if not exists(select 1 from public.marketplace_host_accounts h where h.user_id=p_entity_id) then raise exception 'Individual Host account not found.' using errcode='P0002'; end if;
  select jsonb_build_object('full_name',full_name,'phone',phone) into v_old from public.profiles where id=p_entity_id for update;
  update public.profiles set full_name=btrim(p_display_name),phone=nullif(btrim(coalesce(p_phone,'')),'') where id=p_entity_id;
  select jsonb_build_object('full_name',full_name,'phone',phone) into v_new from public.profiles where id=p_entity_id;
  insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by) values('individual_host',p_entity_id,'host_profile_updated',nullif(btrim(coalesce(p_reason,'')),''),coalesce(v_old,'{}'::jsonb),coalesce(v_new,'{}'::jsonb),v_actor);
 else
  if not exists(select 1 from public.marketplace_company_host_accounts h where h.company_id=p_entity_id) then raise exception 'Company Host account not found.' using errcode='P0002'; end if;
  select jsonb_build_object('name',name,'email',email,'phone',phone) into v_old from public.companies where id=p_entity_id for update;
  update public.companies set name=btrim(p_display_name),email=nullif(btrim(coalesce(p_email,'')),''),phone=nullif(btrim(coalesce(p_phone,'')),''),updated_at=now() where id=p_entity_id;
  select jsonb_build_object('name',name,'email',email,'phone',phone) into v_new from public.companies where id=p_entity_id;
  insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by) values('company_host',p_entity_id,'company_host_profile_updated',nullif(btrim(coalesce(p_reason,'')),''),coalesce(v_old,'{}'::jsonb),coalesce(v_new,'{}'::jsonb),v_actor);
 end if;
 return jsonb_build_object('success',true,'host_kind',p_host_kind,'id',p_entity_id);
end; $$;

create or replace function public.sfpm_admin_set_host_status(p_host_kind text,p_entity_id uuid,p_status text,p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor uuid:=auth.uid(); v_old jsonb; v_new jsonb;
begin
 if v_actor is null or not exists(select 1 from public.profiles p where p.id=v_actor and p.is_active and p.is_platform_admin) or not public.hv_has_admin_permission('manage_listings_review') then raise exception 'Not authorized to manage Marketplace Hosts.' using errcode='42501'; end if;
 if p_entity_id is null or p_host_kind not in ('individual','company') or p_status not in ('active','suspended') then raise exception 'Invalid Host or status.' using errcode='22023'; end if;
 if p_status='suspended' and length(btrim(coalesce(p_reason,'')))<3 then raise exception 'A suspension reason of at least 3 characters is required.' using errcode='22023'; end if;
 if p_host_kind='individual' then
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_old from public.marketplace_host_accounts where user_id=p_entity_id for update;
  if not found then raise exception 'Individual Host account not found.' using errcode='P0002'; end if;
  update public.marketplace_host_accounts set status=p_status,approved_at=case when p_status='active' then coalesce(approved_at,now()) else approved_at end,approved_by=case when p_status='active' then v_actor else approved_by end,suspended_at=case when p_status='suspended' then now() else null end,suspension_reason=case when p_status='suspended' then btrim(p_reason) else null end,updated_at=now() where user_id=p_entity_id;
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_new from public.marketplace_host_accounts where user_id=p_entity_id;
  insert into public.marketplace_host_admin_audit_logs(host_user_id,action,reason,old_values,new_values,performed_by) values(p_entity_id,case when p_status='suspended' then 'host_suspended' else 'host_activated' end,nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new,v_actor);
  insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by) values('individual_host',p_entity_id,'host_status_changed',nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new,v_actor);
 else
  if p_status='active' and exists(select 1 from public.company_account_conversions c where c.company_id=p_entity_id and c.status='completed') then
    raise exception 'Company Host access cannot be reactivated after a company conversion.' using errcode='42501';
  end if;
  if p_status='active' and not exists(select 1 from public.companies c where c.id=p_entity_id and c.is_active=true) then
    raise exception 'Active company not found.' using errcode='P0002';
  end if;
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_old from public.marketplace_company_host_accounts where company_id=p_entity_id for update;
  if not found then raise exception 'Company Host account not found.' using errcode='P0002'; end if;
  update public.marketplace_company_host_accounts set status=p_status,approved_at=case when p_status='active' then coalesce(approved_at,now()) else approved_at end,approved_by=case when p_status='active' then v_actor else approved_by end,suspended_at=case when p_status='suspended' then now() else null end,suspension_reason=case when p_status='suspended' then btrim(p_reason) else null end,updated_at=now() where company_id=p_entity_id;
  select jsonb_build_object('status',status,'suspended_at',suspended_at,'suspension_reason',suspension_reason) into v_new from public.marketplace_company_host_accounts where company_id=p_entity_id;
  insert into public.platform_marketplace_admin_audit_logs(entity_type,entity_id,action,reason,old_values,new_values,performed_by) values('company_host',p_entity_id,'host_status_changed',nullif(btrim(coalesce(p_reason,'')),''),v_old,v_new,v_actor);
 end if;
 return jsonb_build_object('success',true,'host_kind',p_host_kind,'id',p_entity_id,'status',p_status);
end; $$;


create or replace function public.sfpm_admin_list_marketplace_audit(p_entity_type text,p_entity_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor uuid:=auth.uid(); v_rows jsonb;
begin
 if v_actor is null or not exists(select 1 from public.profiles p where p.id=v_actor and p.is_active and p.is_platform_admin) or not public.hv_has_admin_permission('manage_listings_review') then raise exception 'Not authorized to view Marketplace audit history.' using errcode='42501'; end if;
 if p_entity_type not in ('guest','individual_host','company_host') or p_entity_id is null then raise exception 'Invalid audit target.' using errcode='22023'; end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into v_rows from (
  select a.id,a.action,a.reason,a.old_values,a.new_values,a.created_at,coalesce(nullif(p.full_name,''),u.email,'Platform Admin') as performed_by_name
  from public.platform_marketplace_admin_audit_logs a left join public.profiles p on p.id=a.performed_by left join auth.users u on u.id=a.performed_by
  where a.entity_type=p_entity_type and a.entity_id=p_entity_id order by a.created_at desc limit 100
 ) x;
 return v_rows;
end; $$;

revoke all on function public.sfpm_admin_update_guest(uuid,text,text,boolean,text,text) from public,anon;
revoke all on function public.sfpm_admin_update_host(text,uuid,text,text,text,text) from public,anon;
revoke all on function public.sfpm_admin_set_host_status(text,uuid,text,text) from public,anon;
revoke all on function public.sfpm_admin_list_marketplace_audit(text,uuid) from public,anon;
grant execute on function public.sfpm_admin_update_guest(uuid,text,text,boolean,text,text) to authenticated;
grant execute on function public.sfpm_admin_update_host(text,uuid,text,text,text,text) to authenticated;
grant execute on function public.sfpm_admin_set_host_status(text,uuid,text,text) to authenticated;
grant execute on function public.sfpm_admin_list_marketplace_audit(text,uuid) to authenticated;