# Hostavation Platform Management — Implementation Plan

**Repository:** `greathazem1997-ops/stayflow-assets`  
**Branch:** `main`  
**Production Supabase project:** `lgqqdtbctaabhvokztmh`  
**Scope:** Evolve the existing Platform Management dashboard. Do not replace it or create a parallel dashboard.

## 1. Existing implementation baseline

The current dashboard is implemented in:
- `stayflow-platform-management.html` — page structure and navigation.
- `stayflow-platform-management.js` — dashboard, company, billing, marketplace and moderation workflows.
- `stayflow-platform-management.css` — visual system and responsive layouts.
- `stayflow-platform-support.js` — support inbox, booking support access and support-access audit views.

Existing working areas detected in code:
- Live dashboard and company register/profile.
- Subscription and billing-account operations, complimentary subscriptions and member management.
- Bank-transfer review (with Platform Owner-only proof/decision controls).
- Marketplace listings, host management, guest management, listing moderation, review/report moderation and marketplace audit history.
- Company-to-individual/marketplace-host conversion workflow.
- Support inbox, restricted booking detail access and booking-access audit.

Do not rewrite these areas before regression tests establish a concrete defect.

## 2. Capability gap inventory

| Module | Existing baseline | Required completion |
|---|---|---|
| Dashboard | Live KPIs, trends, sources, verified collections, recent activity | Reconcile definitions and source attribution; add operational alerts and drill-downs; pagination/accurate counts for large datasets |
| Companies & SaaS | Company list/profile, edit, active toggle, conversion, subscriptions | Complete company users, branches and individuals; add safe bulk operations; expose subscription lifecycle and usage limits |
| Marketplace | Listings, hosts, guests, moderation, reviews/reports | Categories/amenities, co-host administration, listing lifecycle controls, host/guest detail history and safe bulk moderation |
| Bookings & Revenue | Bank transfer review; support-only booking register | Dedicated payment register, refunds/disputes, commissions, payout review and finance reporting with read/write boundaries |
| Operations | Support inbox, booking support detail and access audit | Maintenance requests, system health, queue/incident visibility and a consolidated audit explorer |
| Growth & Analytics | Dashboard-level metrics only | Acquisition, user growth, marketplace and SaaS performance, revenue analytics, exportable date/company/channel reports |
| Platform Staff & Roles | Permission checks exist; private `platform_staff_roles` and `hv_user_admin_permissions` tables exist | Staff directory, role/permission editor, least-privilege templates, invitation/activation/deactivation, change history |
| Settings | No complete settings module identified | General, marketplace, plans, notification, integration and security/policy settings backed by explicit typed settings and audit trail |
| Payments / XPay | Billing and webhook data tables exist; subscription checkout workflows exist | Provider transaction explorer, webhook delivery/processing log, safe retry/reconciliation actions, refunds and idempotency visibility |

## 3. Architecture and security rules

1. The existing Platform Management page remains the single administrative UI.
2. Platform Admin authentication is necessary but not sufficient for sensitive actions. Each operation must also enforce a server-side permission code and, where appropriate, Platform Owner-only restrictions.
3. Never grant broad table write access to the browser to make a screen work. Use narrowly scoped RPCs for privileged writes.
4. Every sensitive write must record actor, action, entity, reason, old values, new values and timestamp. Access to sensitive booking/guest/payment details must also be auditable.
5. Read-only platform visibility must not imply permission to mutate company financial records, approve payouts, refund payments or alter subscriptions.
6. Keep company data isolation and company/individual host separation intact. Company conversion must preserve historical records and use the existing prepare/finalize workflow.
7. Avoid destructive deletes for operational entities; use status changes or archival with audit records.
8. All UI messages and confirmations use the Hostavation branded modal system. No native browser dialogs.
9. Preserve the existing desktop layout and responsive behavior; verify mobile navigation and tables/cards.
10. No Ucoz publishing automation. The owner manually transfers the final HTML into Ucoz.

## 4. Recommended implementation sequence

