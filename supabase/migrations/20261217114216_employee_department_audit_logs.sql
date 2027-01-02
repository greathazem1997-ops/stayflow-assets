create table if not exists public.employee_department_audit_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  department_id uuid,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('created','renamed','activated','deactivated')),
  old_values jsonb,
  new_values jsonb,
  created_at timestamptz not null default now()
);

create index if not exists employee_department_audit_logs_company_created_idx
  on public.employee_department_audit_logs (company_id, created_at desc);

alter table public.employee_department_audit_logs enable row level security;
revoke all on public.employee_department_audit_logs from public, anon, authenticated;
grant insert, select on public.employee_department_audit_logs to service_role;
