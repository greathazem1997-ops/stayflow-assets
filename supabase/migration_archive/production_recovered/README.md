# Production migration history archive

Historical SQL snapshots recovered from Hostavation's Supabase Production `supabase_migrations.schema_migrations` table.

## Safety

- **Archive only. Do not execute or replay these files.**
- JSON snapshots are not Supabase CLI migrations.
- This directory is outside `supabase/migrations` intentionally.
- Archiving and repository cleanup did not modify Production application data. The only Production changes were two idempotent migration applications described below.

## Contents

- 292 Production migration records that did not match the initial exact filename-stem comparison.
- 15 JSON batches, each preserving `version`, `name`, and the complete `statements` array.

## Repository cleanup and reconciliation

- Removed the standalone expense audit grant migration because its grant is already included in the consolidated platform activity audit grants migration.
- Removed duplicate/colliding migration filenames and aligned all retained source files with the versions recorded in Production.
- Renamed 18 existing SQL files to match their exact applied Production migration versions.
- Applied and recorded the consolidated platform activity audit grants migration. The grants were already present; the statements are idempotent.
- Before applying the Homes custom listing title migration, compared its source with the live Production function. The archived source was missing the existing `sf_company_saas_access_enabled` authorization guard. Rebuilt the migration from the current Production function definition, preserving that guard, empty search_path, and restricted EXECUTE grants, then applied it.
- Final verification: **30 SQL files, 30 exact Production version matches, zero pending files, zero duplicate version prefixes**.

No archived JSON files were replayed. Do not execute them as migrations.