### Phase A — Baseline hardening and regression
- Verify script load order and initialization of the shared Supabase client.
- Run static syntax checks and test every current navigation route.
- Test company edit/toggle/conversion, subscription checkout/free grant/member changes, bank transfer review, marketplace moderation and support flows.
- Reconcile dashboard KPIs against canonical source/status values and remove misleading totals.
- Check all RPC grants, permission checks, RLS and audit writes for each current action.

### Phase B — Platform staff and permission management
- Define the authoritative platform role catalogue and permission matrix.
- Reconcile `private.platform_staff_roles` with `public.hv_user_admin_permissions`; avoid treating role labels as authorization unless the database enforces the mapping.
- Add owner-controlled staff and permission RPCs with audit logging.
- Build staff directory, role templates, per-permission review and access history.
- Add safeguards against self-escalation, removal of the last Platform Owner, and unauthorized cross-company access.

### Phase C — Complete Companies, Users and Marketplace
- Finish Company Users, Branches and Individuals.
- Add property/listing administrative review and safe host/co-host controls.
- Ensure every status change, profile edit, conversion and moderation action has an audit trail and clear reason.
- Add pagination, search, filtering and detail panels without duplicating existing data sources.

### Phase D — Payments and financial operations
- Add payment and invoice explorer using canonical billing/payment records.
- Add XPay webhook monitoring using `xpay_webhook_events`, including failure reasons and safe, idempotent reconciliation.
- Add refunds/disputes and host payout workflows only after their approval/settlement state machine and permissions are verified.
- Add commission rules management using `hv_commission_rules`, with effective dates and immutable history.
- Keep guest booking gross value separate from platform revenue; show currency-separated totals.

### Phase E — Platform settings and operations
- Inventory existing settings tables before introducing any new settings store.
- Implement typed, validated settings with versioning, audit history and explicit permissions.
- Add maintenance/system-health views and operational alerts.
- Provide notification, integration and security configuration with secrets never exposed to the browser.

### Phase F — Analytics, reporting and exports
- Build consistent metric definitions and date filters.
- Add company, channel, plan and currency dimensions.
- Add export jobs with permission checks and data minimization.
- Validate financial reports against ledger/payment source records.

### Phase G — End-to-end acceptance
- Verify all routes, actions, permissions and audit entries with representative roles.
- Confirm unauthorized users cannot access Platform Management or privileged RPCs.
- Test mobile/desktop layouts, loading/error/empty states and large result sets.
- Run Supabase security/performance/health checks and resolve actionable findings.
- Produce a final deployment manifest listing changed GitHub files and Production migrations. Ucoz page transfer remains a manual owner action.

## 5. Current issues and decisions

- The dashboard's Marketplace Bookings KPI previously counted every `booking_core` source while its label said Marketplace only. Corrected in the current JS update: the KPI now counts `source = 'homes'`; the source chart and recent activity still include all booking sources.
- The main dashboard and support module are separate scripts. Preserve that separation and make route/hash behavior consistent rather than duplicating support handlers.
- Several navigation entries are placeholders (Company Users, Branches, Individuals, Categories & Amenities, Co-hosts, Payments, Refunds & Disputes, Commissions, Payouts, Financial Reports, Maintenance, System Health, Growth, Staff/Roles and Settings). These are planned capabilities, not currently completed features.
- Existing platform permission checks include `hv_has_admin_permission(text)`, which reads `hv_user_admin_permissions`. The existence of `private.platform_staff_roles` does not by itself prove that staff roles are mapped to permissions. This mapping must be explicitly designed and tested before enabling staff administration.
- Existing support RPCs enforce `support_manage_tickets` and `support_view_booking_details`; booking-detail access requires a reason and records an audit event.
- Do not bulk-revoke authenticated access to SECURITY DEFINER functions. Review each RPC by caller, data scope and business purpose.

