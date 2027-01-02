# Production migration history archive

Historical SQL snapshots recovered from Hostavation's Supabase Production `supabase_migrations.schema_migrations` table.

## Safety

- **Archive only. Do not execute or replay these files.**
- JSON snapshots are not Supabase CLI migrations.
- This directory is outside `supabase/migrations` intentionally.
- Archiving and repository cleanup did not modify Production schema, data, privileges, or migration history.

## Contents

- 292 Production migration records that did not match the initial exact filename-stem comparison.
- 15 JSON batches, each preserving `version`, `name`, and the complete `statements` array.
- Seven of those archived records also correspond to source files whose Production migration names contain the filename stem after an embedded timestamp. The archive is retained as a historical snapshot.

## Repository cleanup and reconciliation

- Removed the standalone expense audit grant migration because its grant is already included in the consolidated platform activity audit grants migration.
- Replaced the colliding platform activity grant filename with a unique version.
- Replaced the Homes custom listing title filename with a unique version. The RPC already exists in Production; the migration is retained for clean environment setup.
- Renamed 18 existing SQL files to use the exact migration versions recorded in Production. Together with 10 files already aligned, **28 of the 30 current files now match applied Production migration versions**.
- The two remaining files are intentionally pending in migration history: the consolidated platform activity audit grants and Homes custom listing title migration. Their effects were verified in Production, but these exact migration versions have not been recorded as applied.
- Verified there are no duplicate version prefixes in the current migration directory.

Do not replay the archived JSON or alter Production migration history as part of routine cleanup. Before applying the two pending migrations, confirm the current Production definitions and grants still match their SQL.
