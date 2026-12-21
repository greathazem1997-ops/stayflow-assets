create or replace function public.sf_maintenance_update_status(
  p_request_id uuid,
  p_new_status text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_company_id uuid;
  v_profile public.profiles%rowtype;
  v_request public.maintenance_requests%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  v_company_id := public.current_user_company_id();
  if v_company_id is null then
    raise exception 'An active company context is required.';
  end if;

  select p.*
    into v_profile
    from public.profiles p
   where p.id = v_user_id
     and p.company_id = v_company_id
     and p.is_active = true;

  if not found
     or v_profile.role <> 'employee'
     or lower(btrim(coalesce(v_profile.department, ''))) <> 'maintenance' then
    raise exception 'Only active Maintenance employees can update assigned request status.';
  end if;

  if p_new_status not in ('assigned', 'in_progress', 'waiting_for_parts', 'completed') then
    raise exception 'Invalid maintenance status.';
  end if;

  select mr.*
    into v_request
    from public.maintenance_requests mr
   where mr.id = p_request_id
     and mr.company_id = v_company_id
     and mr.assigned_to = v_user_id
   for update;

  if not found then
    raise exception 'This request is not assigned to you or is unavailable.';
  end if;

  if not (
    (v_request.status = 'new' and p_new_status in ('assigned', 'in_progress'))
    or (v_request.status = 'assigned' and p_new_status = 'in_progress')
    or (v_request.status = 'in_progress' and p_new_status in ('waiting_for_parts', 'completed'))
    or (v_request.status = 'waiting_for_parts' and p_new_status in ('in_progress', 'completed'))
  ) then
    raise exception 'This status change is not allowed from the current request status.';
  end if;

  update public.maintenance_requests
     set status = p_new_status,
         started_at = case
           when p_new_status = 'in_progress' then coalesce(started_at, now())
           else started_at
         end,
         completed_at = case
           when p_new_status = 'completed' then coalesce(completed_at, now())
           else completed_at
         end,
         updated_at = now()
   where id = v_request.id
     and company_id = v_company_id;

  insert into public.maintenance_request_activity (
    company_id, maintenance_request_id, actor_id, activity_type, details
  ) values (
    v_company_id,
    v_request.id,
    v_user_id,
    'work_status_changed',
    jsonb_build_object(
      'old_status', v_request.status,
      'new_status', p_new_status,
      'changed_by', v_user_id
    )
  );

  return v_request.id;
end;
$function$;

revoke all on function public.sf_maintenance_update_status(uuid, text) from public;
revoke all on function public.sf_maintenance_update_status(uuid, text) from anon;
revoke all on function public.sf_maintenance_update_status(uuid, text) from authenticated;
grant execute on function public.sf_maintenance_update_status(uuid, text) to authenticated;