- Latest Production lint snapshot still reports 7 anonymous-callable SECURITY DEFINER RPCs. These include public Homes/media and direct-booking endpoints. They must be reviewed individually for intended public behavior and input/output minimization; do not revoke them as a batch.
- Production Auth lint reports leaked-password protection disabled. This is an Auth Dashboard setting and must be enabled in Supabase Authentication password security settings; it is not a SQL migration.
- The current lint snapshot also reports 150 authenticated-callable SECURITY DEFINER functions and 94 multiple-permissive-policy findings. These require function-by-function and policy-by-policy review; the warning count alone is not evidence that each item is unsafe.

## 6. Definition of done

A module is complete only when:
- Its UI route is reachable and has working loading, empty, error and success states.
- Every read is scoped and every privileged write is performed through an authorized server-side function.
- Permission-denied behavior is explicit and does not leak protected data.
- Sensitive actions require confirmation and a reason where appropriate.
- Audit records can be retrieved and identify actor, target, action and timestamp.
- Tests cover authorized, unauthorized, edge and failure paths.
- The existing dashboard and other modules pass regression checks.

**Important:** This plan is the implementation baseline, not a claim that all listed modules are already built or production-ready.

## 7. Phase A — Production code/schema inspection (2026-12-31)

The first implementation pass inspected the current HTML/JS/support modules and queried the live Production schema. Findings:

- The existing main JS currently routes Dashboard, Companies, Subscriptions, Bank Transfers, Listings, Hosts, Guests, Listing Moderation and Reviews/Reports. Support Inbox, All Bookings and booking-access Audit Logs are routed by the separate support JS. Keep these two route owners separate; do not add duplicate listeners or duplicate data access.
- The remaining sidebar entries are still placeholder buttons. The current generic handler displays an informational modal; it does not implement those modules.
- The HTML loads the main JS and support JS after the page markup. window.StayFlowSupabase is the shared client expected by the support module. Any new module must use the established shared client and must not create a second authenticated client.
- The dashboard's current company, property, listing, booking, guest, payment, service-fee and company-audit queries were checked against the live column catalogue for the principal fields in use. The prior Marketplace Bookings KPI correction remains in place.
- private.platform_staff_roles currently contains active role assignments for platform_owner and platform_super_admin. Separately, public.hv_user_admin_permissions currently contains three granular permission codes: manage_listings_review, support_manage_tickets, and support_view_booking_details.
- public.hv_has_admin_permission(text) authorizes only by checking hv_user_admin_permissions plus an active profiles.is_platform_admin profile. It does not read or derive permissions from private.platform_staff_roles. Therefore the role-to-permission mapping is not currently enforced by this authorization helper. This is a real backend prerequisite, not a cosmetic UI issue.
- There are currently two active platform-admin profiles, while only one has granular permission rows. Do not infer that the other profile should receive any permission automatically.
- No new role/permission migration was applied in this pass. A permission catalogue and explicit, owner-controlled role-to-permission mapping must be designed before adding staff-management write controls. This avoids granting accidental access or silently changing current administrators' privileges.
- No destructive schema changes were made. Existing Support workflows and company conversion flows remain untouched.

### Phase A acceptance status

**Inspection findings recorded; Phase A is not yet complete.** Remaining before UI implementation can safely rely on the backend:
1. Inspect and test current route transitions together, including support views, browser back/forward and refresh/hash restoration.
2. Verify every current privileged RPC's permission and audit behavior, including owner-only financial actions.
3. Design and implement the authoritative role/permission mapping with server-enforced safeguards (no self-escalation, no last-owner removal, and auditable grants/revocations).
4. Run authorized and unauthorized tests for the new permission RPCs before exposing staff/role controls.

Do not mark the platform staff/roles module ready until these acceptance checks pass.
### Additional authorization detail confirmed

- `private.is_platform_staff(text[])` is the existing server-side role-membership helper and defaults to `platform_owner` / `platform_super_admin`. `sf_billing_is_platform_owner()` delegates to it with `platform_owner` only.
- `private.platform_staff_roles` is not directly granted to browser roles through table privileges; keep it server-side and expose only narrowly scoped RPC results.
- This confirms that two authorization paths already coexist: role membership through `private.is_platform_staff` and granular permission checks through `public.hv_has_admin_permission`. The implementation must preserve the distinction between Platform Owner-only financial controls and delegated granular operational permissions.
- Do not solve this by granting authenticated SELECT/INSERT/UPDATE on the private role table, or by making every platform admin a Platform Owner. The safe implementation is an explicit permission catalogue and role mapping enforced inside narrowly scoped SECURITY DEFINER RPCs, with direct exceptions retained only where already intentional.
### Permission catalogue verification correction

