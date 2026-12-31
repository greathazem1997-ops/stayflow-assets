
create or replace function public.hv_platform_staff_set_role(
  p_target_user_id uuid, p_new_role text, p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_target_active boolean;
  v_target_is_platform_admin boolean;
  v_old_role text;
  v_removed_permissions text[] := '{}'::text[];
  v_action text;
  v_owner_count integer;
begin
  if v_actor_id is null or not private.is_platform_staff(array['platform_owner']::text[]) then
    raise exception 'Platform Owner permission required';
  end if;
  if p_target_user_id is null then raise exception 'Target user is required'; end if;
  if p_target_user_id=v_actor_id then raise exception 'You cannot change your own Platform Staff role'; end if;
  if p_new_role is not null and p_new_role not in ('platform_owner','platform_super_admin') then
    raise exception 'Invalid Platform Staff role';
  end if;
  if p_reason is null or length(btrim(p_reason))<8 or length(btrim(p_reason))>500 then
    raise exception 'A reason between 8 and 500 characters is required';
  end if;
  select p.is_active,p.is_platform_admin into v_target_active,v_target_is_platform_admin
  from public.profiles p where p.id=p_target_user_id for update;
  if not found then raise exception 'Target profile not found'; end if;
  if not v_target_active then raise exception 'Inactive users cannot be assigned Platform Staff roles'; end if;
  select sr.staff_role into v_old_role from private.platform_staff_roles sr
  where sr.user_id=p_target_user_id and sr.revoked_at is null for update;

  if v_old_role is distinct from p_new_role
     or (p_new_role is null and v_target_is_platform_admin) then
    if v_old_role='platform_owner' and p_new_role is distinct from 'platform_owner' then
      select count(*) into v_owner_count
      from private.platform_staff_roles sr join public.profiles p on p.id=sr.user_id
      where sr.staff_role='platform_owner' and sr.revoked_at is null and p.is_active=true;
      if v_owner_count<=1 then raise exception 'The last active Platform Owner cannot be removed or demoted'; end if;
    end if;
    select coalesce(array_agg(up.permission_code order by up.permission_code),'{}'::text[])
      into v_removed_permissions from public.hv_user_admin_permissions up where up.user_id=p_target_user_id;
    delete from public.hv_user_admin_permissions where user_id=p_target_user_id;
    if p_new_role is null then
      update private.platform_staff_roles set revoked_at=now(),reason=btrim(p_reason)
      where user_id=p_target_user_id and revoked_at is null;
      update public.profiles set is_platform_admin=false where id=p_target_user_id;
      v_action:='role_revoked';
    else
      insert into private.platform_staff_roles(user_id,staff_role,granted_by,granted_at,revoked_at,reason)
      values(p_target_user_id,p_new_role,v_actor_id,now(),null,btrim(p_reason))
      on conflict(user_id) do update set staff_role=excluded.staff_role,
        granted_by=excluded.granted_by,granted_at=excluded.granted_at,
        revoked_at=null,reason=excluded.reason;
      update public.profiles set is_platform_admin=true where id=p_target_user_id;
      v_action:=case when v_old_role is null then 'role_assigned' else 'role_changed' end;
    end if;
    insert into private.platform_staff_role_audit
      (actor_user_id,target_user_id,action,old_role,new_role,removed_direct_permissions,reason)
    values(v_actor_id,p_target_user_id,v_action,v_old_role,p_new_role,v_removed_permissions,btrim(p_reason));
  else
    return jsonb_build_object('success',true,'changed',false,'staff_role',v_old_role);
  end if;
  return jsonb_build_object('success',true,'changed',true,'action',v_action,
    'old_role',v_old_role,'new_role',p_new_role,
    'removed_direct_permissions',to_jsonb(v_removed_permissions));
end;
$function$;
