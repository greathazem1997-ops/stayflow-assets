# Expenses MVP — Revised Architecture and Implementation Plans

Status: **PROPOSED — NOTHING EXECUTED.** No migration, no DDL, no file edit, no deploy.
Date: 2026-12-12. Production remains read-only.

---

## Part 0 — Corrections to the previous report

### 0.1 B2 (anon access) — corrected

The previous report classified `anon` access to the `sf_fin_*` RPCs as a confirmed exploitable read. That was wrong. `PUBLIC EXECUTE` is a **grant-surface fact**, not an exploit. The execution path was tested empirically under the `anon` role inside a rolled-back transaction:

| Layer | Observed | Consequence |
|---|---|---|
| `has_function_privilege('anon', 'sf_fin_dashboard_summary(uuid)', 'EXECUTE')` | `true` | anon **can reach** the function |
| `auth.uid()` under `anon` | `NULL` | no JWT `sub` claim |
| `SELECT role … FROM profiles WHERE id = auth.uid()` | 0 rows → `v_role IS NULL` | guard fires |
| Actual call | `ERROR P0001: Insufficient permissions to access financial data.` | **no data returned** |

**Corrected classification:**

- **PUBLIC EXECUTE exposure — CONFIRMED.** All four `sf_fin_*` and `is_platform_admin()` are executable by `anon`. This is unnecessary attack surface and should be revoked, but it is not by itself a data leak.
- **Actual anon exploitability — NOT CONFIRMED / currently blocked.** `auth.uid()` is `NULL` for anon, so `v_role IS NULL` always raises. There is no anon path to financial data through these functions today.
- **Authenticated cross-tenant exploitability — CONFIRMED (P0).** Tested: an `admin` of Lava Hotel (`0c576abc…`, company `d9e3db41…`) called `sf_fin_dashboard_summary('4c535996…')` (StayFlow Demo) and received `reservations_paid EGP 4000.00`. The role check passes, and `p_company_id` is never compared to the caller's company.

So the real defect is **authenticated cross-tenant read**, not anon read. The anon grant is a hardening item, not the vulnerability.

### 0.2 Frontend working copy — preserved

Backed up before any further work, with matching hashes:

| Artifact | Path | SHA-256 / note |
|---|---|---|
| Working copy | `backups/stayflow-financial.js.working-copy.bak` | `17f9804d…bded` (identical to worktree) |
| Diff | `backups/stayflow-financial.js.working.diff` | 89 lines, one hunk `@@ -352,6 +352,84 @@` |
| Integrity record | `backups/stayflow-financial.js.integrity.txt` | `HEAD=d482d3f…`, both hashes equal |

**What is user work vs broken duplicate code** — the entire 78-line insertion is **broken duplicate code**, not user work:

- Lines 355–417: a complete second `initTabs` body that closes `initTabs` early at line 417.
- Lines 418–431: a partial third copy of the same block.
- Lines 433–452: the **original** HEAD body, now orphaned, with a stray `}` at 452.
- The inserted code calls `loadOverview()`, `loadPayments()`, `loadExpenses()` — **none exist in HEAD** (HEAD has `loadReservationSummary`, `loadDashboardSummary`, `loadPropertyPerformance`, `loadRecentTransactions`; verified via `git show HEAD:stayflow-financial.js`).
- Line 415 calls `tabs.find(...)` on a `NodeList`, which has no `.find`.

There is no salvageable user logic in the diff. The safe repair is to restore HEAD's `initTabs` and add the Expenses tab cleanly — not to patch the duplicate.

---

## Part 1 — Expenses MVP architecture

### 1.1 Scope

In: create expense; categories; property assignment; date/amount/currency; full and partial payments; outstanding balance; list + basic filters; basic audit history.

Deferred: recurring engine, attachments/Storage, accrual allocation views, budgets/analytics, settings table, idempotency table.

Not deferred (security/correctness): tenant isolation, immutable ledger, concurrency protection, audit trail.

### 1.2 Tables — four, and why each is essential

