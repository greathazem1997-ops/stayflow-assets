-- Allow authenticated employees to read their company's department catalog.
-- Row-level access remains restricted by employee_departments_select_company_scope.
grant select on table public.employee_departments to authenticated;
revoke select on table public.employee_departments from anon, public;