-- Grant the Staging Edge Function's service_role the minimum read access
-- required by guest-registration lookup and upload eligibility checks.
-- SECURITY DEFINER submission RPC retains its own table-owner privileges.

grant select on table public.reservations to service_role;
grant select on table public.properties to service_role;
grant select on table public.guests to service_role;
