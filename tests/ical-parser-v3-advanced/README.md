# Temporary iCal Parser v3 Advanced Tests

This branch-only suite extracts the parser section from the currently deployed
Production Edge Function version 3. It does not modify or deploy Production.

The cases cover:
- TZID daily recurrence across a daylight-saving transition
- TZID EXDATE handling
- RECURRENCE-ID RANGE=THISANDFUTURE behavior
- Override ordering when an override appears before its master
- Orphan override rejection

The suite intentionally includes standards-edge regression cases. Failures identify
unsupported or unsafe behavior; passing tests do not establish full RFC 5545 compliance.

Run:
```sh
deno test --no-check --allow-net tests/ical-parser-v3-advanced/parser_test.ts
```

Harness note: the extracted parser snapshot includes MAX_EVENTS from the deployed function.

Diagnostic run.