- The canonical `public.hv_admin_permissions` catalogue already exists and currently defines 10 permission codes: `approve_payouts`, `approve_refunds`, `execute_payouts`, `manage_bookings`, `manage_commissions`, `manage_listings_review`, `manage_tax_rules`, `support_manage_tickets`, `support_view_booking_details`, and `view_financial_reports`.
- `public.hv_user_admin_permissions.permission_code` has a foreign key to this catalogue. The missing component is not the permission catalogue; it is a role-to-permission template/mapping and a safe owner-controlled administration API.
- Preserve the existing direct per-user grants as explicit overrides. Do not automatically grant the 10 catalogue permissions to existing platform staff, and do not assume the `platform_super_admin` role should receive financial permissions.
- Existing `platform_role_audit_logs` records company employee role changes and requires a `company_id`; it is not suitable as-is for platform staff role/permission audit events. A separate platform staff audit stream or a correctly scoped existing platform audit mechanism must be selected before implementing role writes.
## 8. Phase B — Initial role authorization foundation applied to Production

Migration applied successfully: `20261231170000_platform_staff_role_permission_mapping`.

Changes:
- Added private role-to-permission mapping using the existing canonical `hv_admin_permissions` catalogue.
- `platform_owner` maps to all 10 current platform permissions.
- `platform_super_admin` maps to 5 operational/read-only permissions: `manage_bookings`, `manage_listings_review`, `support_manage_tickets`, `support_view_booking_details`, `view_financial_reports`. It does not receive payout approval, refund approval, payout execution, commission management or tax-rule management.
- Updated `hv_has_admin_permission(text)` to authorize either explicit per-user grants or the active staff-role mapping, while still requiring an active `profiles.is_platform_admin` profile.
- Added owner-only staff listing and role assignment/revocation RPCs: `hv_platform_staff_list()` and `hv_platform_staff_set_role(uuid,text,text)`.
- Added private audit storage for staff-role changes. Role changes require a reason, prevent self-change, reject inactive targets, and prevent removal/demotion of the last active Platform Owner. Direct per-user grants are cleared and captured in the audit event when a role is changed or revoked, preventing stale privileges from surviving a role transition.
- No current staff member was changed. The existing Platform Owner and Platform Super Admin assignments remain unchanged.

Verification performed:
- Mapping counts: Platform Owner = 10 permissions; Platform Super Admin = 5 permissions.
- As the existing Platform Owner, permission checks for payout approval, commission management and support management returned true.
- As the existing Platform Super Admin, booking management, financial-report viewing and support/listing permissions resolve through the role map; payout approval, refund approval and commission management returned false.
- A non-staff identity returned false for an admin permission.
- The staff-list RPC returned both current staff records for Platform Owner and rejected Platform Super Admin access.
- A role-promotion test executed inside a rolled-back transaction and returned the expected change result; a self-role-change test was rejected. No test mutation was committed.
- Production health/security/performance check response: complete, with no critical issues returned by the critical-issue query.

Phase B is **partially complete**. Remaining: add and test a staff-audit read RPC, validate role-revoke and last-owner protections in rollback-only tests, inspect permission guards across the current administrative RPC set, and then connect the Platform Staff & Roles UI. Do not call the staff UI complete until those checks pass.
### Staff module UI foundation added