| Table | Essential because | Could it be dropped? |
|---|---|---|
| `expense_categories` | The UI needs a company-scoped category list with a stable slug; "Other" needs a place to store a custom name/schema. | No — without it, category is free text and cannot be filtered or constrained. |
| `expenses` | The core record. | No. |
| `expense_ledger_entries` | Payments must be immutable and reversible without editing rows; outstanding balance is derived from it. | No — storing `amount_paid` on `expenses` would make reversal/refund unauditable and racy. |
| `expense_audit_log` | Required for security review and "basic audit history" in scope. | No — but it can be minimal (action + changes + actor). |

**Deferred tables and why they are not needed for MVP:**

- `expense_settings` — defaults can be constants in the RPC for MVP (`allow_overpayment = false`, `default_currency = 'EGP'`). Add when a company needs to change them.
- `expense_idempotency_keys` — MVP writes are user-initiated single clicks; the ledger's own constraints prevent double-posting of the same reversal. Add when a retry-prone client (mobile/offline) exists.
- `expense_recurring_rules` — deferred feature.
- `expense_attachments` — deferred feature (no Storage bucket in MVP).
- `currency_metadata` — MVP can validate `^[A-Z]{3}$` and display 2 decimals; add the table when a 0/3/4-decimal currency is actually used.

### 1.3 Category model — `apartment_rent` and `other`

`expense_categories` columns: `id`, `company_id` (FK → `companies(id)` `ON DELETE RESTRICT`), `name`, `slug`, `label_en`, `label_ar`, `is_system`, `is_active`, `sort_order`, timestamps. Unique `(company_id, slug)`.

**Seeded defaults for every active company:**

| slug | label_en | label_ar | property required? |
|---|---|---|---|
| `apartment_rent` | Apartment Rent | إيجار شقة | **yes** |
| `maintenance` | Maintenance | صيانة | no |
| `utilities` | Utilities | مرافق | no |
| `supplies` | Supplies | مستلزمات | no |
| `marketing` | Marketing | تسويق | no |
| `other` | Other | أخرى | no |

**`apartment_rent` is distinct from rental income.** It records money the company *pays out* (e.g. rent owed to a landlord for a managed unit), not money collected from guests. It is an expense category only; it never touches `reservations` or `rent_payments`. It is selectable in the Expenses form and, because it is property-specific, requires `expenses.property_id` to be set.

**`other` custom naming.** `expenses.custom_category_name text NULL` stores the user-typed name when `category_id` points at the `other` category. Enforced by a CHECK:

```sql
CHECK (
  (category_id = (SELECT id FROM expense_categories WHERE slug = 'other' AND company_id = expenses.company_id)
     AND custom_category_name IS NOT NULL AND length(btrim(custom_category_name)) BETWEEN 1 AND 100)
  OR
  (category_id <> (SELECT id FROM expense_categories WHERE slug = 'other' AND company_id = expenses.company_id)
     AND custom_category_name IS NULL)
)
```

Because a CHECK cannot contain a subquery, this is implemented as a `BEFORE INSERT OR UPDATE` trigger `sf_exp_validate_custom_category()` instead. The trigger resolves the `other` category id for the row's company and enforces the same rule.

### 1.4 Tenant isolation — every relationship proven

The rule: a row must be unable to reference a property, category, or expense from another company. Enforced by **composite FKs**, not application code.

**Precedent in the live DB (verified):** the house already does exactly this — `employees_company_id_id_unique` on `(company_id, id)`, `employee_departments_company_id_id_unique`, `employee_job_titles_company_id_id_unique`, `notifications_id_company_unique` on `(id, company_id)`, with composite FKs such as `FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id)`. So this is the established pattern, not an invention.

**Required supporting unique indexes (new, additive):**

```sql
CREATE UNIQUE INDEX properties_id_company_uidx
  ON public.properties (id, company_id);          -- properties_pkey is (id) only; verified absent

CREATE UNIQUE INDEX expense_categories_id_company_uidx
  ON public.expense_categories (id, company_id);  -- new table, created with it

CREATE UNIQUE INDEX expenses_id_company_uidx
  ON public.expenses (id, company_id);            -- new table, created with it
```

**Relationships and the proof each cannot cross companies:**

