-- Allow the employee update Edge Function's service-role client to validate departments.
-- This does not grant access to anon or authenticated; their access remains RLS-scoped.
grant select on table public.employee_departments to service_role;