# Stash payment integration — implementation notes

## Scope

This branch separates two different products:

1. **Stash plan billing** — collecting payment for Stash Plus and Premium.
2. **External recurring-payment assistance** — identifying users' existing recurring charges and, only where a separately approved payment-initiation provider and merchant mandate exist, initiating an external payment.

These must not share credentials, tokens, or authorization state.

## Current repository findings

- The paywall UI already exists in `src/App.tsx`, but checkout is explicitly marked as not connected.
- The client currently derives paid access from `session.user.app_metadata.stash_plan`.
- `stash_bank_connections` and `stash_bank_transactions` already exist in Supabase.
- The deployed `banklink-sandbox` Edge Function requires a `sk_test_...` key and only returns synthetic test data.
- This branch adds a Management-page sandbox scan that lets the user review recurring candidates and explicitly add one to their Stash subscription list.
- No live bank credentials or payment credentials are added to this repository.

## Provider boundaries

### Stash plan billing

PayFast documents recurring card billing, subscription lifecycle APIs and a sandbox. The actual integration still requires a merchant account, merchant ID/key, passphrase, verified webhook handling and sandbox credentials. Keep all credentials in Supabase Edge Function secrets; never put them in Vite variables or client code.

The existing plan prices are denominated in USD, while the proposed South African payment provider's recurring billing is a separate currency/pricing decision. Do not silently convert or hardcode an exchange rate. Confirm the intended ZAR prices and global billing approach before enabling checkout.

### Bank data and external payments

Banklink's current sandbox returns synthetic transaction data. Bank-data access is not payment initiation and does not authorize Stash to pay Netflix, Spotify or any other merchant.

Banklink v2 is a customer-held-key bank-data workflow, not a universal payment-initiation API. It currently has no v2 sandbox. Keep the existing v1 test-key flow sandbox-only while evaluating a separately authorized payment-initiation partner for any future external payments.

Stash must not request or store bank passwords, card numbers or CVVs. External payments require explicit user consent and a provider/merchant mandate that supports the specific payment.

## Database foundation

The migration `supabase/migrations/20261203000000_stash_billing_foundation.sql` creates:
- `stash_user_entitlements`: server-managed feature access.
- `stash_plan_subscriptions`: minimal subscription lifecycle references.
- `stash_payment_events`: idempotent, normalized payment event ledger.

RLS permits users to read only their own records. There are no client-side insert/update/delete policies. Payment webhooks and trusted server functions must perform writes.

## Not enabled yet

- No live checkout.
- No real bank linking.
- No automatic external merchant payments.
- No change to the existing paid-feature flag.
- No production secrets or live payment methods.

Before live activation, an appropriately authorized adult business operator must complete provider onboarding, legal/privacy review and provider approval. Test-mode development can continue without live customer funds.
