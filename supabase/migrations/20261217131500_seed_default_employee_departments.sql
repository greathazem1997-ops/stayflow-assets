-- Ensure new companies receive the same default employee department catalog.

create or replace function public.seed_default_employee_departments_for_company()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.employee_departments (company_id, name, is_active)
  values
    (new.id, 'Management', true),
    (new.id, 'Finance & Accounting', true),
    (new.id, 'Reservations', true),
    (new.id, 'Housekeeping', true),
    (new.id, 'Maintenance', true),
    (new.id, 'Front Office', true),
    (new.id, 'Sales & Marketing', true),
    (new.id, 'Human Resources', true),
    (new.id, 'Customer Support', true)
  on conflict do nothing;

  return new;
end;
$$;

revoke all on function public.seed_default_employee_departments_for_company() from public, anon, authenticated;

drop trigger if exists trg_seed_default_employee_departments
  on public.companies;

create trigger trg_seed_default_employee_departments
after insert on public.companies
for each row
execute function public.seed_default_employee_departments_for_company();
