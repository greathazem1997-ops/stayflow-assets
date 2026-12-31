
create or replace function public.hv_platform_staff_audit_list(p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_actor_id uuid := (select auth.uid());
  v_result jsonb;
  v_limit integer := greatest(1,least(coalesce(p_limit,100),200));
begin
  if v_actor_id is null or not private.is_platform_staff(array['platform_owner']::text[]) then
    raise exception 'Platform Owner permission required';
  end if;
  select coalesce(jsonb_agg(x.item order by x.created_at desc),'[]'::jsonb)
    into v_result
  from (
    select a.created_at,
      jsonb_build_object(
        'id',a.id,'actor_user_id',a.actor_user_id,
        'actor_name',coalesce(nullif(actor.full_name,''),'Unknown user'),
        'target_user_id',a.target_user_id,
        'target_name',coalesce(nullif(target.full_name,''),'Unknown user'),
        'action',a.action,'old_role',a.old_role,'new_role',a.new_role,
        'removed_direct_permissions',a.removed_direct_permissions,
        'reason',a.reason,'created_at',a.created_at
      ) as item
    from private.platform_staff_role_audit a
    left join public.profiles actor on actor.id=a.actor_user_id
    left join public.profiles target on target.id=a.target_user_id
    order by a.created_at desc limit v_limit
  ) x;
  return v_result;
end;
$function$;
revoke all on function public.hv_platform_staff_audit_list(integer) from public, anon;
grant execute on function public.hv_platform_staff_audit_list(integer) to authenticated;
