# Platform Control Center — Production Release Checklist

## Scope

This release introduces a database-first Platform RBAC foundation, permission-scoped platform RPCs and RLS policies, staff/role management UI, and tenant-boundary hardening for company activity/profile Edge Functions.

Production target:
- Supabase project: `lgqqdtbctaabhvokztmh`
- GitHub repository: `greathazem1997-ops/stayflow-assets`
- Release branch: `platform-control-center-hardening`

No Production migration or Edge Function deployment is performed by this branch preparation.

## Migration order

Apply these migrations in timestamp order, after taking a schema/ACL/RLS and role-assignment snapshot:

1. `20261231130000_scope_company_permission_checks_to_actor.sql`
   - Restricts company permission checks to the authenticated actor.
   - Restricts direct execution of the platform-admin helper from anon.
   - Revokes direct EXECUTE on internal trigger-only functions from all API roles; existing database triggers continue to run them.

2. `20261231133000_platform_rbac_foundation_v1.sql`
   - Adds private roles, permissions, role-permission links, multiple staff assignments and append-only staff audit logs.
   - Backfills existing legacy staff roles and migrates each user's direct legacy permissions into an isolated per-user compatibility role.
   - Adds owner-only role/permission/assignment RPCs, safe staff search, custom-role activation/deactivation, and immutable staff audit.
   - Keeps legacy tables and compatibility helpers.

3. `20261231134500_platform_rbac_authorization_cutover.sql`
   - Applies granular permissions to marketplace, support, company-conversion and operations RPCs/policies.
   - Adds permission-scoped RLS policies for platform modules.
   - Keeps support booking access behind a specific permission and audits it.
   - Routes review/report moderation through audited RPCs instead of unrestricted table updates.
   - Separates company editing from company suspension permissions.
   - Routes legacy admin-permission RPC checks through the new assigned-role permission resolver; the legacy permission table remains only as a rollback snapshot.

4. `20261231140000_marketplace_host_earnings_payouts.sql`
   - Adds the Homes commission ledger (8% initial default, effective-dated).
   - Creates booking earnings only after trusted XPay payment confirmation.
   - Rejects XPay checkout and payment confirmation if the Marketplace Host is no longer active; captured payments are routed to reconciliation rather than silently confirmed.
   - Releases host earnings three days after checkout, subject to booking/payment state.
   - Adds host payout requests, two-person approval/execution, bank transfer proof storage, immutable audit logs and payout/commission permissions.
   - Retires Paymob as a marketplace booking payment provider; verify no historical Paymob payment rows before applying.

5. `20261231141000_marketplace_host_status_enforcement.sql`
   - Prevents inactive or suspended individual/company hosts from appearing in the public Homes feed, being booked, or changing booking decisions.
   - Evaluates host eligibility in the listing's company context, so an active individual-host account cannot keep a suspended company listing public.
   - Applies granular platform permissions to host and listing moderation RPCs.
   - Preserves pending-review media access for authorized moderators.

## Role model

- Platform Owner: full access; sole authority to create custom roles, grant permissions, and assign/revoke staff roles.
- Platform Super Admin: broad operational access, without owner-only protected permissions or baseline payout/refund execution/approval permissions.
- Platform Admin: operational permissions according to the seeded baseline and any later Owner-approved changes.
- Marketplace Moderator: listings, hosts, guests, reviews and audited booking-detail access; no support inbox or finance permissions by default.
- Support Agent: support tickets and audited booking-detail access; no finance, marketplace moderation or general dashboard permissions by default.
- Custom roles: Owner-created, composable, and unable to receive protected owner-only permissions.
- Payout approvals and executions are deliberately excluded from default Platform Super Admin access. Hosts can view released earnings before finance roles are configured, but payout requests remain blocked until the Owner assigns `payouts_view` plus `payouts_approve` to one staff member and `payouts_view` plus `payouts_execute` to a different staff member; the database also rejects self-approval and execution by the approver.
- Commission rule management remains Owner-controlled by default.