- Added `stayflow-platform-staff.js` as a focused module loaded by the existing Platform Management page; it uses the existing `window.StayFlowSupabase` client and `HostavationModal` for all role-change forms and confirmations.
- Added the Platform Staff & Roles route and a staff activity table to `stayflow-platform-management.html`; added matching responsive styles to the existing CSS.
- The staff view calls the owner-only RPCs `hv_platform_staff_list`, `hv_platform_staff_set_role` and `hv_platform_staff_audit_list`. It displays effective permission counts, supports role change/revocation with a required reason, and refreshes the staff and audit tables after a successful change.
- Added a defensive fix so revocation also disables a platform-admin profile that has no active role row, and clears its direct permission grants. This closes a stale-access edge case.
- Rollback-only revocation testing confirmed that the target user's booking and support permissions become false after revocation, the owner-only staff list/audit views work, and the transaction rollback leaves the two existing staff assignments unchanged.
- The live Production migration history includes the role mapping, staff audit reader and revocation edge-case migrations. The latest critical issue query returned no critical issues; security, performance and health checks reported complete.

Files added/updated in GitHub:
- `supabase/migrations/20261231170000_platform_staff_role_permission_mapping.sql`
- `supabase/migrations/20261231171500_platform_staff_audit_read_rpc.sql`
- `supabase/migrations/20261231173000_platform_staff_revoke_unassigned_admin_fix.sql`
- `stayflow-platform-staff.js`
- `stayflow-platform-management.html`
- `stayflow-platform-management.css`

Phase B remains **partially complete** until the browser-level dashboard route and role-change flow are verified in the live signed-in Platform Owner session. Do not treat this as a completed UI acceptance test; the owner must transfer the updated HTML into Ucoz before that live UI check can be performed.
### Post-transfer routing correction

- After the first HTML transfer, a static integration review identified that the staff module had its own view switcher, separate from the dashboard's shared hash/history router. That could leave the staff section visible while navigating to another section and would not reliably restore the staff view from a direct hash/history navigation.
- Corrected the integration: the existing `showPlatformView` controller now owns staff visibility, route/hash restoration, active navigation state and module loading. The staff module exports its loader instead of registering a competing view controller.
- The staff navigation group is expanded when the staff route is loaded directly. The HTML script cache-buster was advanced to load the corrected main and staff modules.
- This is a code-level correction only; it has not yet been browser-verified in the user's Ucoz session. The updated HTML must be transferred once more before the live route test.
## 9. Phase A/B continuation — central routing and Individuals directory (2027-01-02)

### Central routing correction
- Consolidated Support Inbox, All Bookings and booking-access Audit Logs under the main showPlatformView controller.
- The support module now exposes only its data loaders and no longer runs an independent view switcher or registers competing route handlers.
- Added these routes to the central hash/history map and made the central controller own their visibility, active navigation state and data loading.
- Loaded the support/staff/company-users/branches/individuals modules before the main controller so deep-link initialization can call the modules after they are available.
- Replaced the remaining native browser alert() calls in the support module with Hostavation branded modal alerts.
- Static integration checks confirmed all three support routes, their view elements, module exports, event handlers and script order. Browser-level Ucoz verification remains pending.

### Individuals directory
- Added the Individuals route under Companies & SaaS.
- Added a read-only Individual SaaS Accounts directory showing personal billing account owner/contact details, property counts, latest subscription status/plan/period and account status, with search and status filtering.
- Added sf_billing_admin_list_personal_accounts(text,text,integer) as a SECURITY DEFINER RPC with an empty search_path. It is Platform Owner-only, bounded to 500 rows, returns only the required account fields, and has EXECUTE revoked from PUBLIC and anon; authenticated EXECUTE is granted so the server-side owner check can run.
- Applied Production migration 20270102143000_platform_individual_accounts_admin_list and committed the migration file to supabase/migrations.
- Production verification: the function returned a JSON array with 2 personal billing accounts for the active Platform Owner. A rollback-only authorization test confirmed Platform Super Admin is denied. Function metadata confirms SECURITY DEFINER, empty search_path, anon EXECUTE=false and authenticated EXECUTE=true.
- The Individuals UI and route passed static integration checks. Browser-level Ucoz verification remains pending.

