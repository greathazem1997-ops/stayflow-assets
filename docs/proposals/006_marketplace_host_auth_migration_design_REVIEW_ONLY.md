# Marketplace Host Auth — Migration Design v1 (Review Only)

**Status:** REVIEW ONLY — NOT APPROVED FOR EXECUTION  
**Target:** StayFlow Production project `lgqqdtbctaabhvokztmh`  
**Date:** 2026-12-18  
**Scope:** Host identity, company property assignment, employee eligibility, and authorization foundation. This is not a deployed migration.

## 1. Verified Production constraints

The following were verified by read-only catalog inspection:

- `profiles.id` references the Auth user and is the SaaS identity. `profiles.company_id` is nullable, while the existing SaaS auth gate expects an active company profile.
- `employees.profile_id` links HR employee records to `profiles.id`. `employees.status` is constrained to `Active` / `Inactive`.
- `employee_employment_records` links to `employees` and `employee_departments` using company-scoped composite foreign keys. Employment status is constrained to `Active`, `Ended`, `Suspended`.
- `employee_departments` has `is_active`; the authoritative Reservations department is company-specific.
- `properties` has a simple primary key `id`, nullable `company_id`, and status values are constrained by its existing check. No unique key exists on `(id, company_id)`.
- `permission_catalog` has UNIQUE `(module_key, action_key)`; module values are currently constrained to the existing SaaS module list and action values to `view/create/edit/delete/manage`.
- `company_user_permissions` has a company/user/permission unique key, `is_allowed`, and `granted_by`. Its RLS is enabled. Do not bypass its current grant process.
- RLS is enabled on HR tables. Some inspected HR tables have no applicable authenticated policies; do not assume the Host browser can directly query HR records.
- Existing helpers `current_user_company_id()` and `can_manage_company_users()` are SECURITY DEFINER with an empty search_path and derive the current identity from `auth.uid()`. The company helper returns NULL for Individual Hosts by design.

Production currently has zero rows in `employees` and `employee_employment_records`; HR eligibility must be tested with representative data outside Production.

## 2. Permission catalog incompatibility — must be resolved deliberately

The desired capability is `marketplace.publish`, but the current catalog cannot store that literal pair:

- `module_key` CHECK excludes `marketplace`.
- `action_key` CHECK excludes `publish`.

Two viable designs were considered:

**Preferred:** Extend the existing catalog CHECK constraints to include `marketplace` and `publish`, retaining the current `permission_catalog` and `company_user_permissions` model. Insert the permission definition in the same reviewed migration, with a stable display name and description. This preserves one permission system.

**Not allowed:** Create a parallel Marketplace permission table or infer permission from department/role alone.

Before migration, inspect all existing permission rows and dependent UI assumptions about the fixed module/action lists. Update any permission-management UI validation in the same release so the new catalog values can be granted and revoked correctly. Existing SaaS permission rows must remain unchanged.

## 3. Proposed new tables

### 3.1 `marketplace_hosts`

One row per Individual Host or Company Host.

- `id uuid primary key`
- `host_type`: `individual` or `company`
- `owner_user_id`: references `auth.users(id)`; required for Individual Host, optional primary contact for Company Host
- `company_id`: references `companies(id)`; required only for Company Host
- `account_status`: `pending/active/suspended/closed`
- `verification_status`: `not_submitted/pending/verified/rejected/expired`
- timestamps
- CHECK enforces the correct Individual/Company shape
- partial unique index: one Individual Host per owner user; one Company Host per company

A Host account is not considered publish-eligible unless active and verified. Company Host verification belongs to the company record/process, not an employee's HR row.

### 3.2 `marketplace_host_memberships`

Host-scoped identity membership. It does **not** grant blanket access to all listings.

- `host_id` references `marketplace_hosts`
- `user_id` references `auth.users`
- role: `owner/company_operator/co_host`
- status: `invited/active/suspended/revoked`
- inviter and acceptance timestamps
- unique `(host_id,user_id)`
- no maximum count and no hidden limit

For Individual Hosts, owner membership is the Host owner. Company Host Owner/Admin access is derived from active same-company SaaS profiles; company employees and co-hosts must have explicit membership/assignment as appropriate. This avoids turning an employee into the legal listing owner.

### 3.3 `company_property_assignments`

Explicit assignment of an employee profile to a specific company property.

