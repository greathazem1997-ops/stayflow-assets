-- REVIEW ONLY — DO NOT EXECUTE
-- Proposal: platform staff role governance
-- Target: Production project stayflow (lgqqdtbctaabhvokztmh)
-- This file is a design/review artifact, NOT an approved migration.
-- No Production or Staging changes have been made.
--
-- Key separation:
--   profiles.is_platform_admin remains the existing broad platform-access gate.
--   platform_staff_role_assignments stores the distinct platform staff role.
--   Only the designated Platform Owner can grant/revoke platform staff roles.
--   The company-scoped profiles.is_super_admin flag is not used here.

begin;

create table if not exists public.platform_staff_role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (
    role in (
      'platform_owner',
      'platform_super_admin',
      'platform_admin',
      'marketplace_moderator',
      'support_agent'
    )
  ),
  granted_by uuid references auth.users(id) on delete restrict,
  granted_at timestamptz not null default now(),
  revoked_by uuid references auth.users(id) on delete restrict,
  revoked_at timestamptz,
  reason text,
  constraint platform_staff_role_revocation_pair
    check ((revoked_at is null and revoked_by is null)
        or (revoked_at is not null and revoked_by is not null))
);

create unique index if not exists platform_staff_one_active_owner
  on public.platform_staff_role_assignments (role)
  where role = 'platform_owner' and revoked_at is null;

create unique index if not exists platform_staff_one_active_user_role
  on public.platform_staff_role_assignments (user_id, role)
  where revoked_at is null;

create index if not exists platform_staff_roles_active_by_user
  on public.platform_staff_role_assignments (user_id, role)
  where revoked_at is null;

create table if not exists public.platform_staff_role_audit (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.platform_staff_role_assignments(id) on delete restrict,
  target_user_id uuid not null references auth.users(id) on delete restrict,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('grant', 'revoke')),
  role text not null,
  reason text,
  created_at timestamptz not null default now()
);

alter table public.platform_staff_role_assignments enable row level security;
alter table public.platform_staff_role_audit enable row level security;

-- No direct access for browser roles. Reads should be exposed through narrowly
-- scoped SECURITY DEFINER functions or a separately reviewed management view.
revoke all on public.platform_staff_role_assignments from public, anon, authenticated;
revoke all on public.platform_staff_role_audit from public, anon, authenticated;
grant select, insert, update on public.platform_staff_role_assignments to service_role;
grant select, insert on public.platform_staff_role_audit to service_role;

create or replace function public.is_platform_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.platform_staff_role_assignments r
    join public.profiles p on p.id = r.user_id
    where r.user_id = (select auth.uid())
      and r.role = 'platform_owner'
      and r.revoked_at is null
      and p.is_active = true
      and p.is_platform_admin = true
  );
$$;

create or replace function public.has_platform_staff_role(p_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.platform_staff_role_assignments r
    join public.profiles p on p.id = r.user_id
    where r.user_id = (select auth.uid())
      and r.role = p_role
      and r.revoked_at is null
      and p.is_active = true
      and p.is_platform_admin = true
  );
$$;

revoke all on function public.is_platform_owner() from public, anon;
grant execute on function public.is_platform_owner() to authenticated, service_role;
revoke all on function public.has_platform_staff_role(text) from public, anon;
grant execute on function public.has_platform_staff_role(text) to authenticated, service_role;

create or replace function public.platform_grant_staff_role(
  p_target_user_id uuid,
  p_role text,
  p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_assignment_id uuid;
begin
  if v_actor is null or not public.is_platform_owner() then
    raise exception 'Only the active Platform Owner may grant platform staff roles'
      using errcode = '42501';
  end if;

  if p_role not in ('platform_super_admin', 'platform_admin', 'marketplace_moderator', 'support_agent') then
    raise exception 'Role is invalid or reserved for the protected owner-transfer procedure';
  end if;

  if p_target_user_id = v_actor then
    raise exception 'Self-grant is not allowed';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = p_target_user_id
      and p.is_active = true
      and p.is_platform_admin = true
  ) then
    raise exception 'Target must be an active platform-access account';
  end if;

  if exists (
    select 1 from public.platform_staff_role_assignments r
    where r.user_id = p_target_user_id
      and r.role = p_role
      and r.revoked_at is null
  ) then
    raise exception 'Target already has this active platform role';
  end if;

  insert into public.platform_staff_role_assignments
    (user_id, role, granted_by, reason)
  values
    (p_target_user_id, p_role, v_actor, p_reason)
  returning id into v_assignment_id;

  insert into public.platform_staff_role_audit
    (assignment_id, target_user_id, actor_user_id, action, role, reason)
  values
    (v_assignment_id, p_target_user_id, v_actor, 'grant', p_role, p_reason);

  return v_assignment_id;
end;
$$;

