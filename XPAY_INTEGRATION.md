# XPay integration (Hostavation)

This branch contains the isolated XPay Hosted Checkout implementation. It is not deployed to Production.

## Components
- `supabase/migrations/20261226_xpay_checkout_foundation.sql`: private-by-RLS checkout/session ledger and webhook event ledger; seeds an inactive XPay payment method.
- `supabase/functions/xpay-create-checkout/index.ts`: authenticated checkout session creation for SaaS and Homes.
- `supabase/functions/xpay-webhook/index.ts`: raw-body HMAC-SHA256 signature verification, 5-minute replay window, event deduplication, amount/currency/metadata checks, and server-side confirmation.

## Required Supabase Edge Function secrets
- `XPAY_SECRET_KEY`: XPay Test secret key (`sk_test_...`) for initial validation.
- `XPAY_WEBHOOK_SECRET`: Test webhook signing secret (`whsec_...`).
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
4. Run SaaS and Homes test flows, including repeated webhook delivery, bad signature, stale timestamp, wrong amount/currency, expired booking hold, and Fawry asynchronous settlement.
5. Do not disable `paymob-homes-webhook` until XPay is fully verified and any old Paymob references have been ruled out.
6. Do not switch to `sk_live_*` or enable live payments without explicit final approval.

## Current limitations
- Refund workflow is not enabled. Homes refund authorization, cancellation policy calculations, host earnings reversals, and refund reconciliation need a separate reviewed implementation.
- The repository currently does not contain the production Homes checkout UI/page. The server endpoints are prepared, but UI wiring must be done in the actual checkout surface once its source is identified.
- Billing UI wiring also requires confirming the live Ucoz page path and adding a visible XPay action. No public page is changed by this branch.
