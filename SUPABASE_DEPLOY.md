# LinqSync — Supabase deployment guide

Use this guide to deploy the client’s backend files to your Supabase project. **Do not edit the SQL files** unless the client asks — run them as-is in the order below.

---

## What each file is

| File | Type | Where it runs |
|------|------|----------------|
| `01_schema.sql` | SQL | Supabase **SQL Editor** |
| `02_rls.sql` | SQL | SQL Editor |
| `03_referral_payout.sql` | SQL | SQL Editor |
| `04_stripe_webhook.ts` | TypeScript | **Edge Function** (not SQL) |
| `05_chunks_and_guest_responses.sql` | SQL | SQL Editor |
| `06_guest_brief_edge_functions.ts` | TypeScript | **Edge Functions** (reference — see below) |
| `07_post_commissions.sql` | SQL | SQL Editor |
| `07_auth_onboarding.sql` | SQL | SQL Editor |
| `08_complete_profile_rpc.sql` | SQL | SQL Editor |

There is **no `04.sql` or `06.sql`**. `04` and `06` are source templates for Deno edge functions, not database migrations.

---

## Part 1 — Database (SQL Editor)

### Prerequisites

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** → **New query**.
3. Run **one file per query** (paste entire file → **Run**). Wait for success before the next file.

### Run order (required)

```
01_schema.sql
    ↓
02_rls.sql
    ↓
03_referral_payout.sql
    ↓
05_chunks_and_guest_responses.sql
    ↓
07_post_commissions.sql
    ↓
07_auth_onboarding.sql
    ↓
08_complete_profile_rpc.sql
```

> **Note:** There are two `07_*.sql` files. Run **`07_post_commissions.sql` before `07_auth_onboarding.sql`**, then `08`.

### Demo collaboration room data (after at least one member has signed up)

Run **`sql/dev/seed_demo_projects.sql`** in the SQL Editor. It creates two real briefs per user in `public.users` (Riverside Commons + Oak Hill) with chunks, commissions, guest responses, and member bids when a second account exists. Refresh the dashboard — **Open collaboration room** loads the five-stage pipeline.

### What gets created automatically (no extra steps)

**From `01_schema.sql`**

- Tables: `users`, `subscriptions`, `professional_cards`, `projects`, `bids`, `messages`, etc.
- Functions: `create_card_for_new_user()`, `set_updated_at()`
- Trigger: `trg_create_card` (creates a professional card when a `users` row is inserted)

**From `02_rls.sql`**

- RLS enabled on app tables
- Functions: `is_active_subscriber()`, `my_user_id()`

**From `03_referral_payout.sql`**

- Referral / payout tables and functions: `process_referral_earnings()`, `run_monthly_payout_batch()`, `admin_set_commission_rate()`
- Optional: uncomment `cron.schedule` at the bottom **after** enabling **pg_cron** (see Part 3)

**From `05_chunks_and_guest_responses.sql`**

- Tables: `project_chunks`, `project_brief_views`, `guest_responses`, etc.
- Functions: `seed_default_chunks()`, `increment_brief_view_count()`, `notify_owner_of_response()`, `mark_guest_converted()`, `brief_is_ready()`
- Triggers on those tables

**From `07_post_commissions.sql`**

- Commission tables and functions: `get_or_create_share_tag()`, `submit_commission_claim()`, `approve_commission_claim()`, etc.

**From `07_auth_onboarding.sql`**

- Function: `handle_new_user()`
- Trigger: `on_auth_user_created` on `auth.users` (creates `public.users` on signup)

**From `08_complete_profile_rpc.sql`**

- Policy: `users_read_own`
- Functions: `complete_my_profile(profile jsonb)` and overload `complete_my_profile(p_full_name, …)` (fallback if trigger did not run)
- Policy: `users_insert_own` (app can insert profile directly when signed in)
- Backfill: inserts `public.users` for existing `auth.users` without a profile
- `NOTIFY pgrst, 'reload schema'` (refreshes API schema cache)

### Verify SQL deployment

In **SQL Editor**, run:

