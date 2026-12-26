-- Staging prerequisites for secure guest registration.
-- This migration aligns only the guest-registration dependencies that are absent
-- from the current Staging baseline. It does not copy production data.

alter table public.reservations
  add column if not exists archived_at timestamptz;

alter table public.guests
  add column if not exists date_of_birth date;

-- Composite guest identity is required to enforce company ownership in companion rows.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.guests'::regclass
      and conname = 'guests_id_company_id_key'
  ) then
    alter table public.guests
      add constraint guests_id_company_id_key unique (id, company_id);
  end if;
end
$$;

create table if not exists public.guest_members (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  guest_id uuid not null,
  full_name text not null,
  member_type text not null default 'adult',
  nationality text,
  document_type text,
  document_number text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  date_of_birth date,
  constraint guest_members_company_id_fkey
    foreign key (company_id) references public.companies(id) on delete restrict,
  constraint guest_members_guest_id_company_id_fkey
    foreign key (guest_id, company_id)
    references public.guests(id, company_id) on delete cascade,
  constraint guest_members_id_guest_id_company_id_key
    unique (id, guest_id, company_id),
  constraint guest_members_member_type_check
    check (member_type in ('adult', 'child'))
);

create table if not exists public.guest_registration_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  reservation_id uuid not null,
  token_hash text not null unique,
  status text not null default 'active',
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint guest_registration_links_company_id_fkey
    foreign key (company_id) references public.companies(id) on delete restrict,
  constraint guest_registration_links_reservation_id_company_id_fkey
    foreign key (reservation_id, company_id)
    references public.reservations(id, company_id) on delete restrict,
  constraint guest_registration_links_status_check
    check (status in ('active', 'completed', 'expired', 'revoked'))
);

create table if not exists public.guest_registration_audit_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  registration_link_id uuid not null,
  reservation_id uuid not null,
  actor_user_id uuid,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint guest_registration_audit_logs_registration_link_id_fkey
    foreign key (registration_link_id)
    references public.guest_registration_links(id) on delete cascade,
  constraint guest_registration_audit_logs_reservation_id_fkey
    foreign key (reservation_id)
    references public.reservations(id) on delete cascade,
  constraint guest_registration_audit_logs_event_type_check
    check (event_type in ('created', 'viewed', 'submitted', 'expired', 'revoked'))
);

alter table public.guest_documents
  add column if not exists guest_member_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.guest_documents'::regclass
      and conname = 'guest_documents_member_guest_company_fk'
  ) then
    alter table public.guest_documents
      add constraint guest_documents_member_guest_company_fk
      foreign key (guest_member_id, guest_id, company_id)
      references public.guest_members(id, guest_id, company_id)
      on delete cascade;
  end if;
end
$$;

create index if not exists guest_members_guest_company_idx
  on public.guest_members(guest_id, company_id);
create index if not exists guest_registration_links_reservation_status_idx
  on public.guest_registration_links(reservation_id, company_id, status);
create index if not exists guest_registration_audit_logs_reservation_created_idx
  on public.guest_registration_audit_logs(reservation_id, created_at desc);

-- Keep the company permission check consistent with the current Production definition.
create or replace function public.sf_has_company_permission(
  p_company_id uuid,
  p_user_id uuid,
  p_module text,
  p_action text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_user_id
      and p.company_id = p_company_id
      and p.is_active = true
      and (p.role in ('owner', 'admin') or p.is_super_admin = true)
  )
  or exists (
    select 1
    from public.company_user_permissions cup
    join public.permission_catalog pc on pc.id = cup.permission_id
    join public.profiles p
      on p.id = cup.user_id
     and p.company_id = cup.company_id
     and p.is_active = true
    where cup.company_id = p_company_id
      and cup.user_id = p_user_id
      and p.role = 'employee'
      and coalesce(p.is_super_admin, false) = false
      and pc.module_key = p_module
      and pc.action_key = p_action
      and pc.is_active = true
      and cup.is_allowed = true
  );
$function$;

revoke all on function public.sf_has_company_permission(uuid, uuid, text, text)
  from public, anon;
grant execute on function public.sf_has_company_permission(uuid, uuid, text, text)
  to authenticated, service_role;

alter table public.guest_members enable row level security;
alter table public.guest_registration_links enable row level security;
alter table public.guest_registration_audit_logs enable row level security;

drop policy if exists guest_members_company_read on public.guest_members;
create policy guest_members_company_read
  on public.guest_members for select to authenticated
  using (company_id = (select public.current_user_company_id()));

drop policy if exists sf_perm_select on public.guest_members;
create policy sf_perm_select
  on public.guest_members as restrictive for select to authenticated
  using (public.sf_has_company_permission(company_id, (select auth.uid()), 'guests', 'view'));

drop policy if exists sf_perm_insert on public.guest_members;
create policy sf_perm_insert
  on public.guest_members as restrictive for insert to authenticated
  with check (public.sf_has_company_permission(company_id, (select auth.uid()), 'guests', 'create'));

drop policy if exists sf_perm_update on public.guest_members;
create policy sf_perm_update
  on public.guest_members as restrictive for update to authenticated
  using (public.sf_has_company_permission(company_id, (select auth.uid()), 'guests', 'edit'))
  with check (public.sf_has_company_permission(company_id, (select auth.uid()), 'guests', 'edit'));

drop policy if exists sf_perm_delete on public.guest_members;
create policy sf_perm_delete
  on public.guest_members as restrictive for delete to authenticated
  using (public.sf_has_company_permission(company_id, (select auth.uid()), 'guests', 'delete'));

drop policy if exists guest_registration_links_company_read on public.guest_registration_links;
create policy guest_registration_links_company_read
  on public.guest_registration_links for select to authenticated
  using (company_id = (select public.current_user_company_id()));

drop policy if exists guest_registration_audit_company_read on public.guest_registration_audit_logs;
create policy guest_registration_audit_company_read
  on public.guest_registration_audit_logs for select to authenticated
  using (company_id = (select public.current_user_company_id()));

grant select on public.guest_members,
  public.guest_registration_links,
  public.guest_registration_audit_logs
to authenticated;
grant all on public.guest_members,
  public.guest_registration_links,
  public.guest_registration_audit_logs
to service_role;

-- Private upload bucket used by the guest-registration Edge Function.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'direct-booking-guest-documents',
  'direct-booking-guest-documents',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
