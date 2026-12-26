# XPay integration (Hostavation)

Production rollout completed on 2026-12-26. The database migrations and Edge Functions are deployed, and the application assets are merged to `main`. Customer payments remain disabled pending XPay Test Mode end-to-end validation.

## Components
- `supabase/migrations/20261226130859_xpay_checkout_foundation.sql`: private-by-RLS checkout/session ledger and webhook event ledger; seeds an inactive XPay payment method; adds an atomic webhook-event claim RPC. The Homes booking FK is added only when public.booking_core exists, so a stripped Staging baseline is not given a fabricated booking table.
- `supabase/functions/xpay-create-checkout/index.ts`: authenticated checkout session creation for SaaS and Homes.
- `supabase/functions/xpay-webhook/index.ts`: raw-body HMAC-SHA256 signature verification, 5-minute replay window, atomic event claiming and deduplication, amount/currency/metadata checks, and server-side confirmation.
- `supabase/config.toml`: requires JWT for `xpay-create-checkout` and disables JWT verification only for the signed XPay webhook.
- `supabase/functions/_shared/xpay-signature.ts` plus `xpay-signature.test.ts`: reusable signature verification and Deno tests.
- `hostavation-xpay.js`: shared browser helper for SaaS subscriptions and Homes booking creation/checkout.
- `stayflow-billing.js/html/css`: Billing page includes Individual SaaS subscription selection, property-capacity selection, live price/VAT summary, pending invoice payment, and responsive Hostavation styling.
- `supabase/migrations/20261226130904_individual_saas_self_serve_pricing.sql`: Individual plan tiers/prices, approved-host Personal Billing Account provisioning, and capacity-aware subscription checkout.
- `supabase/migrations/20261226130909_individual_saas_capacity_payment_confirmation.sql`: activates a paid Personal subscription even when the host has not added properties yet; company subscription confirmation retains its existing exact-property-count and subscription-item behavior.

## Individual SaaS pricing

The Individual catalog is priced per property for the selected billing period. Annual base rates are 2,500 EGP (1 property), 2,250 EGP (2–3), 2,000 EGP (4–5), 1,750 EGP (6–10), and 1,500 EGP (11–20). Monthly prices include a 20% surcharge; semiannual prices include a 10% surcharge. VAT is 14% and is added to the invoice. The checkout RPC accepts the requested property capacity even when the host has not added a property yet; it records the capacity in the subscription snapshot. The `20261226170000_individual_property_management.sql` migration and `stayflow-properties.js` changes add the first Individual property-management layer on this branch: subscription-gated access, owner-scoped property CRUD, property details, locations, beds, amenities, utilities, inventory, photos, private media storage paths, and database-enforced property capacity. The database guard counts active properties against the purchased capacity, matching the approved per-active-property pricing. Inactive properties remain stored and do not consume an active slot; activating one is blocked when the subscribed capacity is full.

An approved active Marketplace Host can create or reuse their Personal Billing Account from Billing. The account is provisioned through a SECURITY DEFINER RPC that derives the owner from `auth.uid()` and does not accept a client-supplied owner ID.

## Required Supabase Edge Function secrets
- `XPAY_SECRET_KEY`: XPay Test secret key (`sk_test_...`) for initial validation.
- `XPAY_WEBHOOK_SECRET`: Test webhook signing secret (`whsec_...`).
Both XPay secrets must be set for **both** Edge Functions. The webhook also checks that the incoming session's `livemode` matches the configured XPay key mode. `supabase/config.toml` intentionally sets `verify_jwt=false` only for `xpay-webhook`; checkout remains JWT-protected.
Never put either value in GitHub, browser code, or chat.

## Test webhook events
Subscribe the Test Mode endpoint to:
- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`
- `checkout.session.expired`

Endpoint:
`https://lgqqdtbctaabhvokztmh.supabase.co/functions/v1/xpay-webhook`