```sql
-- Should return several functions
SELECT routine_name, routine_schema
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_type = 'FUNCTION'
ORDER BY routine_name;

-- Auth trigger exists
SELECT tgname FROM pg_trigger
WHERE tgname = 'on_auth_user_created';

-- Your auth users have profiles (after backfill in 08)
SELECT au.email, u.id AS profile_id
FROM auth.users au
LEFT JOIN public.users u ON u.auth_id = au.id
ORDER BY au.created_at DESC
LIMIT 20;
```

Fix any row where `profile_id` is null by re-running **`08_complete_profile_rpc.sql`**.

---

## Part 2 — Edge functions (not SQL)

These run on Supabase **Edge Functions**, deployed with the CLI from `linqsync-app`.

### Already in the repo

| Client file | Deployed as |
|-------------|-------------|
| `04_stripe_webhook.ts` | `linqsync-app/supabase/functions/stripe-webhook/index.ts` (Tier 2 + Connect) |
| — | `activate-tier-2` — $250 one-time commission access checkout |

### `06_guest_brief_edge_functions.ts` (optional)

This file is **reference only**. The repo does **not** yet include `handle-brief-view` / `handle-brief-response` folders. To use guest brief APIs:

1. Create functions from the client file (or ask dev to add them under `linqsync-app/supabase/functions/`).
2. Deploy like other functions.

### Deploy commands

```bash
cd linqsync-app

npm install -g supabase   # if needed
supabase login
supabase link --project-ref YOUR_PROJECT_REF

supabase secrets set \
  STRIPE_SECRET_KEY=sk_... \
  STRIPE_WEBHOOK_SECRET=whsec_... \
  SUPABASE_SERVICE_ROLE_KEY=eyJ... \
  APP_URL=http://localhost:5173 \
  TIER_2_PRICE_CENTS=25000

supabase functions deploy activate-tier-2
supabase functions deploy stripe-webhook
supabase functions deploy create-connect-onboarding
```

**Stripe webhook URL:**  
`https://YOUR_PROJECT_REF.supabase.co/functions/v1/stripe-webhook`

---

## Part 3 — Dashboard settings (after SQL)

### Authentication

| Setting | Recommendation (dev) |
|---------|----------------------|
| **Providers → Email** | Enabled |
| **Confirm email** | Off while testing (avoids email rate limits) |
| **URL configuration → Redirect URLs** | `http://localhost:5173/dashboard`, your production URL |
| **Rate limits → Email sent** | Increase if using built-in SMTP; better: **custom SMTP** |

### Extensions

| Extension | Why |
|-----------|-----|
| **pg_cron** | Monthly referral payouts (`03_referral_payout.sql`) |

Then uncomment the `cron.schedule` block at the bottom of `03_referral_payout.sql` and run that snippet in SQL Editor.

### Realtime

**Database → Replication** — enable for:

- `messages`
- `notifications`
- `invites`
- `bids`

### Storage

Create bucket: **`project-attachments`** (private).

### API schema cache

If the app says **“Could not find function … complete_my_profile”**:

1. Re-run **`08_complete_profile_rpc.sql`** in SQL Editor.
2. Wait ~30 seconds or use project **Settings → API** reload if available.

---

## Part 4 — App environment

In `linqsync-app/.env`:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...   # Project Settings → API → anon public
```

Restart: `npm run dev`

---

## Quick troubleshooting

| Symptom | Fix |
|---------|-----|
| Signup works but no `public.users` row | Run `07_auth_onboarding.sql` then `08_complete_profile_rpc.sql` |
| `complete_my_profile` not found | Re-run `08`; check **Database → Functions** |
| Email rate limit exceeded | Wait ~1 hour; disable confirm email in dev; add custom SMTP |
| Login hangs on “Signing in…” | Hard refresh; one browser tab; auth code already updated in app |
| Stripe / subscriptions not updating | Deploy `stripe-webhook`; set secrets; point Stripe webhook to function URL |

---

## Checklist

- [ ] `01` → `02` → `03` → `05` → `07_post_commissions` → `07_auth_onboarding` → `08` in SQL Editor
- [ ] Verify `handle_new_user` trigger and `complete_my_profile` function exist
- [ ] Auth users have matching `public.users` rows
- [ ] Realtime + Storage bucket + (optional) pg_cron
- [ ] Edge functions deployed + Stripe webhook configured
- [ ] `.env` has correct Supabase URL and anon key
- [ ] Test signup and login
