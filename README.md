# LinqSync

A professional network for construction and real estate. Members get a shareable professional card, post project briefs that anyone can open by link, invite collaborators, take bids, message each other and earn referral commissions.

**Live:** https://linqsync-app.vercel.app (Stripe in test mode)

## Architecture

```
Browser ── React SPA (Vercel) ──▶ Supabase API ──▶ Postgres (row-level security on every table)
                │                 Auth · Storage · Realtime
                └──▶ Edge functions (Deno) ──▶ Stripe (Checkout, Connect) · Resend (email)
Stripe ── webhook ──▶ stripe-webhook
```

| Layer | Tech |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, React Router, Zustand (`linqsync-app/`) |
| Data and auth | Supabase Postgres + RLS, Auth, Storage (`project-attachments`), Realtime |
| Server logic | 14 Supabase Edge Functions (`linqsync-app/supabase/functions/`) |
| Payments | Stripe Checkout (Tier 2, card on file), Stripe Connect (payouts) |
| Hosting | Vercel (frontend), Supabase (backend) |

## Membership

- **Tier 1, free:** profile and card, post and share briefs, invite, bid, message, discover. Publishing a brief requires a card on file.
- **Tier 2, $250 one-time, valid one year:** commission features, i.e. attaching a referral commission to a brief and claiming commissions on briefs you share.

## Feature status

| Feature | Status |
|---|---|
| Cards, briefs, messaging (live), professional directory | Live |
| Guest brief views and responses | Live (database-backed rate limits) |
| Tier 2 checkout, card on file | Live (Stripe test mode) |
| Invites | Live. Members accept or decline under **Invites**, and can then bid on that brief even if it is invite-only |
| Bids and open commissions | Live. Briefs start invite-only; owners open them for bids in the collaboration room → **Settings** |
| Commission sharing | Tier 2 members copy a tracked link; responses and bids that come through it name the sharer to the owner, and the sharer sees the counts under Earnings |
| Commission claims | Members claim from Earnings; owners approve, reject and pay with their saved card in the project room; rejected claims can be disputed. The owner isn't charged the recruiter's share when the sharer has no recruiter (Stripe test mode) |
| Commission payouts | A paid commission waits until the member sets up payouts. **Needs Stripe Connect enabled** on the Stripe account; the transfer itself hasn't been tested yet |
| Multi-level referral payouts | **Not active**; shown as "Coming soon" |
| Invite and publish emails | Need Resend configured; skipped otherwise |

## Repository layout

```
linqsync-app/                   React app
  src/
  supabase/functions/           14 edge functions + unit tests (tests/)
  supabase/config.toml          per-function JWT settings
01_schema.sql … 07_*.sql        original schema
fix_*.sql, sql/*.sql            follow-up patches
sql/08_security_hardening.sql   security fixes (see docs/SECURITY_AUDIT.md)
sql/09_account_deletion.sql     deleting an account retires its profile
sql/10_realtime.sql             live messages and notifications
sql/11_member_privacy.sql       members read only their own users row
sql/12_share_link_credit.sql    who gets credit for a shared brief link
sql/13_commission_claims.sql    claim, reject, dispute, approve
sql/14_commission_without_recruiter.sql  no recruiter, no recruiter share
sql/15_invite_inbox.sql         accept or decline invites; invited members can bid
sql/tests/                      security checks + local Postgres test runner
sql/dev/                        dev-only scripts; never run on production
docs/SECURITY_AUDIT.md          security findings, fixes and tests
04_*.ts, 06_*.ts                original edge-function templates (reference only)
*.html                          design mockups
```

## Set up

1. **Supabase** (database, auth, edge functions): [SUPABASE_DEPLOY.md](SUPABASE_DEPLOY.md)
2. **Stripe:** [STRIPE_SETUP.md](STRIPE_SETUP.md)
3. **Run locally:**
   ```bash
   cd linqsync-app
   cp .env.example .env     # fill in your Supabase URL and publishable key
   npm install
   npm run dev              # http://localhost:5173
   ```
4. **Vercel:** [VERCEL_DEPLOY.md](VERCEL_DEPLOY.md)

## Tests and CI

| What | Command |
|---|---|
| Lint and build | `cd linqsync-app && npm run lint && npm run build` |
| Edge functions: type-check | `cd linqsync-app && npx tsc -p supabase/functions/tsconfig.json` |
| Edge functions: unit tests | `cd linqsync-app && deno test --allow-env supabase/functions/tests/` |
| Database security checks | `cd sql/tests/local && npm install && npm test`, which runs the full schema in an in-process Postgres 17 and prints `SECURITY CHECKS PASSED: 130/130` |

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs all of these on every push and pull request.

## Security

A December 2026 review fixed eight primary findings (three critical) plus related issues. Most fixes are covered by a regression test that reproduces the original exploit; the audit says which are not. See **[docs/SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md)**, including open items.

Please report vulnerabilities privately (GitHub → Security → *Report a vulnerability*), not in a public issue.

## Multi-level referral payouts (planned, not active)

`03_referral_payout.sql` contains a five-level referral payout engine:
- rates of 20 / 10 / 5 / 2.5 / 1 %, adjustable by an admin and capped at 50 % in total;
- monthly batching;
- Stripe Connect transfers.

It was designed around a $10/month subscription that the current free Tier 1 / one-off Tier 2 model replaced, so it needs a new earnings source before it can go live. Its functions are server-only and nothing schedules them.