## Important rollout gates
1. Apply the migration only after review.
2. Configure Test Mode secrets and webhook endpoint.
3. Keep `payment_methods.method_code='xpay_card'` inactive until test credentials and end-to-end tests are ready.
4. Signature tests, Edge Function type-checks, and browser JavaScript syntax checks passed in GitHub Actions run [#50](https://github.com/greathazem1997-ops/stayflow-assets/actions/runs/51952340406).
5. Run SaaS and Homes test flows, including repeated webhook delivery, bad signature, stale timestamp, wrong amount/currency, expired booking hold, and Fawry asynchronous settlement.
6. Do not disable `paymob-homes-webhook` until XPay is fully verified and any old Paymob references have been ruled out.
7. Do not switch to `sk_live_*` or enable live payments without explicit final approval.

## Required Test Matrix
- Signature verifier: valid HMAC, altered raw body, stale timestamp, malformed header (automated Deno tests included).
- SaaS: authorized owner/billing admin, unauthorized member, pending payment only, amount/currency mismatch, duplicate webhook, already-paid payment.
- Homes: booking owner only, non-Homes booking rejection, expired hold, wrong amount/currency, booking no longer available, duplicate webhook.
- XPay events: card settlement via `checkout.session.completed`; Homes is card-only in phase one. SaaS asynchronous methods remain a separate test scope after provider-account configuration.
- Replay and concurrency: repeated event ID, same session with different event ID, concurrent checkout start, same idempotency key retry, new attempt after failure/expiry.
- Operational: provider timeout, invalid XPay response, database save failure, database confirmation failure and reconciliation path.

## Current limitations
- Refund workflow is not enabled. Homes refund authorization, cancellation policy calculations, host earnings reversals, and refund reconciliation need a separate reviewed implementation.
- The Homes browse page adds a Reserve action. It validates selected dates and guest count, requires a registered Guest account, creates the booking through `hv_create_homes_booking_v2` (server-side price and availability checks), then redirects through the XPay Hosted Checkout helper. The code is merged to `main`; the complete provider Test Mode round-trip remains outstanding.
- Homes pending hold is 35 minutes in Production. The endpoint requires at least 32 minutes remaining and restricts Homes Checkout to card settlement in phase one; asynchronous Fawry is excluded until voucher-aware hold extension and reconciliation are implemented.
- Individual SaaS subscription selection and checkout creation are now implemented in the branch. The payment button remains disabled because `xpay_card` is inactive and hidden from customers. It must remain so until XPay Test Mode credentials and end-to-end tests are complete.
- Individual property CRUD and capacity enforcement have been applied to the isolated Staging project and SQL-tested with rollback-only fixtures. The tests covered personal parent/child CRUD, account isolation, capacity overflow and concurrent inserts, inactive-slot reuse, the 7-day grace boundary, media limits (30 images / 5 MB), media-path immutability, company-property regression, checkout RPC idempotency, and XPay session/webhook ledger constraints. No fixture rows were retained. These tests do not constitute an XPay provider Test Mode payment or a full authenticated role matrix.
- Production now contains the approved Individual catalog: five active capacity tiers and 15 active prices. VAT is configured at 14%. Before rollout, there were zero active subscriptions, zero invoices, zero payments and zero personal billing accounts, so no existing subscriptions required grandfathering.
- The GitHub assets are merged to `main`. The Ucoz page source itself has not been separately edited or republished as part of this rollout.
- Automated signature tests and TypeScript checks have passed in GitHub Actions. This does not replace live Test Mode end-to-end tests against XPay.


## Staging validation (2026-12-26)

- Applied the XPay foundation, Individual pricing, Individual property-management, and Personal capacity payment-confirmation migrations to Staging only.
- Staging is a reduced baseline rather than a full Production clone. The test setup added only the missing prerequisite tables/bucket, the property permission-catalog rows, and relevant authenticated/service-role grants; it did not recreate unrelated Production modules or copy Production data.
- Verified company-owner access to the existing Staging company property before and after the Individual policy changes. Company CRUD on a new test property, inventory and utilities succeeded inside a rolled-back transaction. An employee with no property permission was denied both property visibility and insert access.
- Personal database tests passed for owner-scoped parent/child CRUD, cross-account reads/inserts denied, 30-image cap, 5 MB cap, immutable storage path, subscription capacity enforcement, concurrent capacity contention (one insert succeeded and the competing insert was rejected), inactive-slot reuse, and day-6/day-8 grace-period behavior.
- Pricing catalog test returned the approved 15 price points and VAT 14%. The checkout RPC produced a scheduled subscription and pending invoice/payment at 2,500 EGP + 350 EGP VAT; retrying the same idempotency key returned the same IDs.
- XPay ledger tests passed for one active checkout per payment and webhook event claiming/deduplication. GitHub Actions checks cover browser JS syntax, signature tests and Edge Function type-checking; they do not execute PostgreSQL migrations or call XPay.
- Not completed: live XPay Test Mode API call and signed webhook round-trip, payment-confirmation RPC execution, employee-with-property-permission and platform-admin RLS cases, and Homes checkout end-to-end. Staging has only one Auth user, so a second grantor/user was not provisioned. Staging has no booking_core; Production does. XPay Test Mode secrets are not confirmed/configured in this validation.
- Production database migrations were applied successfully. Both XPay Edge Functions are deployed. The code is merged to `main`. `xpay_card` remains inactive and hidden; no XPay secrets or live payment credentials were configured. Ucoz page publishing was not performed.

## Individual property management rollout

- `supabase/migrations/20261226130906_individual_property_management.sql` adds subscription-aware Personal SaaS authorization, an authenticated context RPC, tenant validation for child records, serialized capacity enforcement, account-scoped RLS policies, and private property-media storage access.
- The migration removes the legacy permissive `sf_perm_*` policies on `properties` that treated every NULL `company_id` row as visible. Company properties remain company-scoped; the 22 existing company properties linked to company billing accounts are explicitly preserved as company-owned records.
- `stayflow-properties.js` now supports Personal Billing Account ownership and uses `billing_account_id` for individual property/detail/media operations. Company property edits preserve their existing company billing-account link.
- Individual users only see edit/delete actions. Homes publication, direct booking links, calendar sync, maintenance/status workflows and activity history are intentionally hidden until their backend authorization paths are adapted.
- Production read-only checks found 0 orphan properties (both tenant IDs NULL), 0 personal properties, and 22 company properties with company billing-account links. These 22 records must remain company-scoped.
- The SQL migration is applied to Production and was applied/tested on Staging. Production post-deployment checks confirmed 22 company-linked properties remain company-scoped and there are no orphan or personal property rows. GitHub Actions checks cover browser JavaScript syntax and XPay signature tests, not PostgreSQL migration execution.
