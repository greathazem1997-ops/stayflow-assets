# Property Access Assignment — Architecture Review (REVIEW ONLY)

**Status:** Design proposal only. No database, application, or production changes have been made.
**Target:** StayFlow Production schema review, project `lgqqdtbctaabhvokztmh`.
**Decision confirmed:** Property assignment is a general StayFlow access boundary, separate from the additional `Publish to Homes` permission.

## 1. Current verified behavior

- `properties` and its detail/location/media/amenity/bed tables use company-scoped RLS; they do not currently restrict rows to assigned employees.
- `reservations` uses company membership RLS. Reservation child tables include payment transactions, security deposits, deposit transactions and extensions; several child policies validate company/reservation consistency but do not independently check employee-to-property assignment.
- `maintenance_requests` has manager, Maintenance-department, and assigned-technician access logic. Its activity/photos inherit access through the request. This existing behavior must be preserved where it is stricter than property assignment.
- `tasks` allows managers and the assigned user; comments and housekeeping task records inherit task-level access. Property assignment must not accidentally broaden this.
- SECURITY DEFINER RPCs exist for reservation creation/check-in/extension, property status changes, maintenance/housekeeping closure, expense operations, financial performance and occupancy recalculation. Each relevant RPC must validate the target property's company and access where the caller is an employee; relying on table RLS is insufficient for SECURITY DEFINER code.

## 2. Proposed access model

Create a central mapping table `property_employee_access`:
- `id` UUID primary key.
- `company_id` UUID not null.
- `property_id` UUID not null.
- `user_id` UUID not null (references authenticated `profiles.id`, not HR-only `employees` rows).
- `granted_by` UUID not null.
- `created_at`, `revoked_at`.
- Unique active assignment per company/property/user (implementation may use a partial unique index).
- Composite integrity checks/FKs must ensure property and profile belong to the same company.
- Revocation should be auditable; prefer soft-revoke plus immutable assignment audit history rather than silently deleting history.

Access helper (SECURITY DEFINER, fixed safe search_path, default-deny):
- Return true for active company Owner/Admin (and explicitly authorized platform/super-admin paths only where existing policy already permits them).
- Return true for an active employee only when an active mapping exists for that employee and exact property in their company.
- Return false for inactive profile, inactive company, cross-company property, missing property, or no assignment.
- Do not infer access from department or task assignment.

## 3. Authorization rules

1. Owner/Admin retain company-wide access and manage assignments.
2. Employees access only explicitly assigned properties for general property-scoped modules.
3. Employee task assignment remains an additional task-specific gate; property assignment alone must not grant access to another employee's task.
4. Maintenance access remains constrained by existing Maintenance department / assigned-request / maintenance-specific permissions. Property assignment is necessary, not sufficient.
5. Reservations employees need assigned property access plus the existing reservation action permissions. A reservation belonging to an unassigned property must not be readable or mutable.
6. Child records (reservation payments/deposits/extensions, task comments/photos/activity, maintenance activity/photos) must be checked through their parent reservation/task/request and the parent's property.
7. Financial and lease operations must retain existing finance-role / finance-permission rules. Property assignment must not itself grant access to financial records, payouts, or company-wide reports.
8. `Publish to Homes` remains a separate permission. For an Employee, publishing requires all of: active profile, active company, Reservations department, explicit `marketplace.publish` permission, eligible property access, property status Active, and all existing listing moderation rules. Owner/Admin follow the previously approved publishing rule.
9. System/service-role jobs, calendar sync, webhooks, notifications and internal triggers must continue to operate without being incorrectly blocked by end-user assignment checks. User-facing RPC calls must still enforce the caller.
10. Existing company tenant boundaries and ADR-001 authorization layers remain mandatory.

## 4. Property-linked table inventory found in Production

The schema contains a `property_id` column in:
`calendar_connections`, `calendar_sync_logs`, `company_lease_contracts`, `expenses`, `long_term_contracts`, `maintenance_requests`, `property_amenities`, `property_beds`, `property_details`, `property_locations`, `property_media`, `property_status_audit_logs`, `reservation_channel_links`, `reservations`, `subscription_items`, `tasks`.

Not every table should receive the same employee policy. In particular, finance/lease/subscription records and integration/system records require separate classification and must not inherit access merely because they reference a property.

## 5. Required implementation sequence

1. Add mapping table, same-company constraints, indexes, audit trail, and narrowly scoped manager-only assignment RPC.
2. Add a safe `user_can_access_property(company_id, property_id)` helper and test it against active/inactive users, companies, managers, cross-company IDs and missing assignments.
3. Update base property tables and property-linked read/write policies in a staged manner. Avoid adding a permissive policy alongside existing company-wide policies: PostgreSQL permissive policies OR together.
4. Update reservation parent and child policies together.
5. Preserve maintenance/task-specific restrictions and add property checks as an additional condition.
6. Review each SECURITY DEFINER function individually and add authorization before reads/writes. Do not blanket-edit functions or system triggers.
7. Update Employees UI with Manage Properties, assignment list, bulk selection, save/revoke, and clear manager-only visibility.
8. Update module queries and selectors so employees see only permitted units; UI filtering is not a security boundary.
9. Test using at least: Owner, Admin, assigned employee, unassigned employee, Maintenance employee assigned/unassigned to request, Reservations employee with/without Homes permission, inactive employee, cross-company user, and service-role/system execution.
10. Only after staging validation and explicit approval, prepare production migration and deployment plan.

## 6. Open implementation safeguards

- Existing employee HR rows are not necessarily login accounts. Assign only authenticated `profiles.id`.
- Do not auto-assign every current employee to every property unless the owner explicitly chooses a migration/backfill policy. A restrictive rollout could otherwise hide existing data from employees.
- Before enforcing the new boundary, decide and test the initial assignment/backfill strategy per company.
- No schema changes, policy changes, app changes, or production writes are authorized by this review document.
