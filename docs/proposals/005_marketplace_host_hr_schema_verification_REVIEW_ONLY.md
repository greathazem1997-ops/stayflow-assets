# Marketplace Host Authorization — HR Schema Verification Addendum

**Date:** 2026-12-18  
**Status:** REVIEW ONLY — NO PRODUCTION CHANGES

## Confirmed employee-to-department relationship

Read-only inspection of Production confirms the following relationship chain:

- `profiles.id` is the authenticated SaaS user identity.
- `employees.profile_id` links an HR employee record to `profiles.id`.
- `employee_employment_records.employee_id` links the employment record to `employees.id`, constrained together with `company_id`.
- `employee_employment_records.department_id` links to `employee_departments.id`, constrained together with `company_id`.
- `employee_departments` contains active, company-specific rows named `Reservations`.

Therefore the correct employee eligibility join is:

1. `profiles.id = auth.uid()`
2. `employees.profile_id = profiles.id`
3. `employee_employment_records.employee_id = employees.id`
4. `employee_employment_records.department_id = employee_departments.id`
5. Match `company_id` at every company-scoped join and require the Reservations department to be active.

## Important Production data limitation

At the time of inspection:

- `employees` contains 0 rows.
- `employee_employment_records` contains 0 rows.
- `permission_catalog` contains no Marketplace permission and no `marketplace.publish` entry.

The schema relationship is present, but current Production data cannot validate actual HR status values or operational behavior. Before implementation, test the HR workflow with representative data in a safe non-production environment. Eligibility should require active `profiles`, `employees`, `employee_employment_records`, company, Reservations department, explicit Marketplace permission, active property assignment, and Active property.

## Correction to proposed property assignment constraints

Production currently has only primary key `properties(id)` and `profiles(id)`; neither table has a unique constraint on `(id, company_id)`.

The assignment proposal must therefore use simple foreign keys to `properties(id)`, `profiles(id)`, and `companies(id)`, then validate that the property and profile belong to the supplied company through a database trigger or tightly scoped server-side RPC. Do not add composite foreign keys to non-unique column pairs.

## Non-actions

This is a schema-review addendum only. No table, permission, policy, function, trigger, or data was created or changed in Production.