### Current next gaps
- Marketplace Co-hosts tables exist, but no dedicated platform-admin management RPC was found in the inspected public function catalogue. Do not expose write controls until a server-enforced authorization and audit workflow is designed.
- No dedicated XPay/payment administration RPC was found in the inspected public function catalogue. Payments, refunds/disputes, payouts and commission controls therefore remain unimplemented as operational modules; do not build them as direct browser table writes.
- No dedicated marketplace listing category/amenity catalogue tables were found by the initial schema inventory. Confirm whether these are intended global marketplace taxonomies or listing-level metadata before designing that module.

### Marketplace Co-hosts directory — 2027-01-02

- Inspected the Production co-host model: listing-level co-host relationships use statuses `invited`, `active`, and `revoked`; permission codes are constrained to `manage_listing_content`, `manage_availability`, `manage_pricing`, `manage_bookings`, and `manage_guest_messages`.
- Confirmed existing RLS read policies support listing hosts, co-hosts and administrators with `manage_listings_review`; no dedicated platform-admin co-host management workflow or co-host audit table was present.
- Added `hv_platform_cohosts_admin_list(text,text,integer)`, a bounded read-only SECURITY DEFINER RPC with empty search_path. It requires an active profile and `manage_listings_review`, returns listing/host/co-host identity, status and permission codes, and has PUBLIC/anon EXECUTE revoked.
- Verified function metadata: SECURITY DEFINER, empty search_path, anon EXECUTE=false and authenticated EXECUTE=true. Ran the RPC as the active Platform Owner inside a rollback-only transaction; it returned 0 rows, matching the current empty co-host data set. The Super Admin role includes `manage_listings_review`, so this directory is intentionally available to both Owner and Super Admin.
- Added a Platform Management Co-hosts directory with search, status filtering and counts. It is explicitly read-only for now. Do not add invitation, permission-edit or revoke controls until an auditable server-side write workflow and lifecycle rules are designed.
- Browser/Ucoz verification is still required after the updated HTML is transferred.


### Categories & Amenities inventory — 2027-01-02

- Inspected live listing JSON: `marketplace_listings.listing_data.basic_information.property_type` is the current category source; `listing_data.amenities` is the current amenity source. `property_amenities` is a separate SaaS property-level table and currently has no rows. No dedicated global marketplace taxonomy tables exist.
- Current Production inventory: 13 published listings, with 2 category values (Apartment: 11; Studio: 2) and 19 amenity values. The 19 amenities are currently present on one listing; the other 12 listings have empty amenity arrays.
- Added `hv_platform_listing_taxonomy_admin_list(text,text)`, a read-only SECURITY DEFINER RPC with empty search_path. It requires an active profile and `manage_listings_review`, validates filters and returns distinct values with total and published listing counts. PUBLIC and anon EXECUTE are revoked.
- Verified RPC metadata: SECURITY DEFINER, empty search_path, anon EXECUTE=false and authenticated EXECUTE=true. Rollback-only tests returned the 21 taxonomy values for both the active Platform Owner and Platform Super Admin.
- Added the Categories & Amenities Platform Management route and read-only inventory screen with search, type filter and usage counts.
- Deliberately did not create new taxonomy tables or mutate listing data. The current public marketplace and listing editor still use text/JSON values. Safe create/rename/disable/merge controls require a coordinated migration to stable taxonomy IDs across listing creation, drafts, edit flows, public rendering, search/filtering and existing records.
- Browser/Ucoz verification remains pending after the updated HTML is transferred.


## 10. Phase E — Maintenance operational directory (2027-01-02)

