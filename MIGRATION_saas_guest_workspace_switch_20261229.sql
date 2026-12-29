create or replace function public.hv_set_active_workspace(p_workspace text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_access jsonb;
  v_allowed boolean := false;
  v_profile record;
  v_auth record;
  v_guest_name text;
  v_guest_phone text;
  v_is_saas boolean := false;
  v_is_platform boolean := false;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if p_workspace not in ('guest','host','saas') then raise exception 'Invalid workspace' using errcode='22023'; end if;
  v_access := public.hv_current_user_role_access();
  v_is_saas := coalesce((v_access->>'has_saas_access')::boolean,false);
  v_is_platform := coalesce((v_access->>'is_platform_admin')::boolean,false);

  if p_workspace='guest' and coalesce((v_access->>'is_guest')::boolean,false) is not true then
    select p.full_name,p.phone,p.is_active into v_profile
    from public.profiles p where p.id=v_uid;

    if not found or v_profile.is_active is not true
       or (coalesce((v_access->>'is_host')::boolean,false) is not true
           and (v_is_saas is not true or v_is_platform is true)) then
      raise exception 'An active Host or SaaS identity is required to activate Guest Mode' using errcode='42501';
    end if;

    select u.email,u.raw_user_meta_data into v_auth from auth.users u where u.id=v_uid;
    v_guest_name := coalesce(
      nullif(btrim(v_profile.full_name),''),
      nullif(btrim(v_auth.raw_user_meta_data->>'full_name'),''),
      nullif(btrim(v_auth.raw_user_meta_data->>'name'),''),
      nullif(split_part(coalesce(v_auth.email,''),'@',1),''),
      'Guest'
    );
    v_guest_phone := coalesce(
      nullif(btrim(v_profile.phone),''),
      nullif(btrim(v_auth.raw_user_meta_data->>'phone'),''),
      nullif(btrim(v_auth.raw_user_meta_data->>'phone_number'),'')
    );

    insert into public.marketplace_guest_accounts(user_id,full_name,email,phone,status,updated_at)
    values(v_uid,v_guest_name,v_auth.email,v_guest_phone,'active',now())
    on conflict(user_id) do update
      set full_name=excluded.full_name,
          email=coalesce(excluded.email,public.marketplace_guest_accounts.email),
          phone=coalesce(excluded.phone,public.marketplace_guest_accounts.phone),
          status='active',updated_at=now();

    -- Preserve an existing SaaS signup request; add a guest marker only when none exists.
    insert into public.account_signup_requests(user_id,account_type,company_name,status)
    values(v_uid,'guest',null,'registered')
    on conflict(user_id) do nothing;
    v_access := public.hv_current_user_role_access();
  end if;

  v_allowed := case p_workspace
    when 'guest' then coalesce((v_access->>'is_guest')::boolean,false)
    when 'host' then coalesce((v_access->>'is_host')::boolean,false)
    when 'saas' then coalesce((v_access->>'has_saas_access')::boolean,false)
    else false end;
  if not v_allowed then raise exception 'You do not have access to this workspace' using errcode='42501'; end if;

  insert into public.user_workspace_preferences(user_id,active_workspace,updated_at)
  values(v_uid,p_workspace,now())
  on conflict(user_id) do update set active_workspace=excluded.active_workspace,updated_at=now();
  return public.hv_get_workspace_context();
end;
$function$;

revoke all on function public.hv_set_active_workspace(text) from public;
grant execute on function public.hv_set_active_workspace(text) to authenticated;
