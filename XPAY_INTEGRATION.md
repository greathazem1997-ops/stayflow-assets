# XPay integration (Hostavation)

This branch contains the isolated XPay Hosted Checkout implementation. It is not deployed to Production.

## Components
- `supabase/migrations/20261226130000_xpay_checkout_foundation.sql`: private-by-RLS checkout/session ledger and webhook event ledger; seeds an inactive XPay payment method; adds an atomic webhook-event claim RPC.
- `supabase/functions/xpay-create-checkout/index.ts`: authenticated checkout session creation for SaaS and Homes.
- `supabase/functions/xpay-webhook/index.ts`: raw-body HMAC-SHA256 signature verification, 5-minute replay window, atomic event claiming and deduplication, amount/currency/metadata checks, and server-side confirmation.
- `supabase/config.toml`: requires JWT for `xpay-create-checkout` and disables JWT verification only for the signed XPay webhook.
- `supabase/functions/_shared/xpay-signature.ts` plus `xpay-signature.test.ts`: reusable signature verification and Deno tests.
- `hostavation-xpay.js`: shared browser helper for SaaS subscriptions and Homes booking creation/checkout.
- `stayflow-billing.js/html`: Billing invoice list recognizes XPay pending payments and redirects to hosted checkout.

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
4. Signature tests and Edge Function type-checks pass in GitHub Actions run [#9](https://github.com/greathazem1997-ops/stayflow-assets/actions/runs/51941610544). Re-run them after any further code changes.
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
- The Homes browse page now adds a Reserve action. It validates selected dates and guest count, requires a registered Guest account, creates the booking through `hv_create_homes_booking_v2` (server-side price and availability checks), then redirects through the XPay Hosted Checkout helper. This UI change is branch-only and still requires an end-to-end Test Mode run after the Edge Functions and migration are deployed to a non-live test environment.
- Homes pending hold is 35 minutes in Production. The endpoint requires at least 32 minutes remaining and restricts Homes Checkout to card settlement in phase one; asynchronous Fawry is excluded until voucher-aware hold extension and reconciliation are implemented.
- Billing invoice action is wired in this branch for pending `xpay_card` payment rows, but the page does not yet expose the new-subscription creation control. The subscription helper exists; the UI and safe internal Test Mode route remain incomplete.
- Production `subscription_prices` currently differ from the approved Individual SaaS price schedule (including the annual per-property tiers and monthly/semiannual surcharges). Reconcile the live price catalog and preserve existing subscription grandfathering before enabling subscription checkout. No pricing rows were changed in this branch or Production.
- The Ucoz live pages still reference `main`; this branch has not been merged or published to Ucoz.
- Automated signature tests and TypeScript checks have passed in GitHub Actions. This does not replace live Test Mode end-to-end tests against XPay.
