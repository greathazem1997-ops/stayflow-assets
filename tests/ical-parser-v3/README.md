# Temporary iCal Parser v3 Tests

This directory contains a test-only copy of the deployed Supabase Edge Function v3 parser and isolated recurrence tests. It does not connect to Supabase or mutate reservations.

The runner uses Deno with type-check skipped to exercise the exact parser runtime behavior from the deployed source.

Run attempt after adjusting Deno package namespace import.
