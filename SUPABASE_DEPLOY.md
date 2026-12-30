# LinqSync — Supabase deployment

How to set up a **fresh** Supabase project for LinqSync. These are the steps used for the production project (December 2026). Frontend hosting: [VERCEL_DEPLOY.md](VERCEL_DEPLOY.md). Payments: [STRIPE_SETUP.md](STRIPE_SETUP.md).

---

## 1. Database

Run the files below **in this order**, one file per query in the SQL Editor or with `psql -v ON_ERROR_STOP=1 -f <file>`. It's the same order `sql/tests/local/run.mjs` uses, so a green local test run means this sequence works.

| # | File | Notes |
|---|------|-------|
| 1 | `01_schema.sql` | Tables, enums, triggers |
| 2 | `02_rls.sql` | RLS policies and helpers |
| 3 | `03_referral_payout.sql` | Referral tree and payout engine (payouts **not active**; see below) |
| 4 | `05_chunks_and_guest_responses.sql` | Brief sections, brief views, guest responses |
| 5 | `07_post_commissions.sql` | Post commissions and claims |
| 6 | `fix_users_rls_and_register.sql` | Signup trigger `on_auth_user_created`, `register_user` |
| 7 | `fix_projects_rls_recursion.sql` | |
| 8 | `sql/subscriptions_card_on_file.sql` | |
| 9 | `sql/stripe_pay_per_use.sql` | |
| 10 | `sql/messages_rls_fix.sql` | |
| 11 | `sql/messages_enhancements.sql` | |
| 12 | `sql/open_to_linqsync_partnership.sql` | |
| 13 | `sql/project_authority_confirmation.sql` | |
| 14 | `sql/project_attachments_storage.sql` | **Delete the line `ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;` first.** Supabase owns that table (RLS is already on) and the line fails with *must be owner of table objects*. |
| 15 | `sql/guest_response_insert_policy.sql` | |
| 16 | `sql/invite_status_on_response.sql` | |
| 17 | `sql/two_tier_free_model.sql` | Free Tier 1 / $250 Tier 2 |
| 18 | `DROP FUNCTION IF EXISTS public.register_user(jsonb);` | Its signature changed; required before the next file |
| 19 | `sql/signup_referrer_lookup.sql` | |
| 20 | `sql/08_security_hardening.sql` | Security fixes ([docs/SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md)). Idempotent, one transaction |
| 21 | `sql/09_account_deletion.sql` | Deleting an account retires its profile |
| 22 | `sql/10_realtime.sql` | Live messages and notifications |
| 23 | `sql/11_member_privacy.sql` | Members read only their own `users` row. On a live project, deploy the matching frontend first |
| 24 | `sql/12_share_link_credit.sql` | Credit for shared brief links. Run it before deploying the edge functions and frontend that use it |
| 25 | `sql/13_commission_claims.sql` | Commission claims. Run it before deploying the two commission functions and the frontend |
| 26 | `sql/14_commission_without_recruiter.sql` | Owners don't pay the recruiter's share when the sharer has no recruiter |
| 27 | `sql/15_invite_inbox.sql` | Accept and decline invites. Run it before deploying the frontend |

**Verify:** run `sql/tests/security_checks.sql` in the SQL Editor. It always rolls back and reports as an error: `SECURITY CHECKS PASSED: 130/130` means everything is in place.

**Do not run on a real project:**
- `00_reset_before_schema.sql` drops the whole schema.
- `register_user.sql` is superseded by `fix_users_rls_and_register.sql`.
- `sql/add_stripe_customer_id.sql` is deprecated.
- `sql/backfill_documents_chunk_attachments.sql` and `sql/fix_subscription_status_mismatch.sql` are one-off data fixes for the old project.
- `sql/dev/*` weakens security; it's for local testing only ([sql/dev/README.md](sql/dev/README.md)).
- `04_stripe_webhook.ts` and `06_guest_brief_edge_functions.ts` are original templates; the deployed code is in `linqsync-app/supabase/functions/`.

### Things to know about the schema

- **Table privileges.** Recent Supabase projects no longer give the API roles (`anon`, `authenticated`, `service_role`) read/write access to new tables. `08` §0b grants them on an explicit list of tables, and RLS still decides which rows each user sees. **A table added later needs its own `GRANT`** in its migration, or the app and the edge functions get *permission denied*.
- **Member profiles.**
  - The `on_auth_user_created` trigger creates the `public.users` row and the professional card at signup.
  - If that ever misses, the app calls the `ensure-profile` function.
  - A referral link (`/join?ref=CODE` or `/signup?ref=CODE`) is passed in the signup metadata as `referral_code`, and the trigger sets `referred_by`.
- **Reading other members.** `users` is own-row only. Join `public_profiles` instead, naming the foreign key, e.g. `bidder:public_profiles!bids_bidder_id_fkey(full_name)`.
- **Shared links.** `/brief/<token>?via=<tag>` carries the sharer's personal tag. The database turns it into `referrer_id` on `bids` and `guest_responses`; it's evidence for a commission claim and pays nothing by itself.
- **Re-running an older file.** `08` replaces functions that `13` improves. If you re-run an older migration, run every later one after it.
- **IDs.** `users.id` is **not** the auth user id. The link is `users.auth_id`.
- **Deleting an account** (Authentication → Users) deletes the profile if nothing refers to it. Otherwise the profile is kept for others' records but deactivated: hidden, card removed, and email freed so the address can sign up again.
- **Multi-level referral payouts are not active.** `process_referral_earnings` and `run_monthly_payout_batch` are server-only and not scheduled; no pg_cron setup is needed.

