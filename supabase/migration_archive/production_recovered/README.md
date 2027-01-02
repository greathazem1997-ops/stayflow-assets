# Production migration history archive

This directory contains historical snapshots recovered from the Hostavation Supabase Production project's `supabase_migrations.schema_migrations` table.

## Safety

- **Archive only. Do not execute or replay these files.**
- Files are JSON snapshots, not Supabase CLI migration files.
- This directory is intentionally outside `supabase/migrations`.
- No Production schema, data, privileges, or migration history were changed by this archival operation.
- The SQL statements are preserved as recorded by Production for audit and recovery reference.

## Contents

- 292 migration records whose database migration names do not exactly match a SQL filename currently present in `supabase/migrations`.
- 15 JSON batch files (`batch-01.json` through `batch-15.json`).
- Each record contains the Production migration `version`, `name`, and complete `statements` array.

## Reconciliation notes

At the time of archival:
- Production migration history contained 313 records.
- All 313 records had a non-empty SQL statements array.
- The current repository migration directory contained 31 SQL files.
- 21 repository filenames matched a Production migration name exactly after removing the timestamp prefix.
- 10 repository filenames did not have an exact migration-name match. These require separate content/version reconciliation; they were not deleted or modified.
- Two current SQL files share the version prefix `20261217133000`, which is a Supabase CLI version collision and must be resolved before relying on a CLI migration run.

An exact name mismatch does not prove a migration is unapplied or unnecessary. Compare SQL contents and Production effects before any cleanup or replay.
