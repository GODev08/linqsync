# Stripe setup

LinqSync uses Stripe in three places, all server-side in Supabase edge functions:

| Flow | Function | Stripe object |
|---|---|---|
| Tier 2 membership ($250, one year) | `activate-tier-2` → `confirm-tier-2` / `stripe-webhook` | Checkout Session, `mode=payment` |
| Card on file (required to publish briefs) | `create-setup-session` → `confirm-setup-session` | Checkout Session, `mode=setup` |
| Commission payouts | `create-connect-onboarding`, `charge-commission-claim`, `release-commission-payouts` | Connect accounts, PaymentIntent, Transfers |

No Stripe products or prices need to be created; the Tier 2 price is set in code (`TIER_2_PRICE_CENTS`, default 25000).

## 1. Keys

- **Server:** Supabase secret `STRIPE_SECRET_KEY` (`sk_test_…` or `sk_live_…`).
- **Browser** (optional): Vercel `VITE_STRIPE_PUBLISHABLE_KEY`, from the **same account and mode**.

Never put a secret key in a `VITE_` variable.

## 2. Webhook

Stripe → Developers → Webhooks → **Add endpoint**:

- **URL:** `https://<ref>.supabase.co/functions/v1/stripe-webhook`
- **Events:** `checkout.session.completed`, `checkout.session.async_payment_succeeded`
- **API version:** `2023-10-16`, the version the functions use

Copy the signing secret into the Supabase secret `STRIPE_WEBHOOK_SECRET`.

The function also handles `transfer.paid` / `transfer.failed` for multi-level payouts. Those payouts are **not active**, so don't subscribe to them yet.

## 3. Managed Payments

Some Stripe accounts (including new sandboxes) have **Managed Payments** on by default: Stripe acts as merchant of record and adds tax. With it on:
- Checkout requires a product tax code on every line item;
- setup-mode sessions (card on file) are rejected.

The functions opt every Checkout session out (`_shared/stripeCheckout.ts`), so Tier 2 is a plain $250 payment. **Check your live account**: switching to Managed Payments on purpose is a business decision (Stripe fees, tax added to the price) and needs a code change.

## 4. Test in test mode

1. Billing → **Activate Commission Access**. Pay with `4242 4242 4242 4242`, any future date, any CVC.
2. After the redirect Tier 2 is active. If the redirect was missed, the webhook activates it, or click **I already paid — sync my payment**.
3. Safeguards ([docs/SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md), F2/F3):
   - a card-setup checkout never activates Tier 2;
   - an old payment never renews after it expires.

## Troubleshooting

| Symptom | Fix |
|---|---|
| *No completed Tier 2 payment found* | `STRIPE_SECRET_KEY` is from a different account or mode than the one used at checkout |
| *product tax code is missing* / *Managed Payments is not supported…* | Deploy the current `activate-tier-2` and `create-setup-session` |
| Webhook returns `400 Invalid signature` | `STRIPE_WEBHOOK_SECRET` doesn't match the endpoint's signing secret |
| Payment paid in Stripe but Tier 2 not active | Check the webhook endpoint and its events, or use "sync my payment". As a last resort for a single test account only: `sql/dev/dev_activate_tier_2.sql` |
