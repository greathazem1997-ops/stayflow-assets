# Production migration history archive

This directory contains historical snapshots recovered from Hostavation's Supabase Production project, from `supabase_migrations.schema_migrations`.

## Safety

- **Archive only. Do not execute or replay these files.**
- Files are JSON snapshots, not Supabase CLI migration files.
- This directory is intentionally outside `supabase/migrations`.
- No Production schema, data, privileges, or migration history were changed by this archival operation.
- SQL statements are preserved as recorded by Production for audit and recovery reference.

## Contents

- 292 migration records whose names did not exactly match the SQL filename stem at the time of the initial archive.
- 15 JSON batch files (`batch-01.json` through `batch-15.json`).
- Each record contains the Production migration `version`, `name`, and complete `statements` array.

## Reconciliation notes

At the time of the initial archive:
- Production migration history contained 313 records.
- All 313 records had a non-empty SQL statements array.
- The repository migration directory contained 31 SQL files.
- 21 filenames matched a Production migration name exactly after removing the timestamp prefix.
- 7 additional files used a filename stem that appears inside a timestamp-prefixed Production migration name (including XPay, Individual SaaS, and Platform Staff migrations). These are applied history, not missing migrations.
- 3 files needed separate reconciliation: two overlapping service-role grant files and the Homes custom listing title RPC.

## Cleanup performed on the main branch

- Removed the standalone expense audit grant file because its grant is already included in the consolidated platform activity audit grants file.
- Replaced the colliding platform activity grant filename with a unique migration version.
- Replaced the Homes custom listing title filename with a unique migration version. The RPC was already present in Production; the file is retained as an idempotent migration for clean environment setup.
- Renamed the two maintenance/purchasing migrations to their exact applied Production versions, resolving their shared short `20261221` prefix.
- Verified that the current `supabase/migrations` directory has no duplicate filename version prefixes.

The remaining files were retained because they represent distinct features, applied Production history, or necessary setup. A name/version mismatch alone is not evidence that a migration is unnecessary. Do not delete or replay remaining migrations without comparing SQL contents and live database effects.
