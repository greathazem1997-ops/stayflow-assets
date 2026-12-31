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
