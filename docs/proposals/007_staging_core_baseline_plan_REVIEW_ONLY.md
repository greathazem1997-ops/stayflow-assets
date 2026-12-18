# StayFlow Staging Core Baseline — Review Only

**Status:** Inventory and rebuild plan only. Not executable SQL.  
**Target:** `stayflow-staging` (`luggysfbdbsnadnskcrn`)  
**Production reference:** `stayflow` (`lgqqdtbctaabhvokztmh`) — read-only inspection only.  
**Cost constraint:** No paid branches, add-ons, or new projects.

## 1. Current Staging state

The legacy application objects in the Staging `public` schema were removed with the user's approval. The old 16 migration-history records were also removed with the user's approval. Auth and Storage were intentionally preserved.

Staging is therefore a clean target, not a usable SaaS Core database yet.

## 2. Verified Production reference inventory

Read-only metadata queries on Production returned:

| Object | Count |
|---|---:|
| Public base tables | 84 |
| Public routines | 278 |
| Public RLS policies | 139 |
| Public triggers | 67 |

These counts are an inventory, not a schema dump. They do not include a complete definition of columns, constraints, indexes, grants, extensions, policies, trigger bodies, function bodies, storage policies, or auth configuration.

## 3. Repository migration audit

The repository currently contains incremental migrations only; it does not contain a complete canonical bootstrap migration capable of recreating the current Production Core schema from an empty database.

The current `supabase/migrations` directory includes these recent incremental migrations:

- `20261214120000_housekeeping_financial_integration.sql`
- `20261214170000_housekeeping_zero_cost_closure.sql`
- `20261217130000_employee_departments_dropdown.sql`
- `20261217131500_seed_default_employee_departments.sql`
- `20261217132500_grant_expense_audit_log_select_service_role.sql`
- `20261217133000_employee_department_audit_logs.sql`
- `20261217133000_grant_platform_activity_audit_select_service_role.sql`
- `20261217140000_grant_employee_departments_select.sql`
- `20261217141000_grant_employee_departments_select_service_role.sql`

These files depend on pre-existing Core tables and functions. They must not be replayed against an empty database before their dependencies exist.

## 4. Required rebuild approach

1. Capture a complete, versioned schema snapshot from Production using a supported schema-only export path. Do not copy production rows or secrets.
2. Reconcile that snapshot with the repository's migration history and the current production state.
3. Split the Core baseline into ordered, reviewable migrations:
   - extensions and schemas;
   - foundational identity/company/permission tables;
   - HR and property foundations;
   - operational SaaS tables;
   - functions, triggers, indexes, constraints;
   - RLS policies and explicit grants;
   - safe reference-data seeds only.
4. Add the Marketplace Host Authorization migration only after Core dependencies are restored and verified.
5. Apply the reviewed baseline to Staging only, then run schema parity checks and negative authorization tests.
6. Keep Production untouched until a separate explicit approval.

## 5. Host Authorization dependencies to preserve

The Host Authorization implementation must integrate with existing Production structures rather than creating a parallel system:

- `profiles`, `companies`
- `permission_catalog`, `company_user_permissions`
- `employees`, `employee_employment_records`, `employee_departments`
- `properties`, `property_media`, and existing property detail tables

The implementation must preserve the approved requirements in proposal 006, including the explicit `marketplace.publish` permission, active HR employment in Reservations, active property assignment, and Active property status.

Do not weaken `stayflow-auth.js` or existing SaaS RLS. Individual Hosts must remain independent of SaaS `company_id`.

## 6. Safety gates

- No Production DDL/DML, grants, policy changes, or function replacements.
- No Staging DDL until the complete baseline is reviewed and approved.
- No production data copy, auth-user copy, secrets, or storage object copy.
- Do not infer missing schema from table names or partial metadata.
- If a supported schema-only export cannot be obtained, stop and report the exact limitation rather than hand-authoring an incomplete 84-table baseline.

## 7. Current blocker

The connected Supabase actions expose table metadata and SQL execution but do not expose a schema-only dump/export action. The GitHub repository also lacks the canonical bootstrap migration. A complete baseline therefore requires a trustworthy schema-only export from the Supabase project (or an equivalent complete DDL source) before implementation can be safely generated.

**No executable baseline has been created or applied.**