- Payments/XPay administration is intentionally deferred because payment processing is not active. No payment, subscription, payout, refund, commission or billing records were changed.
- Added a read-only Platform Management directory combining the maintenance work-order and purchase-request records.
- Added hv_platform_maintenance_admin_list(text,text,text,integer,integer). The function is SECURITY DEFINER with an empty search_path, requires an active Platform Owner or Platform Super Admin profile and role, validates the request-kind filter, bounds pagination to 500 rows, and exposes only operational summary fields. PUBLIC and anon EXECUTE are revoked; authenticated EXECUTE is granted for server-side authorization.
- Production checks: function metadata confirms SECURITY DEFINER, empty search_path, anon EXECUTE=false and authenticated EXECUTE=true. Platform Owner and Platform Super Admin test contexts each returned the current four records (two maintenance work orders and two purchase requests). A non-staff test identity was denied with SQLSTATE 42501. The critical issue query returned no critical findings; security, performance and health checks completed.
- Added search, request-type and status filters, summary counts, and a read-only table. No approval, assignment, payment, status update or delete controls were added.
- GitHub files: stayflow-platform-maintenance.js, stayflow-platform-management.html, stayflow-platform-management.js, stayflow-platform-management.css, and supabase/migrations/20270102150000_platform_maintenance_admin_readonly_directory.sql.
- Browser/Ucoz verification remains pending. The latest HTML must be transferred manually into Ucoz before the route can be tested in the signed-in production UI.


## 11. Phase F — System Health & Audit Explorer (2027-01-02)

- Added `hv_platform_system_health_snapshot()` for active Platform Owner and Platform Super Admin. It returns a read-only 24-hour operational snapshot for iCal sync, XPay webhooks, support, maintenance, purchase approvals, notifications and subscription statuses.
- Production snapshot at implementation time: iCal sync 2,880/2,880 successful in the last 24 hours, zero partial or failed; XPay webhook activity 0; one open support ticket; one open maintenance work order; one open purchase request with one pending approval; 15 urgent and 2 warning notifications in the last 24 hours; 2 complimentary subscriptions.
- Added `hv_platform_audit_explorer_list()`, owner-only, returning summary events from platform staff, company user, branch, billing, company, marketplace administration, listing moderation, support ticket and booking-access audit sources. Raw before/after payloads and guest documents are not exposed. Search and category filtering are available in the UI.
- Both RPCs are SECURITY DEFINER with empty search_path; PUBLIC and anon EXECUTE are revoked; authenticated EXECUTE is granted and authorization is enforced inside each function. The health RPC was verified for Platform Owner and Platform Super Admin. The audit explorer was verified under Platform Owner; Super Admin access is denied by design.
- The Supabase issue check returned no critical findings after the changes. The dashboard is explicitly a database-backed operational snapshot, not a replacement for Supabase infrastructure logs.
- GitHub adds `stayflow-platform-health.js` and updates `stayflow-platform-management.html`, `stayflow-platform-management.js`, and `stayflow-platform-management.css`. Production migrations: `platform_system_health_and_audit_explorer` (twice applied with identical function definitions) and `platform_audit_explorer_column_alias_fix`. The migration history is recorded in Production and must be mirrored by exact-version migration files in the repository.
- Ucoz/browser verification remains pending until the updated HTML is manually transferred into Ucoz.


### Phase F verification addendum

- Production migration versions mirrored in GitHub:
  - `20270102135554_platform_system_health_and_audit_explorer.sql`
  - `20270102135649_platform_system_health_and_audit_explorer.sql`
  - `20270102135701_platform_audit_explorer_column_alias_fix.sql`
- Corrected the prior maintenance migration filename in GitHub to match the actual Production migration version `20270102134728`; removed the mismatched `20270102150000` filename. No database migration was rerun for this filename-only correction.
- Static verification: both new JavaScript modules parse successfully; health/audit routes, view toggling, navigation handlers, module script order and cache-busting were confirmed from the committed files.
- Observability review found 104 PostgreSQL errors with the message `No active Hostavation workspace is available`. They originate from `hv_get_workspace_context()`, which deliberately raises when an authenticated account has no guest, host or SaaS workspace. This is an access-boundary outcome, not enough evidence to weaken the guard. The remaining PostgreSQL errors include a short cluster of statement timeouts and permission/validation errors; no Edge API 4xx/5xx events were returned by the inspected log query. Supabase infrastructure logs remain outside the in-app dashboard's data path.

- Follow-up health refinement: the snapshot now includes the oldest pending purchase approval. The UI marks support queues with no update for more than 72 hours and purchase approvals pending for more than 72 hours. Production migration `20270102135926_platform_health_pending_age_indicators` is mirrored in GitHub.