Effective permissions are the union of active role grants. Revoking a role or deactivating a custom role removes its permissions immediately. Legacy permission rows remain as a rollback snapshot, while runtime authorization reads only assigned roles; revoking the compatibility role removes those migrated grants.

## Permission dependencies

The permission checks intentionally separate visibility from mutation:
- **Companies:** cross-company profile/property access requires `companies_view`; the user list additionally requires `users_view`, and the Activity Log requires `audit_logs_view`. Profile changes require `companies_edit`; suspend/reactivate requires `companies_suspend`. Company conversions require `company_conversions_manage`, `users_view`, and `users_edit`.
- **Marketplace hosts:** list access requires `hosts_view` (or the broader `manage_listings_review`). Host edits require `hosts_view` plus `hosts_edit`; approval and suspension require `hosts_view` plus `hosts_approve` or `hosts_suspend`, respectively.
- **Marketplace guests:** edits require `guests_view` plus `guests_edit`.
- **Company users:** company employee-role and Super Admin permission changes require `company_users_manage`; `users_edit` is not a substitute for role-management permission.
- **Marketplace listings:** the moderation queue requires `manage_listings_review`; approve and reject actions separately require `marketplace_approve` and `marketplace_reject`.
- **Support:** booking lists require `bookings_view` (or `manage_bookings` / `support_view_booking_details`); booking details accept `bookings_view`, `manage_bookings`, or `support_view_booking_details`. Access-audit views require `audit_logs_view` or `support_view_booking_details`.
- **Host payouts:** the payout workflow requires `payouts_view` plus the relevant `payouts_approve` or `payouts_execute` permission. Earnings refresh remains available without payout-action permissions.

A role with an action permission but without the corresponding view permission is denied by design. Assign the view and action permissions together when the role needs to perform that workflow.

## Edge Function release

Deploy the updated shared helper and all permission-aware functions together, plus the XPay checkout guard:
- `supabase/functions/_shared/platform-company-access.ts`
- `supabase/functions/platform-company-activity/index.ts`
- `supabase/functions/platform-company-profile-data/index.ts`
- `supabase/functions/manage-super-admin/index.ts`
- `supabase/functions/manage-employee-departments/index.ts`
- `supabase/functions/update-employee-details/index.ts`
- `supabase/functions/create-employee/index.ts` (**do not deploy until the legacy `is_platform_admin` check is replaced with `company_users_manage`**)
- `supabase/functions/paymob-homes-webhook/index.ts` (retired endpoint)
- `supabase/functions/xpay-create-checkout/index.ts` (active-host eligibility check)

The permission-aware platform Edge Functions must be deployed only after the database migrations because they call `hv_has_platform_permission`. The XPay checkout function must also follow the migrations because it calls `hv_is_active_marketplace_host`. Do not deploy `create-employee` until its legacy platform-admin gate is replaced with `company_users_manage`. The retired `paymob-homes-webhook` endpoint is replaced with a `410 PAYMOB_RETIRED` response; the two Paymob payment methods were already inactive and hidden, and no Paymob payment rows or webhook requests were found in the reviewed 24-hour window.

Company Super Admins remain restricted to their own company. Platform staff must pass the relevant database permission checks before service-role data access.

## Web/UI release

After the migrations and Edge Functions are live, merge the reviewed PR to main (existing Ucoz pages load some JavaScript from main), then publish these Ucoz page/template HTML files from the merged branch:
- `ucoz-sitepages.html` (shared template and auth script cache key)
- `index.html`
- `guest-dashboard.html`
- `stayflow-account-settings.html`
- `stayflow-calendar.html`
- `stayflow-host-dashboard.html`
- `stayflow-platform-management.html`

The merged GitHub assets served through raw.githack include `stayflow-auth.js`, `stayflow-platform-management.js`, `stayflow-platform-management.css`, `stayflow-host-dashboard.css`, and `stayflow-host-payouts.js`; do not paste those scripts/styles into Ucoz if the HTML already references them. The updated HTML files bump cache keys so browsers load the new RBAC/auth and payout code. Do not publish the Ucoz HTML before the database functions are available.

## Validation performed during preparation

