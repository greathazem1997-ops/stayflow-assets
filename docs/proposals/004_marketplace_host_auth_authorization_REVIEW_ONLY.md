# Marketplace Host Authentication & Authorization — Proposal

**Status:** REVIEW ONLY — NOT APPROVED FOR EXECUTION  
**Target:** StayFlow Production architecture review  
**Scope:** Host identity, company-host membership, employee property assignment, and authorization boundaries. This proposal does not implement marketplace listings, bookings, payouts, or messages.

## 1. Production facts verified

The current Production schema was inspected read-only.

- `public.profiles` is the SaaS employee identity/profile table. It has `id`, nullable `company_id`, `role` (`owner`, `admin`, `employee`, `pending`), `is_active`, and existing platform/super-admin flags.
- `public.companies` has `id` and `is_active`.
- `public.permission_catalog` and `public.company_user_permissions` already exist. The latter stores company-scoped user permission grants.
- `public.employees` is an HR record and has nullable `profile_id`; it is not an authentication identity.
- `public.properties` has `id`, nullable `company_id`, and `status` (Active/Inactive/Maintenance).
- `public.property_media` and `public.property_details` are company-scoped and use composite property/company foreign keys.
- No Host, Marketplace Listing, or Marketplace membership tables were found.
- No general employee-to-property assignment table was found. `maintenance_employee_permissions` is maintenance-specific and must not be reused as general property access.

Existing `profiles` RLS permits a user to read their own profile, and company managers to read team profiles. Existing helpers `current_user_company_id()` and `can_manage_company_users()` require an active SaaS profile and company context. They cannot be the universal gate for Individual Hosts.

## 2. Identity model

### Individual Host
- Uses the existing Supabase Auth user identity (`auth.uid()`).
- Host eligibility is established by a dedicated Marketplace Host record and verification/status, not by requiring `profiles.company_id`.
- Does not require a SaaS company or SaaS subscription.

### Company Host
- Exactly one Company Host account per SaaS company.
- The company remains the legal/operational Host; an employee acting for it does not become the listing owner.
- Owner/Admin authority comes from an active `profiles` row in that company.
- Employees must satisfy every condition below for the specific property:
  1. active SaaS profile and active HR employment record linked by `employees.profile_id`;
  2. Reservations department membership (department linkage must be confirmed from the live schema before implementation);
  3. explicit `marketplace.publish` grant in the existing `permission_catalog` / `company_user_permissions`;
  4. active assignment to the exact property;
  5. property belongs to the same company and is Active.
- Department alone is not permission. Permission alone does not grant access to every property.

### Co-host
- Co-host must be an authenticated, verified StayFlow user.
- Membership is Host-scoped; access to listing data is separately assigned per listing with granular capabilities.
- No artificial member or invitation cap.
- Co-host cannot transfer ownership, remove the Host, elevate their own permissions, manage other members, or access payout/bank data by default.
- Listing-level access cannot be fully implemented until the Marketplace Listing entity exists.

## 3. Proposed data model (new tables only)

1. `marketplace_hosts`
   - `host_type`: individual | company
   - `owner_user_id`: auth user for Individual Host / primary account identity
   - `company_id`: required only for Company Host
   - account status and verification status stored separately
   - partial unique index for one Company Host per company
2. `marketplace_host_memberships`
   - Host membership for owner, company operators, and co-hosts
   - unique active membership per host/user
   - role does not itself imply listing access
3. `company_property_assignments`
   - explicit active user-to-property assignment
   - composite company/property relationship and user/profile relationship
   - manager-controlled; audited
4. Listing permissions are intentionally deferred until `marketplace_listings` is designed. They must reference the canonical listing row and enforce unlimited co-host membership with per-listing permission rows. Do not create a free-floating listing_id column without a listing FK.

## 4. Authorization rules

- All access decisions must be enforced in PostgreSQL RLS and/or narrowly scoped SECURITY DEFINER RPCs with fixed search_path and explicit EXECUTE grants.
- Never trust browser-supplied `host_id`, `company_id`, `property_id`, role, or permission flags without server-side ownership checks.
- Individual Host checks use `auth.uid()` -> active Host membership -> Host status/verification.
- Company Host employee checks use the exact same-company profile, active company, explicit permission, HR active status, active property assignment, and Active property status.
- Company Owner/Admin may manage Company Host listings only within their company and subject to property eligibility.
- Platform administrators do not receive implicit financial mutation or payout access.
- Revoking membership/assignment/permission must take effect immediately on subsequent requests.
- Audit all membership, permission, assignment, verification, and status changes.
- No change to existing `profiles` RLS, SaaS auth gate, or SaaS sidebar is proposed.

## 5. Authentication integration

- Keep one Supabase Auth identity/session.
- Host Dashboard uses a separate route/layout and its own authorization bootstrap.
- Do not reuse the current SaaS `stayflow-auth.js` company-required gate as the Host gate.
- Do not weaken or bypass the SaaS gate.
- Resolve Host access through a server-side function/RPC; a valid Auth session alone is insufficient.
- Do not create a parallel password store or duplicate user identity.
- Signup/profile triggers must be inspected before implementation; this proposal does not modify them.

## 6. Open schema verification before SQL implementation

The live schema still needs targeted verification for:
- employee-to-department membership table and active employment semantics;
- permission catalog uniqueness and current RLS/GRANT rules;
- RLS and constraints on `properties`, `property_media`, `company_user_permissions`;
- auth.users -> profiles trigger behavior;
- existing audit-log conventions and helper-function privilege model.

No assumptions should be coded for the department join until confirmed.

## 7. Rollout sequence

1. Verify the remaining schema details above.
2. Finalize and review the Host and assignment DDL.
3. Add new tables, constraints, indexes, audit triggers, and deny-by-default RLS in a migration proposal.
4. Test Individual Host, Company Owner/Admin, permitted employee, unassigned employee, revoked employee, and Co-host access in a non-production environment.
5. Review security and regression tests.
6. Obtain explicit approval before applying any migration to Production.
7. Only then connect the Host Dashboard UI.

## 8. Explicit non-actions

This document is an architecture proposal only. It does not:
- run SQL or create/alter/drop any database object;
- change Production RLS, grants, triggers, or functions;
- change `profiles`, `stayflow-auth.js`, or SaaS permissions;
- create Marketplace Listings or booking/payment tables;
- publish or modify the Ucoz Hosts page.
