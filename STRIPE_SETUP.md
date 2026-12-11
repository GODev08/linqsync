# Tier 2 Stripe setup (test mode)

Sync fails with **"No completed Tier 2 payment found"** when Supabase’s `STRIPE_SECRET_KEY` does not match the Stripe account/mode where checkout ran.

## 1. Set Supabase secrets (must match `.env` test key)

From `linqsync-app`:

```powershell
cd linqsync-app

npx supabase secrets set STRIPE_SECRET_KEY=sk_test_... --project-ref YOUR_PROJECT_REF
npx supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_... --project-ref YOUR_PROJECT_REF
npx supabase secrets set TIER_2_PRICE_CENTS=25000 --project-ref YOUR_PROJECT_REF
```

Use the secret key from the **same Stripe account and mode** (test or live) as `VITE_STRIPE_PUBLISHABLE_KEY` in `.env`. Never put the secret key in a `VITE_` variable — Vite bundles those into the browser.

## 2. Deploy edge functions

```powershell
npx supabase functions deploy activate-tier-2 confirm-tier-2 sync-tier-2 stripe-webhook --no-verify-jwt --project-ref YOUR_PROJECT_REF
```

(`stripe-webhook` only needs `--no-verify-jwt`; the others use JWT.)

## 3. Run SQL migration

In Supabase SQL editor, run `sql/two_tier_free_model.sql` if not already applied.

## 4. Test checkout

1. Billing → **Activate Commission Access** ($250 one-time).
2. Pay with Stripe test card `4242 4242 4242 4242`.
3. After redirect, Tier 2 should activate. If not, click **I already paid — sync my payment**.

## 5. Manual unlock (last resort)

If payment exists in Stripe but sync still fails, run `sql/dev/dev_activate_tier_2.sql` with your email.