---

## 2. Auth settings

**Authentication → URL Configuration**
- **Site URL:** `https://linqsync-app.vercel.app` (your production URL). The Vercel↔Supabase integration may overwrite this when connected; check it afterwards.
- **Redirect URLs:** `https://linqsync-app.vercel.app/**`, `http://localhost:5173/**`.

**Authentication → Providers → Email:** keep **Confirm email** on in production. The app shows a "Check your email" screen, and the profile is created by the trigger.

**SMTP:** Supabase's built-in sender allows only a few emails per hour. Configure custom SMTP before real launch.

---

## 3. Edge functions

All functions live in `linqsync-app/supabase/functions/`. JWT verification at the gateway is set in `supabase/config.toml`, and every function also checks the caller itself.

| Function | Gateway JWT | Purpose |
|---|---|---|
| `activate-tier-2` | yes | Creates the $250 Tier 2 Checkout session |
| `confirm-tier-2` | yes | Activates Tier 2 after the Checkout redirect |
| `sync-tier-2` | yes | "I already paid — sync my payment" |
| `stripe-webhook` | no (Stripe signature) | Activates Tier 2 from `checkout.session.*` events |
| `create-setup-session` | yes | Card-on-file Checkout (setup mode) |
| `confirm-setup-session` | yes | Records the card after the redirect |
| `create-connect-onboarding` | yes | Stripe Connect onboarding for payouts |
| `charge-commission-claim` | yes | Charges the owner for an approved claim, once, and pays the shares |
| `release-commission-payouts` | yes | Pays a member shares that were waiting for a payout account |
| `ensure-profile` | yes | Creates the profile if the signup trigger didn't |
| `handle-brief-view` | no (guests) | Serves a shared brief, its attachments and commission |
| `handle-brief-response` | no (guests) | Guest responses; rate-limited in the database |
| `send-project-invite` | yes | Invite email (optional, via Resend) |
| `send-project-published` | yes | Publish confirmation email (optional, via Resend) |

### Secrets

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically.

| Secret | Required | Value |
|---|---|---|
| `STRIPE_SECRET_KEY` | yes | `sk_test_…` / `sk_live_…`, same account and mode as the publishable key |
| `STRIPE_WEBHOOK_SECRET` | yes | `whsec_…` from the webhook endpoint ([STRIPE_SETUP.md](STRIPE_SETUP.md)) |
| `APP_URL` | yes | `https://linqsync-app.vercel.app` (no trailing slash) |
| `ALLOWED_ORIGINS` | yes | Comma-separated origins allowed as checkout return URLs, e.g. `https://linqsync-app.vercel.app,http://localhost:5173` |
| `IP_SALT` | yes | Random 32+ byte hex string. Without it a public default salt is used for guest IP hashes |
| `RESEND_API_KEY` | no | Without it, invite and publish emails are skipped; the actions still succeed |
| `INVITE_FROM_EMAIL`, `PUBLISH_FROM_EMAIL` | no | Sender on a domain verified in Resend ([sql/INVITE_EMAIL_SETUP.md](sql/INVITE_EMAIL_SETUP.md)) |
| `TIER_2_PRICE_CENTS` | no | Defaults to `25000` |

Keep the values in a file outside the repo and load them in one go:

```bash
npx supabase secrets set --project-ref <ref> --env-file /path/outside/repo/secrets.env
```

### Deploy

```bash
cd linqsync-app
npx supabase login            # or set SUPABASE_ACCESS_TOKEN
npx supabase functions deploy \
  activate-tier-2 charge-commission-claim confirm-setup-session confirm-tier-2 \
  create-connect-onboarding create-setup-session ensure-profile handle-brief-response \
  handle-brief-view release-commission-payouts send-project-invite send-project-published stripe-webhook sync-tier-2 \
  --project-ref <ref> --use-api
```

`--use-api` bundles on Supabase's side, so neither Docker nor Deno is needed locally. Supabase CLI 3.x prefers `--remote=<ref>` and asks for `--yes` before changing a hosted project.

**Smoke test**
- `POST /functions/v1/handle-brief-view` with `{"token":"nope"}` returns `404 {"error":"Project brief not found…"}`.
- `POST /functions/v1/stripe-webhook` without a signature returns `400 Missing signature`.

---

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| *permission denied for table …* in the app or a function | `08` not applied, or a new table has no `GRANT` (see "Table privileges") |
| *must be owner of table objects* | Remove the `ALTER TABLE storage.objects …` line from step 14 |
| Signup works but no `public.users` row | Check the `on_auth_user_created` trigger exists; the app's `ensure-profile` call is the fallback |
| Function returns `401 UNAUTHORIZED_NO_AUTH_HEADER` | Not signed in; the function requires a user JWT |
| Tier 2 checkout: *product tax code is missing* or *Managed Payments* | Deploy the current `activate-tier-2` / `create-setup-session` ([STRIPE_SETUP.md](STRIPE_SETUP.md)) |
| Messages or notifications only update on reload | Run `sql/10_realtime.sql` |
| `SECURITY CHECKS FAILED: n of 130` | The report lists each failing check; re-run the missing migration |
