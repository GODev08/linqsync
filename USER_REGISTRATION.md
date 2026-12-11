# Register users in `public.users` (after `01_schema.sql`)

You already ran **`01_schema.sql`** — that created the `users` table. Each row needs:

| Column | How it is set |
|--------|----------------|
| `auth_id` | Same UUID as **Authentication → Users** |
| `email`, `full_name`, `role`, `specialty` | From app signup form |
| `referral_code` | **Auto-generated** (8 characters, unique) — you do not type this |
| `referred_by` | Set when signup uses someone else’s **referral code** (optional field) |

`01_schema.sql` also creates a **professional card** automatically when a `users` row is inserted.

---

## Step 1 — Run profile setup SQL (one time)

In **Supabase → SQL Editor**, run the full file:

**[`fix_users_rls_and_register.sql`](fix_users_rls_and_register.sql)** (use this if you see RLS errors)

Or **[`register_user.sql`](register_user.sql)**

Or the combined **[`setup_user_profiles.sql`](setup_user_profiles.sql)**

This installs:

- Auth trigger (signup → row in `public.users`)
- `complete_my_profile` function (app fallback)
- RLS policies so signup/login work
- **Backfill** for users who already exist in Auth but not in `public.users`

Wait 30 seconds after running it.

---

## Step 2 — Supabase Auth settings

**Authentication → Providers → Email**

- Turn **off** “Confirm email” while testing (avoids email rate limits and missing session).

**Authentication → URL configuration**

- Add redirect URL: `http://localhost:5173/dashboard` (and your production URL later).

---

## Step 3 — Register via the app

1. `cd linqsync-app` → `npm run dev`
2. Open **http://localhost:5173/signup**
3. Complete both steps (name, email, password → role, optional referral code)
4. Check **Table Editor → `users`** — you should see a new row with a `referral_code`

### Referral flow

1. **User A** signs up → gets `referral_code` e.g. `a1b2c3d4` (in `users` table).
2. **User B** signs up and enters `a1b2c3d4` in “Referral code”.
3. User B’s row has `referred_by` = User A’s `id`.

Share links: `/signup?ref=a1b2c3d4` pre-fills the code.

---

## Step 4 — Users already in Auth only

If you created accounts in **Authentication → Users** before running setup SQL:

1. Run **`setup_user_profiles.sql`** again (backfill section is safe to re-run), **or**
2. Run only this in SQL Editor:

```sql
INSERT INTO public.users (auth_id, email, full_name, role)
SELECT
  au.id,
  au.email,
  COALESCE(au.raw_user_meta_data->>'full_name', split_part(au.email, '@', 1)),
  COALESCE(au.raw_user_meta_data->>'role', 'other')::user_role
FROM auth.users au
WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.auth_id = au.id);
```

Then sign in with that email/password in the app.

---

## Verify

```sql
SELECT
  u.email,
  u.full_name,
  u.role,
  u.referral_code,
  u.referred_by,
  referrer.email AS referred_by_email
FROM public.users u
LEFT JOIN public.users referrer ON referrer.id = u.referred_by
ORDER BY u.created_at DESC;
```

---

## What to run later (full product)

| File | Purpose |
|------|---------|
| `02_rls.sql` | Full security for all tables (run before production) |
| `03_referral_payout.sql` | Referral earnings |
| `05_chunks_and_guest_responses.sql` | Project briefs |
| `07_post_commissions.sql` | Post commissions |
| `07_auth_onboarding.sql` | Same trigger as `setup_user_profiles.sql` (skip if you ran setup) |
| `08_complete_profile_rpc.sql` | Same RPC as setup (skip if you ran setup) |

See [`SUPABASE_DEPLOY.md`](SUPABASE_DEPLOY.md) for the full order.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| No row in `users` after signup | Run `setup_user_profiles.sql`; check **Authentication** user exists |
| RLS / policy errors | Re-run `setup_user_profiles.sql` |
| `complete_my_profile` not found | Re-run setup file; wait 30s |
| Email rate limit | Wait 1 hour; disable confirm email; use new email |
