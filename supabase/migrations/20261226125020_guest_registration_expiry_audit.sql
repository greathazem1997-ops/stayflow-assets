-- Persist expired guest-registration state and its audit event atomically.
-- Only the service_role may invoke this helper through the public API.
create or replace function public.sf_expire_guest_registration_link(p_link_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_link public.guest_registration_links%rowtype;
begin
  select *
    into v_link
  from public.guest_registration_links
  where id = p_link_id
  for update;

  if not found
     or v_link.status <> 'active'
     or v_link.expires_at > now() then
    return false;
  end if;

  update public.guest_registration_links
  set status = 'expired'
  where id = v_link.id
    and status = 'active';

  if not found then
    return false;
  end if;

  insert into public.guest_registration_audit_logs
    (company_id, registration_link_id, reservation_id, event_type, details)
  values
    (v_link.company_id, v_link.id, v_link.reservation_id, 'expired',
     jsonb_build_object('reason', 'registration_link_expired'));

  return true;
end;
$function$;

revoke all on function public.sf_expire_guest_registration_link(uuid)
  from public, anon, authenticated;
grant execute on function public.sf_expire_guest_registration_link(uuid)
  to service_role;