| Child column | FK | Why cross-company is impossible |
|---|---|---|
| `expense_categories.company_id` | → `companies(id)` `RESTRICT` | Direct company anchor. |
| `expenses.company_id` | → `companies(id)` `RESTRICT` | Direct company anchor. |
| `expenses.(property_id, company_id)` | → `properties(id, company_id)` `RESTRICT` (MATCH SIMPLE) | The referenced pair must exist, so a property from another company cannot be paired with this `company_id`. `property_id` nullable for company-wide expenses; when NULL the composite FK is not enforced. |
| `expenses.(category_id, company_id)` | → `expense_categories(id, company_id)` `RESTRICT` | Same mechanism. |
| `expense_ledger_entries.(expense_id, company_id)` | → `expenses(id, company_id)` `RESTRICT` | A ledger row cannot attach to another company's expense. |
| `expense_audit_log.(expense_id, company_id)` | → `expenses(id, company_id)` `RESTRICT` | Same. |
| `*.created_by` / `performed_by` | → `profiles(id)` `SET NULL` | Actor identity; not a tenant boundary. |

**RLS (defense in depth, not the primary control):** every new table has `SELECT` for company members via `sf_exp_current_company_id()`; **no INSERT/UPDATE/DELETE policies** — all writes go through `SECURITY DEFINER` RPCs. `sf_exp_current_company_id()` returns `NULL` for platform admins and inactive users, so they match no row.

**Every write RPC validates, in order:** (1) caller has an active profile (`is_active = true`); (2) caller's `company_id` equals the target row's `company_id`; (3) the action is permitted for the caller's role per the authorization matrix. A failure at any step raises `SF001`-class SQLSTATE and writes nothing.

**Verified facts this rests on:** `properties.company_id` is nullable but 0 of 21 rows are NULL; `properties` has no `(id, company_id)` unique index today; no `expense_*` object exists.

### 1.5 Ledger model

`expense_ledger_entries` columns: `id`, `company_id`, `expense_id`, `entry_type`, `amount numeric(20,4)`, `currency`, `entry_date`, `payment_method`, `reference_number`, `reverses_entry_id`, `adjustment_direction`, `reason`, `notes`, `created_by`, `created_at`.

**Constraints:**

```sql
CHECK (entry_type IN ('payment','reversal','refund','adjustment'))
CHECK (amount > 0)
CHECK (currency ~ '^[A-Z]{3}$')
CHECK (
  (entry_type = 'adjustment' AND adjustment_direction IN ('debit','credit'))
  OR
  (entry_type <> 'adjustment' AND adjustment_direction IS NULL)
)
CHECK (
  (entry_type = 'reversal' AND reverses_entry_id IS NOT NULL)
  OR
  (entry_type <> 'reversal' AND reverses_entry_id IS NULL)
)
```

**Partial unique index:** `CREATE UNIQUE INDEX ... ON expense_ledger_entries(reverses_entry_id) WHERE reverses_entry_id IS NOT NULL;` — an entry can be reversed at most once.

**Semantics:**

| `entry_type` | Meaning | Sign in balance | Requires |
|---|---|---|---|
| `payment` | Money paid toward the expense | `+amount` | — |
| `reversal` | Undoes one specific prior entry, in full | `−amount` | `reverses_entry_id` |
| `refund` | Money returned to the payer | `−amount` | — |
| `adjustment` | Manual correction, either direction | `+amount` (debit) / `−amount` (credit) | `adjustment_direction` |

**Balance formula — single source of truth:**

```sql
paid_net(expense) =
    SUM(amount) FILTER (WHERE entry_type = 'payment')
  + SUM(amount) FILTER (WHERE entry_type = 'adjustment' AND adjustment_direction = 'debit')
  - SUM(amount) FILTER (WHERE entry_type = 'adjustment' AND adjustment_direction = 'credit')
  - SUM(amount) FILTER (WHERE entry_type = 'reversal')
  - SUM(amount) FILTER (WHERE entry_type = 'refund')
```

**Worked examples (all consistent with the formula):**

| # | type | amount | direction | reverses | paid_net after |
|---|---|---|---|---|---|
| 1 | payment | 400.00 | — | — | 400.00 |
| 2 | payment | 600.00 | — | — | 1000.00 |
| 3 | reversal | 600.00 | — | #2 | 400.00 |
| 4 | payment | 550.00 | — | — | 950.00 |
| 5 | adjustment | 15.00 | credit | — | 935.00 |
| 6 | refund | 35.00 | — | — | 900.00 |

**Invalid operations, rejected at the storage layer:**

