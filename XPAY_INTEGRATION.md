# XPay integration (Hostavation)

This branch contains the isolated XPay Hosted Checkout implementation. It is not deployed to Production.

## Components
- `supabase/migrations/20261226_xpay_checkout_foundation.sql`: private-by-RLS checkout/session ledger and webhook event ledger; seeds an inactive XPay payment method.
- `supabase/functions/xpay-create-checkout/index.ts`: authenticated checkout session creation for SaaS and Homes.
- `supabase/functions/xpay-webhook/index.ts`: raw-body HMAC-SHA256 signature verification, 5-minute replay window, event deduplication, amount/currency/metadata checks, and server-side confirmation.
- `supabase/functions/_shared/xpay-signature.ts` plus `xpay-signature.test.ts`: reusable signature verification and Deno tests.
- `hostavation-xpay.js`: shared browser helper for SaaS subscriptions and Homes booking creation/checkout.
- `stayflow-billing.js/html`: Billing invoice list recognizes XPay pending payments and redirects to hosted checkout.

## Required Supabase Edge Function secrets
- `XPAY_SECRET_KEY`: XPay Test secret key (`sk_test_...`) for initial validation.
- `XPAY_WEBHOOK_SECRET`: Test webhook signing secret (`whsec_...`).
Both XPay secrets must be set for **both** Edge Functions. The webhook also checks that the incoming session's `livemode` matches the configured XPay key mode.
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
4. Run the signature unit tests with `deno test supabase/functions/_shared/xpay-signature.test.ts` in a Deno environment.
5. Run SaaS and Homes test flows, including repeated webhook delivery, bad signature, stale timestamp, wrong amount/currency, expired booking hold, and Fawry asynchronous settlement.
6. Do not disable `paymob-homes-webhook` until XPay is fully verified and any old Paymob references have been ruled out.
7. Do not switch to `sk_live_*` or enable live payments without explicit final approval.

## Required Test Matrix
- Signature verifier: valid HMAC, altered raw body, stale timestamp, malformed header (automated Deno tests included).
- SaaS: authorized owner/billing admin, unauthorized member, pending payment only, amount/currency mismatch, duplicate webhook, already-paid payment.
- Homes: booking owner only, non-Homes booking rejection, expired hold, wrong amount/currency, booking no longer available, duplicate webhook.
- XPay events: card/ValU paid on `checkout.session.completed`; Fawry `completed` while unpaid followed by `async_payment_succeeded`; `async_payment_failed`; `expired`.
- Replay and concurrency: repeated event ID, same session with different event ID, concurrent checkout start, same idempotency key retry, new attempt after failure/expiry.
- Operational: provider timeout, invalid XPay response, database save failure, database confirmation failure and reconciliation path.

## Current limitations
- Refund workflow is not enabled. Homes refund authorization, cancellation policy calculations, host earnings reversals, and refund reconciliation need a separate reviewed implementation.
- The repository does not contain the complete Marketplace Homes checkout UI. The server endpoint and helper are prepared, but the actual booking page must call `HostavationXPay.startHomes(bookingId)` after `hv_create_homes_booking_v2` returns its booking ID. The current Homes browse page is not a checkout page.
- Homes currently creates a 15-minute pending hold, while XPay requires at least 30 minutes for a Checkout Session. The endpoint safely rejects Homes checkout unless the remaining hold is at least 30 minutes. The booking-hold policy must be approved and adjusted before Homes payments can be enabled.
- Billing invoice action is wired in this branch for pending `xpay_card` payment rows. The XPay payment method remains inactive until Test Mode credentials are configured and approved.
- The Ucoz live pages still reference `main`; this branch has not been merged or published to Ucoz.
- The automated Deno tests have been added but not run in this environment because the Deno runtime is unavailable.