create or replace function public.platform_revoke_staff_role(
  p_assignment_id uuid,
  p_reason text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_target uuid;
  v_role text;
begin
  if v_actor is null or not public.is_platform_owner() then
    raise exception 'Only the active Platform Owner may revoke platform staff roles'
      using errcode = '42501';
  end if;

  select r.user_id, r.role
    into v_target, v_role
  from public.platform_staff_role_assignments r
  where r.id = p_assignment_id
    and r.revoked_at is null
  for update;

  if not found then
    raise exception 'Active role assignment not found';
  end if;

  if v_role = 'platform_owner' then
    raise exception 'Platform Owner cannot be revoked through ordinary role management';
  end if;

  update public.platform_staff_role_assignments
  set revoked_by = v_actor,
      revoked_at = now(),
      reason = coalesce(p_reason, reason)
  where id = p_assignment_id;

  insert into public.platform_staff_role_audit
    (assignment_id, target_user_id, actor_user_id, action, role, reason)
  values
    (p_assignment_id, v_target, v_actor, 'revoke', v_role, p_reason);

  return true;
end;
$$;

revoke all on function public.platform_grant_staff_role(uuid, text, text) from public, anon;
grant execute on function public.platform_grant_staff_role(uuid, text, text) to authenticated;
revoke all on function public.platform_revoke_staff_role(uuid, text) from public, anon;
grant execute on function public.platform_revoke_staff_role(uuid, text) to authenticated;

-- Bootstrap rows are intentionally NOT inserted in this review-only draft.
-- Proposed initial assignment targets, verified read-only on 2026-12-17:
-- Platform Owner:       45ab1815-6566-4543-bf2e-1b3cc545116c
-- Platform Super Admin: 0b894ccc-cf98-4711-a046-4175500393fa
-- The actual bootstrap must be a separately reviewed, one-time operation,
-- with explicit approval, transactional audit entries, and a tested recovery plan.

rollback;

-- REVIEW BLOCKERS / REQUIRED BEFORE EXECUTION:
-- 1. APPROVED ACCESS MODEL (product decision, 2026-12-17): preserve the current
--    shared is_platform_admin operational access for both Platform Owner and
--    Platform Super Admin. This includes the existing platform-wide RLS access
--    on companies, profiles, tasks, task_comments, housekeeping, and maintenance.
--    Existing company-lease policies continue to exclude platform admins from
--    the company-scoped INSERT/UPDATE/DELETE operations they currently restrict.
--    Do not add financial write privileges or loosen those existing restrictions.
--    The only privilege difference between these two platform roles is platform
--    staff role governance: Platform Owner alone may grant/revoke staff roles.
-- 2. Review SECURITY DEFINER ownership, function ACLs, RLS behavior, and whether
--    helper functions can be safely called from policies. Current is_platform_admin()
--    is owned by postgres, uses an empty search_path, and has EXECUTE granted to
--    PUBLIC. Consider revoking PUBLIC/anon and granting only authenticated/service_role
--    after confirming all callers and policy contexts.
-- 3. Add a safe read API for the platform staff management UI.
-- 4. Design controlled Platform Owner transfer/recovery; ordinary grant/revoke
--    deliberately cannot create or revoke the owner.
-- 5. Add tests for inactive users, cross-company users, self-grant, duplicate
--    assignments, unauthorized actors, concurrent grants, and revocation.
-- 6. Review whether existing platform-wide RLS policies using is_platform_admin()
--    should continue to apply to Platform Super Admin and Platform Admin.


-- ADDITIONAL SECURITY REVIEW FINDINGS — 2026-12-17
-- BLOCKER A: Revoking a platform_staff_role_assignments row does NOT revoke
-- existing operational platform access. Current RLS policies still authorize
-- via profiles.is_platform_admin. A revoked Platform Super Admin would therefore
-- continue to access the existing 13-table platform RLS surface. Design one
-- atomic, owner-authorized offboarding operation that revokes the staff role
-- AND disables/removes platform access, with safeguards against disabling the
-- sole active Platform Owner. Alternatively migrate all platform-wide RLS
-- policies to the new role registry before enabling role revocation.
--
-- BLOCKER B: platform_grant_staff_role currently requires the target to already
-- have profiles.is_platform_admin=true. It therefore cannot onboard a new
-- platform staff member by itself. Define a single controlled onboarding flow
-- that grants the required platform access and role assignment atomically,
-- validates the target identity, and writes an append-only audit event.
--
-- BLOCKER C: Define behavior when the Platform Owner account is inactive,
-- deleted, or loses is_platform_admin. Current helper checks both registry
-- assignment and profile flags; if either becomes false, owner-only operations
-- become unavailable. A tested break-glass/transfer procedure is required
-- before production deployment.
--
-- BLOCKER D: The audit table is protected from browser-role writes, but its
-- append-only guarantee must be enforced against every application execution
-- path and privileged function. Explicitly revoke UPDATE/DELETE/TRUNCATE from
-- all non-owner application roles; ensure no SECURITY DEFINER routine can
-- alter or delete audit rows. Consider immutable event triggers as defense in
-- depth, and test with authenticated, service_role, and migration-owner contexts.
--
-- BLOCKER E: SECURITY DEFINER functions need an explicit, verified owner and
-- reviewed ACLs. Empty search_path alone is insufficient: schema-qualify all
-- non-pg_catalog objects (including auth.uid where appropriate), set function
-- ownership deliberately, and test execution under real authenticated JWTs.
--
-- BLOCKER F: Add transaction/concurrency tests for owner uniqueness, duplicate
-- role assignment, grant/revoke races, stale revocation requests, and audit
-- consistency. The partial unique indexes protect duplicates but do not replace
-- end-to-end transactional and authorization tests.