- Reversing #2 a second time → `23505` on the partial unique index.
- A `reversal` with `reverses_entry_id = NULL` → CHECK violation.
- A `payment` with `adjustment_direction` set → CHECK violation.
- An `adjustment` with `adjustment_direction = NULL` → CHECK violation.
- Any UPDATE or DELETE on a ledger row → immutability trigger raises, matching `prevent_deposit_transaction_changes()`.

### 1.6 Concurrency

- Ledger inserts are append-only; the partial unique index on `reverses_entry_id` makes double-reversal a storage-level impossibility.
- Balance is computed by aggregate, never stored, so there is no counter to race.
- `expenses.status` is derived in the same transaction that inserts the ledger row, under `SELECT … FOR UPDATE` on the expense row.

### 1.7 Frontend

- `index.html`: add a 4th tab button (`data-tab="expenses"`, `aria-controls="sf-fin-panel-expenses"`) and a `sf-fin-panel-expenses` panel; add `stayflow-expenses.js` / `.css`.
- `stayflow-financial.js`: restore HEAD's `initTabs` (pure panel switcher — it does **not** load data; `init()` calls `loadAllData()` once). Add the Expenses tab to the existing switcher without duplicating the function.
- New `stayflow-expenses.js`: RPC-backed list/create/pay. Replace the in-memory prototype.
- Existing three tabs untouched.

---

## Part 2 — Plan A: Expenses MVP implementation

**A0. Pre-flight (read-only, Staging).** Confirm no `expense_*`/`sf_exp_*`; confirm `properties` lacks `(id, company_id)` unique index; snapshot grants.

**A1. Supporting indexes.** `properties_id_company_uidx` (only change to an existing table).

**A2. Tables, in dependency order.**
1. `expense_categories` (+ `expense_categories_id_company_uidx`).
2. `expenses` (+ `expenses_id_company_uidx`; composite FKs to properties and categories; `custom_category_name text NULL`).
3. `expense_ledger_entries` (composite FK to expenses; `adjustment_direction`; partial unique on `reverses_entry_id`).
4. `expense_audit_log` (composite FK to expenses).

**A3. Functions and triggers.** `sf_exp_current_company_id()`, `sf_exp_authorize(company_id, action)`, `sf_exp_validate_custom_category()`, ledger immutability trigger, audit trigger, and the MVP RPCs: `sf_exp_create_expense`, `sf_exp_record_ledger_entry`, `sf_exp_reverse_entry`, `sf_exp_cancel_expense`, `sf_exp_void_expense`, `sf_exp_get_expenses`, `sf_exp_get_categories`, `sf_exp_create_category`.

**A4. RLS.** Enable on all four; `SELECT` policies only; no write policies.

**A5. Grants.** `REVOKE EXECUTE … FROM PUBLIC, anon` then `GRANT EXECUTE … TO authenticated` on each `sf_exp_*`. No global GRANT/REVOKE.

**A6. Seed.** Default categories per active company: `apartment_rent`, `maintenance`, `utilities`, `supplies`, `marketing`, `other`. The `apartment_rent` category is seeded with display label `Apartment Rent` / `إيجار شقة`. It is the only category that can be linked to a specific property via the `expenses.property_id` FK. When creating an expense with `apartment_rent`, the `property_id` must be provided; for other categories, `property_id` is optional (NULL for company-wide expenses). The `other` category has no predefined name; if selected, the expense must provide a `custom_category_name` (nullable text, required only when `category_id` points to the `other` category).

**A7. Cancellation rules.**
- **Draft expense:** user can cancel via UI; RPC `sf_exp_cancel_expense(expense_id)` sets `deleted_at = now()` and `status = 'cancelled'`. No ledger rows exist yet.
- **Approved expense with no ledger entries:** same as draft — soft delete only. No financial history to erase.
- **Expense with ledger entries:** cancellation is **not allowed**. It must be voided via `sf_exp_void_expense(expense_id)`, which requires every live ledger entry to be reversed first (`paid_net = 0`), then sets `deleted_at = now()` and `status = 'voided'`.
- **Never:** DELETE on `expenses`, or any operation that erases existing ledger rows. Financial history is immutable.

**A8. Frontend.** Restore HEAD `initTabs`; add tab + panel; wire `stayflow-expenses.js`; verify in browser preview.

