-- Employee Department dropdown support.
-- Uses the existing employee_departments table; no employee/profile records are rewritten.

create unique index if not exists employee_departments_company_name_ci_uidx
  on public.employee_departments (company_id, lower(btrim(name)));

drop policy if exists employee_departments_select_company_scope
  on public.employee_departments;

create policy employee_departments_select_company_scope
  on public.employee_departments
  for select
  to authenticated
  using (
    company_id = public.current_user_company_id()
    or public.is_platform_admin()
  );

insert into public.employee_departments (company_id, name, is_active)
select c.id, d.name, true
from public.companies c
cross join (
  values
    ('Management'),
    ('Finance & Accounting'),
    ('Reservations'),
    ('Housekeeping'),
    ('Maintenance'),
    ('Front Office'),
    ('Sales & Marketing'),
    ('Human Resources'),
    ('Customer Support')
) as d(name)
where c.is_active = true
on conflict do nothing;
