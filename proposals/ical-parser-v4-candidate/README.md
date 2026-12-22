# iCal Parser v4 candidate — review only

- Source baseline: Supabase Production Edge Function `stayflow-ical-auto-sync`, version 3, retrieved 2026-12-22.
- Candidate branch: `review/ical-parser-v4-candidate-20261222`.
- Candidate file: `index.ts` (complete Edge Function source snapshot).
- Scope: parser-only replacement. The sync orchestration, authorization, URL allow-list, database writes, logging, and cron behavior are copied unchanged from the Production snapshot.
- Parser changes carried from the isolated advanced test snapshot:
  1. Apply `RECURRENCE-ID;RANGE=THISANDFUTURE` date shifts to the targeted and later recurrence instances.
  2. Do not create a standalone reservation from an orphan `RECURRENCE-ID` without a master VEVENT.
  3. Retain the already tested handling for override-before-master ordering and missing override DTEND duration fallback.

## Validation status

The isolated parser snapshot passed five targeted advanced tests. This candidate has **not yet** been run through an integration test suite, has not been deployed, and is not approved for Production.

## Known limitations to test before deployment

- `RANGE=THISANDFUTURE` semantics involving duration changes, cancellation, and multiple range overrides.
- TZID and EXDATE behavior around DST transitions and mixed DATE / DATE-TIME values.
- RECURRENCE-ID matching when DTSTART/RECURRENCE-ID use differing timezone representations.
- Multiple RRULE/EXDATE values, RDATE, floating times, and unsupported recurrence constructs.
- End-to-end idempotency against existing imported reservations.

No Production resources were changed by creating this candidate.


## Test harness

The parser has been extracted to `parser.ts` and the Edge Function entrypoint imports that exact module. GitHub Actions runs the advanced regression tests directly against `parser.ts` on this review branch.