**A9. Tests.**
- **Category seeding:** `apartment_rent` exists for every active company with label `Apartment Rent` / `إيجار شقة`; `other` exists.
- **Apartment Rent availability:** it is selectable in the form and requires a `property_id`; creating it without one is rejected.
- **Other custom naming:** `category_id = other` with `custom_category_name` stores it; without it is rejected; a non-`other` category with `custom_category_name` set is rejected.
- **Adjustment debit/credit:** `debit` increases `paid_net`, `credit` decreases it; `adjustment_direction` is NULL for payment/reversal/refund and NOT NULL for adjustment.
- **Cross-company references:** `property_id` from another company fails the composite FK; `category_id` from another company fails the composite FK.
- **Cancellation:** draft cancel (soft delete); approved-without-ledger cancel; void workflow (reverse all, then void); cancel/void of an already-voided expense rejected; cancel of an expense with live ledger entries rejected.
- **Ledger immutability:** UPDATE and DELETE on `expense_ledger_entries` both raise.
- **Regression:** existing three tabs unchanged; existing RPCs unchanged.

**A10. Rollback.** Revoke `sf_exp_*`; rename `expense_*` tables; drop only on explicit instruction. No `CASCADE` on financial tables.

**Explicitly NOT in Plan A:** recurring, Storage/attachments, settings, idempotency, currency_metadata, cron job.

---

## Part 3 — Plan B: existing financial RPC security remediation (separate)

**Affected:** `sf_fin_dashboard_summary`, `sf_fin_property_performance`, `sf_fin_recent_transactions`, `sf_fin_reservation_totals`.

**B1. Required company-membership check** (added to each body, after the existing role check):

```sql
SELECT p.company_id INTO v_caller_company
  FROM public.profiles p
 WHERE p.id = auth.uid() AND p.is_active = true;

IF v_caller_company IS NULL THEN
  RAISE EXCEPTION 'Insufficient permissions to access financial data.';
END IF;

IF p_company_id IS DISTINCT FROM v_caller_company THEN
  RAISE EXCEPTION 'Insufficient permissions to access financial data.';
END IF;
```

Then the existing `WHERE company_id = p_company_id` becomes `WHERE company_id = v_caller_company` (or keep `p_company_id` after the equality check — either is safe once the check exists).

**B2. Active-profile validation.** Covered by `p.is_active = true` above; an inactive user gets `NULL` and is rejected.

**B3. Platform admin.** Current design gives platform admins **no** cross-company financial read (they are not special-cased). Keep that: the membership check rejects them for any company other than their own profile's company. If the business later wants platform-admin read, that is a separate, explicit decision — not part of this fix.

**B4. Super admin.** `is_super_admin()` already restricts to the caller's own company, so it needs no change; the membership check is the authoritative gate.

**B5. Grants/revokes.**

```sql
REVOKE EXECUTE ON FUNCTION public.sf_fin_dashboard_summary(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.sf_fin_property_performance(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.sf_fin_recent_transactions(uuid, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.sf_fin_reservation_totals(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sf_fin_dashboard_summary(uuid) TO authenticated;
-- … one GRANT per function
```

Also revoke `anon` on `is_platform_admin()` (hardening; it is not a data path but has no reason to be anon-callable).

**B6. Regression tests.** For each function: owner/admin of A reads A (success); same user reads B (failure); employee reads A (failure, unchanged); platform admin reads A (failure); anon (failure); the three existing tabs still render.

**B7. Sequencing.** Plan B is independent of Plan A and must be approved and applied separately. It is **not** bundled into the Expenses migration.

---

## Part 4 — Blockers (stop before implementation)

1. **Staging not configured.** No Staging project exists in this session; I will not point Staging at Production credentials. Plan A and Plan B cannot be applied or tested until a real Staging project is provisioned.
2. **Frontend working copy is broken.** Must be restored to HEAD before tab work; backup is preserved at `backups/`.
3. **Approval.** Plan A and Plan B each need explicit approval, separately.
4. **Q1–Q6 business decisions** from REV2 §18 still open (delete/super, recurring auto-approval, multi-period view, skip semantics, cash-basis definition, composite-FK vs trigger). For MVP, Q1 is resolved by choosing the composite FK + index (house precedent); the rest are deferred with the features they belong to.

**Nothing has been executed. Awaiting explicit approval and a Staging project.**