- Full migration chain (company permission scope, RBAC foundation/cutover, host earnings/payouts, and host-status enforcement) executed inside a transaction; permission, company-host scope, payout-readiness, and function-grant assertions passed, then the transaction was rolled back.
- Rollback scripts were rehearsed in dependency order in rollback-only transactions: RBAC cutover after the RBAC migrations, host-status rollback after payout/host-status migrations, and payout rollback after the payout migration. Each rollback assertion passed; no production changes were committed.
- Legacy permissive RLS policies were checked after cutover. SQL/RPC authorization and the updated company-management Edge Functions use RBAC; however, `supabase/functions/create-employee/index.ts` still uses the legacy `is_platform_admin` flag for platform staff authorization and remains a release blocker. Other audited references are limited to identity/conversion-target protection and company-lease tenant policies.
- Anonymous SECURITY DEFINER access was classified: remaining public execution is limited to Homes feed/availability/branding/media helpers and tokenized direct-booking RPCs; trigger-only functions are not directly executable by anon or authenticated roles, and direct anon execution of `is_platform_admin()` is revoked.
- RBAC lifecycle exercised in a rollback-only transaction: custom role creation, permission grant, assignment, multiple-role union, custom-role deactivation/reactivation, and role revocation.
- Security checks exercised: protected permission denial, non-owner management denial, self-assignment denial, owner profile protection, immutable audit log, and cross-user company permission probe denial.
- Permission checks exercised for Platform Super Admin, Platform Admin, Marketplace Moderator and Support Agent.
- Support Agent assignment, ticket RPC access, and immediate permission removal after role revocation exercised in a rollback-only Production transaction.
- Support Inbox and booking-access audit UI are included in the Platform Management assets and pass JavaScript syntax validation.
- Existing direct legacy grants migrated into isolated per-user compatibility roles; no runtime function remains dependent on the legacy permission table.
- RLS and RPC access exercised for marketplace listings/reviews and support ticket access.
- Shared tenant guard tests: 7 cases passed in GitHub Actions.
- Platform RBAC and XPay checks passed in GitHub Actions for the latest branch commit; the Platform RBAC workflow includes syntax checks for the shared auth, Platform Management and host-payout scripts.

## Rollback

Use `supabase/rollback/ROLLBACK_platform_rbac_authorization_cutover.sql` only if the authorization cutover must be reverted.

The RBAC rollback:
- Drops only the new RBAC RLS policies.
- Restores the pre-cutover function definitions.
- Retains RBAC tables, role assignments and audit history for reconciliation.
- Does not re-enable anon execution of `is_platform_admin()`.

For a full release rollback, run the marketplace host-status rollback first, then the payout rollback, then the Platform RBAC authorization-cutover rollback. Also revert all changed Edge Function source files and all listed Ucoz page/template HTML files to their pre-release versions. Do not delete the new RBAC tables or staff audit history.

For the marketplace payout and host-status additions, the separate rollback files are:
- `supabase/rollback/ROLLBACK_marketplace_host_earnings_payouts.sql`
- `supabase/rollback/ROLLBACK_marketplace_host_status_enforcement.sql`

These rollbacks are intended only before public rollout. They preserve payout/commission audit data and do not delete payout proof objects. Once real payouts have been recorded, do not run the payout rollback without a separately reviewed financial reconciliation plan.

## Remaining platform-wide advisory work

These findings are broader than this RBAC release and are not silently mass-modified:
- 94 multiple-permissive-policy warnings.
- 21 auth RLS init-plan warnings.
- 245 unindexed foreign-key warnings.
- 49 unused-index notices.
- One extension-in-public warning.
- Leaked-password protection is currently disabled in Supabase Auth and should be enabled in Auth security settings before general public growth.
- Production currently has one pending, unpaid Homes booking linked to an active Marketplace Host, but no marketplace payment rows, host earnings or payout rows. The host payout happy path has therefore not yet been exercised against a real eligible earning. Keep payout execution unassigned until a controlled paid-booking and bank-transfer proof test is completed.

Do not bulk-remove policies or indexes without table-by-table workload and access-path validation.
