# Stripe checkout setup (fix "Failed to start checkout")

Your app calls a **Supabase Edge Function** — not Stripe directly from the browser.
If that function is missing or misconfigured, **Get started** fails.

## Root cause (your project)

`create-checkout-session` returns **404 NOT FOUND** on:

`https://YOUR_PROJECT_REF.supabase.co/functions/v1/create-checkout-session`

→ The function is **not deployed** yet.

---

## Option A — Deploy checkout (real Stripe flow)

### 1. Install Supabase CLI

```bash
npm install -g supabase
supabase login
```

### 2. Link your project

```bash
cd linqsync-app
supabase link --project-ref YOUR_PROJECT_REF
```

### 3. Set secrets (Supabase — NOT `.env` VITE_*)

Use your **Stripe secret key** (starts with `sk_test_`):

```bash
supabase secrets set STRIPE_SECRET_KEY=sk_test_YOUR_KEY
supabase secrets set APP_URL=http://localhost:5173
```

> Do **not** put `STRIPE_SECRET_KEY` in the React `.env` (e.g. as `VITE_STRIPE_SECRET_KEY`) — every `VITE_` variable is bundled into the browser. The edge functions read the key from **Supabase secrets** only.

### 4. Deploy functions

```bash
supabase functions deploy create-checkout-session
supabase functions deploy create-portal-session
supabase functions deploy stripe-webhook --no-verify-jwt
```

For webhook, also set:

```bash
supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_...
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=eyJ...
```

### 5. App `.env` (client)

```env
VITE_STRIPE_PUBLISHABLE_KEY=pk_test_...
VITE_STRIPE_PRICE_ID_MONTHLY=price_...
VITE_STRIPE_PRICE_ID_ANNUAL=price_...   # required for annual button
```

Restart `npm run dev` after changing `.env`.

### 6. Stripe Dashboard

- Product **LinqSync Professional** with monthly ($10) and annual ($96) prices
- Webhook endpoint: `https://YOUR_PROJECT_REF.supabase.co/functions/v1/stripe-webhook`
- Events: `customer.subscription.*`, `invoice.payment_*`

After checkout completes, the webhook writes to `subscriptions` → you can publish briefs.

---

## Option B — Skip Stripe for dev (post projects now)

Run in Supabase SQL Editor:

- `sql/dev/dev_skip_subscription_gate.sql` — removes subscription requirement for inserts
- Add to `linqsync-app/.env`: `VITE_DEV_SKIP_SUBSCRIPTION=true`
- Restart dev server

No Stripe checkout needed for testing publish flow.

---

## Verify deployment

After deploy, this should return JSON with `"url": "https://checkout.stripe.com/..."`:

```bash
curl -X POST "https://YOUR_PROJECT_REF.supabase.co/functions/v1/create-checkout-session" \
  -H "Authorization: Bearer YOUR_ANON_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"priceId\":\"price_1TbtSwPOulUqOt8LPxapnlFd\",\"userId\":\"YOUR_USERS_ID\",\"email\":\"you@example.com\"}"
```