- `company_id` references `companies(id)`
- `property_id` references `properties(id)`
- `user_id` references `profiles(id)`
- assignment status: `active/revoked`
- assigned_by references `profiles(id)`
- timestamps and optional revocation timestamp
- unique active assignment per company/property/user

Do not create composite FKs to `properties(id,company_id)` or `profiles(id,company_id)`: those unique keys do not exist. Use simple PK foreign keys plus a database trigger or tightly scoped RPC that validates the property and profile belong to the supplied company at write time. Also validate the assigning manager is authorized for that company.

## 4. Employee publish eligibility

For an employee acting for a Company Host, every condition must pass for the requested property:

1. `auth.uid()` resolves to an active `profiles` row with the same non-null `company_id`.
2. Company is active.
3. HR `employees` row exists with `employees.profile_id = profiles.id`, same company, and status `Active`.
4. At least one current `employee_employment_records` row exists for that HR employee and company with status `Active`, no ended employment, and a department assignment.
5. That record joins to an active `employee_departments` row named `Reservations` for the same company.
6. The existing `company_user_permissions` grants the new active Marketplace Publish catalog permission to that profile in that company (`is_allowed = true`).
7. An active `company_property_assignments` row exists for this exact property/user/company.
8. The property belongs to the same company and its operational status is `Active`.

Owner/Admin may administer Company Host listings only inside their active company and only for eligible company-owned properties. They do not bypass company ownership or property status checks. Platform Admin does not receive implicit payout or financial mutation permissions.

## 5. Authorization implementation

- Keep one Supabase Auth identity and one session. Individual Host does not need a `profiles.company_id`.
- Keep `stayflow-auth.js` and the SaaS route/sidebar behavior unchanged. Host Dashboard gets a separate bootstrap and layout.
- Browser code must never decide eligibility. All sensitive checks run in PostgreSQL.
- Because the HR tables are RLS-protected and not intended as Host-facing APIs, implement a narrow authorization function in a non-exposed schema (for example `private`) or a carefully reviewed server-side RPC. It must derive `auth.uid()` internally, set a fixed empty search_path, qualify every object, reject NULL/anonymous identity, and return only the minimum eligibility result. No HR data should be returned to the browser.
- If SECURITY DEFINER is used, revoke EXECUTE from PUBLIC/anon/authenticated first, then grant only the intended role; include explicit identity checks and test as authenticated. Never expose a generic arbitrary-user/company checker.
- RLS on new tables is deny-by-default. Add only owner/member-scoped SELECT policies and narrowly scoped write RPCs. Do not grant direct browser INSERT/UPDATE/DELETE on Host ownership, verification, membership role, or assignment rows.
- Audit Host creation, verification, suspension, membership changes, assignments, permission grants/revocations, and account closure. Audit rows must not be editable by the actor being audited.
- Revocation must immediately remove access on the next database request.

## 6. Deferred until Listings exist

Do not create listing permission rows before the canonical `marketplace_listings` table exists. At that stage add unlimited co-host memberships and granular per-listing permissions for listings, bookings, calendar, pricing, messages, earnings, payouts, reviews, and co-host management. Co-hosts must not grant permissions beyond the owner's authority or access payout/bank details by default.

## 7. Migration order

1. Finalize permission catalog constraint/UI compatibility and test existing SaaS permission behavior.
2. Create Host identity and membership tables with constraints/indexes.
3. Create company property assignment table with simple FKs and company-consistency validation trigger/RPC.
4. Add narrowly scoped authorization helpers and explicit grants.
5. Add deny-by-default RLS and audit mechanisms.
6. Add the Marketplace Publish catalog row and verify grant/revoke behavior.
7. Test Individual Host, Company Owner/Admin, eligible employee, wrong department, inactive employee, missing permission, unassigned property, inactive property, revoked membership, and cross-company IDOR cases.
8. Run Supabase security advisors and SaaS regression tests.
9. Obtain explicit approval before any Production application.

## 8. Explicit non-actions

This proposal has not:
- created or altered any Production database object;
- inserted permission catalog rows or user permission grants;
- changed any existing RLS policy, GRANT, trigger, or function;
- changed SaaS authentication or employee workflows;
- created Marketplace Listings, bookings, messages, or payouts;
- modified or published the Ucoz Hosts page.
