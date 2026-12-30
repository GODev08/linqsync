# LinqSync security review — December 2026

## Summary

LinqSync is a React SPA (Vercel) backed by Supabase (Postgres with row-level security, Auth, Storage, Edge Functions) and Stripe (Checkout, Connect).

The review covered:
- database access rules: RLS policies, `SECURITY DEFINER` functions, views and grants;
- the edge functions;
- the frontend's use of public data;
- the production deployment.

**Method**
1. Read the code and the deployed configuration.
2. Write every suspected hole as an exploit and run it against the original schema to prove it was real.
3. Fix it.
4. Keep the exploit as a regression test.

The tests simulate requests exactly as Supabase's API does: `SET ROLE anon` or `authenticated`, plus a forged JWT claim.

**Result**
- Eight primary findings (F1–F8, three critical) and 13 related weaknesses were fixed.
- Coverage: **130 database checks** (`sql/tests/security_checks.sql`) and **17 edge-function unit tests**.
- Run against the original schema (`npm test -- --baseline`), the checks fail as expected, showing each hole was real.
- Fixes are deployed to production; all checks pass there (2026-12-14).
- CI runs all of it on every push.

| Where the fixes live | |
|---|---|
| `sql/08_security_hardening.sql` | One idempotent, transactional migration for all database findings |
| `sql/09_account_deletion.sql` | Deleted accounts no longer leave a public profile behind |
| `sql/10_realtime.sql` | Realtime limited to the two tables the app uses |
| `sql/11_member_privacy.sql` | Members read only their own `users` row |
| `sql/12_share_link_credit.sql` | Referral credit set by the database; new bids always start as submitted |
| `sql/13_commission_claims.sql` | Claim decisions go through functions that check limits and notify both sides |
| `sql/14_commission_without_recruiter.sql` | The database drops the recruiter's share from a claim when there is no recruiter to pay |
| `sql/15_invite_inbox.sql` | Invites change only through `accept_invite` / `decline_invite`; accepted members can bid on that brief |
| `linqsync-app/supabase/functions/` | Edge-function fixes (`_shared/tier2Stripe.ts`, `tier2Activation.ts`, `appOrigin.ts`, `stripeCheckout.ts`) |
| `linqsync-app/src/` | Public pages read a safe view; no fabricated data |

### Verify it yourself

```bash
# Database: full schema + 08–15 in an in-process Postgres 17 (no Docker, no account)
cd sql/tests/local && npm install && npm test             # → SECURITY CHECKS PASSED: 130/130
npm test -- --baseline                                     # same checks on the original schema → they fail

# Edge-function logic
cd linqsync-app && deno test --allow-env supabase/functions/tests/
```

On a real project, paste `sql/tests/security_checks.sql` into the SQL Editor. It always rolls back and reports the result as an error message.

---

## Findings

| ID | Severity | Finding | Fixed in |
|---|---|---|---|
| F1 | Critical | Any member could make themselves Tier 2, verified, or change their email, referrer or payout account | 08 §2 |
| F2 | Critical | A free card-setup checkout activated paid Tier 2 | `_shared/tier2Stripe.ts` |
| F3 | High | One $250 payment could be replayed to renew Tier 2 forever | `_shared/tier2Activation.ts` |
| F4 | Critical | Referrers could approve and inflate their own commission claims | 08 §4 |
| F5 | High | Repeated or parallel calls could charge a project owner's card more than once | `charge-commission-claim` |
| F6 | High | Anyone could join any project, redirect invites, accept their own bid or fake "authority verified" | 08 §5 |
| F7 | High | Anonymous visitors could read every member's email and the referral tree | 08 §3, §8 |
| F8 | High | Any signed-in member could read every member's email, Stripe payout account id and referral code | `11_member_privacy.sql` |

### F1 — Self-granted Tier 2 and identity changes (critical)

- **Impact:**
  - Any signed-in member could update their own `users` row through the public API.
  - That let them set `membership_tier = 'tier_2'` (commission access without paying) and `is_verified = true`.
  - It also let them change their email, point `stripe_connect_account_id` at someone else's payout account, or set `referred_by` to themselves or into a loop.
  - A direct profile insert could do the same at signup.
- **Cause:** the update policy checked only row ownership (`auth_id = auth.uid()`), not which columns changed.
- **Fix:** a `protect_user_privileged_columns` trigger.
  - **App users cannot change:** identity, tier, verification and billing columns. Only the server can (service role, SQL Editor, the signup trigger).
  - **On insert:** an app user's row is forced to Tier 1, unverified, their real sign-in email, no Connect id and a fresh referral code.
  - **`referred_by`:** can be set once while empty, never to yourself, and never into a loop.
- **Tests:** 16 checks labelled F1/OK (self-upgrade, self-verify, email change, Connect id, self-referral, referral loop, editing others, inserting for another account). The legitimate paths are checked too: editing your own profile, setting a referrer once, signup through a referral link.

### F2 — Free card setup activated Tier 2 (critical)

- **Impact:**
  - Saving a card (a Stripe Checkout in `setup` mode, $0) was accepted as a Tier 2 payment.
  - Fallbacks also accepted any session with the right amount, a legacy subscription, or a matching customer email.
- **Fix:** one strict check, `isActivatableCheckout`, used by `confirm-tier-2`, `sync-tier-2` and `stripe-webhook`. It requires all of:
  - `mode = 'payment'`;
  - `payment_status = 'paid'`;
  - `metadata.product = 'tier_2_annual'`;
  - `metadata.supabase_user_id` equal to the caller.
  
  All the fallbacks are removed.
- **Tests:** unit tests "F2: …": a paid session activates; setup, unpaid, $0, subscription and other-user sessions never do.

### F3 — Pay once, renew forever (high)

- **Impact:** re-running "sync my payment" on an old session set expiry to *now* + 1 year, every time.
- **Fix:** activation is single-use and anchored to the payment.
  - Expiry is the session's paid time + 1 year.
  - Payments are upserted by checkout session id and skipped if already applied.
  - A session recorded for another user is refused.
  - An already-expired payment returns `410` and never renews.
  - A later expiry is never shortened.
- **Tests:** unit tests "F3: …" (one year from paid time, no renewal after expiry, no double application, other-user refusal).

### F4 — Referrers approved their own commission claims (critical)

- **Impact:**
  - The claim update policy let either party edit a claim, so a referrer could approve their own claim and rewrite the amounts.
  - A claim could be inserted directly, or submitted on someone else's behalf.
  - A project owner could claim a commission on their own project.
- **Fix:**
  - Direct inserts are removed; claims are created only through `submit_commission_claim`.
  - That function and `approve_commission_claim` / `get_or_create_share_tag` now derive the caller from the JWT. Old parameters are accepted only if they match.
  - Submitting requires Tier 2; self-claims are blocked.
  - `guard_commission_claim_update` allows only two transitions: owner `pending → approved/rejected`, and referrer `rejected → disputed`. Amounts and parties are immutable, and "paid" can only be set by the server.
- **Tests:** 13 F4/OK checks, covering approval by UPDATE and by RPC, amount rewrites, direct insert, claiming for others, own-project claims, Tier 1 claims and marking paid without charging. The legitimate approve, submit and dispute flows are also checked.

### F5 — Double charge on commission claims (high)

- **Impact:** `charge-commission-claim` had no lock and no idempotency, so parallel or repeated requests could charge the owner's card once per call. Failed payout transfers were recorded as `paid`.
- **Fix:**
  - Only the owner who posted the commission can call it.
  - An atomic `UPDATE … SET status = 'charging' WHERE status = 'approved'` lets exactly one request proceed.
  - Before charging, the function asks Stripe for earlier payments of the same claim. A lost reply or a crash after Stripe took the money therefore can't cause a second charge, even with a different card.
  - Stripe idempotency keys are set per claim and attempt, and per payout leg.
  - A claim left locked by a crash can be picked up again after 10 minutes.
  - Amounts come from the claim snapshot.
  - A failed charge returns the claim to `approved` with the error saved.
  - Skipped or failed transfers stay `pending`. `release-commission-payouts` sends them once the member has a payout account.
- **Tests:** 4 unit tests ("F5: …") for the decision to charge. In Stripe test mode against the deployed function (2026-12-28):
  - five parallel payments of one claim produced one charge;
  - paying again later, or after a lost reply with a different card, produced no new charge;
  - a declined card left the claim payable, and a working card then charged once;
  - a claim stuck by a crash could be paid once;
  - another member calling it was refused.
  
  These runs need a live Stripe test account, so they are not part of CI.

### F6 — Projects, members, invites and bids (high)

- **Impact:**
  - Any member could add themselves to any project (`project_members` insert) or invite people to projects they don't own.
  - Invites could be redirected to another email or accepted by someone else.
  - `link_pending_invites_for_email` trusted the email parameter, so it could claim other people's invites.
  - A bidder could accept their own bid; an owner could rewrite bid amounts.
  - Owners could set `authority_post_verified` themselves (a fake "Authority verified" badge), change the LinqSync fee after publishing, or attach a commission to another member's project.
- **Fix:**
  - **Members:** only the owner adds members. Invitees join through `accept_invite(token)`, which checks the invite was sent to their own sign-in email.
  - **Invites:** creating one requires owning the project; project, email and sender are immutable; linking uses the caller's real email. Since migration 15 nobody can update an invite directly; before, the recipient could extend an expired one.
  - **Bids:** the bidder may only withdraw; only the owner accepts or rejects; amounts are fixed.
  - **Projects:** "authority verified" is server-only; the fee and fee agreement lock after publish; the fee must be 0–100%; the owner can't change.
  - **Commissions:** attaching one requires owning the project.
- **Tests:** 21 F6/OK checks, plus the real flows (owner invites, invitee accepts, owner shortlists, bidder withdraws, publish with an authority document).

### F7 — Anonymous access to member data (high)

- **Impact:**
  - The `anon` role could read every row of `users`, including email.
  - Six reporting views (`referral_tree`, `referral_dashboard`, `downline_summary`, `brief_analytics`, `commission_analytics`, `full_earnings`) ran with their owner's rights, so they ignored RLS.
- **Fix:**
  - Anonymous access to `users` is revoked.
  - Public pages read a `public_profiles` view with safe columns only (name, role, specialty, firm, location, bio, avatar, handle, experience, licenses, verified).
  - The six views now run as the caller (`security_invoker`) and are not available to `anon`.
  - The frontend's public card, referral landing and brief pages were moved to the view. Briefs load through the `handle-brief-view` edge function.
- **Tests:** "F7 anon reads member emails", "F7 anon reads referral tree", "F7 public_profiles exposes no email or billing columns", "Referral and analytics views run as the caller", plus anonymous reads of public profiles and open briefs still working.

### F8 — Signed-in members could read other members' private data (high)

- **Impact:** any signed-in member could read the full `users` row of every active member: email, Stripe payout account id, referral code and membership. A free account was enough to collect every email address. Any member could also read everyone's referral tree.
- **Cause:** the directory needed names, and row-level security filters rows, not columns, so the whole row was readable.
- **Fix:**
  - Members can read only their own `users` row. Everyone else is visible through `public_profiles` (the safe columns listed under F7), and every screen now uses that view.
  - Invites match the recipient by email in a database trigger. It is deliberately not a callable lookup, which would let anyone test whether an address has an account. The client can no longer point an invite at an arbitrary member.
  - The referral tree returns only the caller's own recruits.
  - Project members open the owner's attachments through `can_read_project_attachment()`, with the same rule as before.
- **Tests:** 9 checks (F8 and the matching OK flows). The local runner also re-runs 08 on its own at the end and fails if that reopens the exposure, because 08 used to create the old policy. A browser test on the production backend confirmed that no screen requests another member's row.

---

## Additional hardening

| Area | Weakness | Change | Test |
|---|---|---|---|
| Server-only functions | Payout batch, commission-rate admin, referral earnings, guest conversion, invite marking and the demo seeder were callable by any member | Execute revoked from `PUBLIC`/`anon`/`authenticated`, granted to `service_role` | 4 "Member calls …" checks |
| `SECURITY DEFINER` functions | No pinned `search_path` (object-shadowing risk) | Every definer function pinned to `public, pg_temp` | "Every SECURITY DEFINER function pins search_path" |
| `tier_2_payments` | No RLS; client-writable | RLS on, members read only their own rows, no client writes | 4 checks |
| Guest responses | Anon could insert directly, bypassing validation and rate limits | Direct insert policy dropped; only `handle-brief-response` writes | "Anon inserts guest response directly" |
| Bids and share links | A bidder could insert a bid already marked `accepted` (F6 covered only changes). A Tier 2 member could insert their own share link with made-up counters | New bids from members always start as `submitted`; share links are created only by `get_or_create_share_tag()`; the referral credit is set by the database and can't be edited | "Bid cannot be created already accepted" and 14 share-link checks (`12_share_link_credit.sql`) |
| Guest rate limit | In-memory per instance (ineffective) | Database-backed: 3/hour per IP+project, 10/hour per IP, 30/hour per project; salted IP hashes; length caps | Code review |
| Guest identity | `responder_id` linked to whichever email the guest typed | Linked only when a valid JWT's email matches | Code review |
| Emails | Brief titles, names and messages interpolated raw into HTML email | `escapeHtml` on every value; header-safe subjects | Code review |
| Checkout redirects | Return origin taken from the request (open redirect) | Only `APP_URL` / `ALLOWED_ORIGINS`; return paths must stay inside the app | Unit tests "Redirects: …" |
| Checkout identity | `activate-tier-2` / `create-setup-session` trusted body email and user id | JWT email and user only | Code review |
| Stripe webhook | Used the synchronous `constructEvent`, which Stripe does not support on Deno/edge runtimes, so webhooks were rejected (fail-closed, but Tier 2 never activated from the webhook) | `constructEventAsync` with the Web Crypto provider; handles `async_payment_succeeded` | Signed / forged request against production: 200 / 400 |
| Profile links | `website_url` / `linkedin_url` rendered as-is (`javascript:` links) | Validated as http(s) on save and before rendering | Code review |
| Storage | Guest brief downloads needed anonymous access to `users` | `can_read_shared_brief_object()` checks the brief's share settings instead | Code review |

## Integrity fixes (not security, but trust)

- **Fabricated data shown as real:**
  - a default $2,500 commission (80/15/5 split) on briefs with no commission;
  - demo dashboard numbers shown when queries failed;
  - "Authority verified" shown on unverified projects;
  - "2,400+ professionals / $12M+" on the login page.
  
  All removed. Demo data now appears only for brand-new members, labelled "Sample data"; errors show an error state.
- **Referral attribution:**
  - The signup trigger read metadata key `referral_code` while the app sent `referrer_code`, so referrals were never recorded once email confirmation was on.
  - Both keys are now sent, the code survives the email-confirmation round trip, and the profile fallback passes it too.
  - Test: "OK signup with a referral code sets referred_by".

## Found during the production rollout

| | Issue | Resolution |
|---|---|---|
| R1 | New Supabase projects no longer grant table privileges to the API roles by default. The whole app, edge functions included, got "permission denied". The local test harness modelled the old defaults, so it missed this. | 08 §0b grants row privileges on an explicit table list; RLS stays the gate. The harness now models the new defaults. Checks: "service role can read and write every app table" and "every table the API roles can reach has RLS enabled". |
| R2 | The Stripe account had **Managed Payments** on by default. It requires product tax codes and rejects card-setup checkouts, so Tier 2 and card-on-file checkouts both failed. | Every Checkout session opts out (`_shared/stripeCheckout.ts`), with a fallback for accounts without the feature. 3 unit tests; verified with real test-mode sessions. |
| R3 | `public.users` has no foreign key to `auth.users`. Deleting an account left its profile active and public, and its email could never sign up again. | `09_account_deletion.sql`: delete the profile when nothing refers to it; otherwise deactivate it, remove the public card and free the email. Deleting an account never fails. 5 checks; verified through the Auth admin API. |
| R4 | Vercel variables lacked the `VITE_` prefix, so the production bundle had no Supabase URL and crashed on load (blank page). | `VITE_*` variables set; diagnosis documented in `VERCEL_DEPLOY.md`. |
| R5 | Realtime wasn't enabled for any table, so messages and notifications only updated on reload. | `10_realtime.sql` publishes `messages` and `notifications` only. Realtime applies their RLS to each subscriber. |
| R6 | Found by the end-to-end test on production: every shared brief link showed "Brief not found". Moving public briefs to the `handle-brief-view` function (F7) exposed an ambiguous owner lookup (`projects` has two foreign keys to `users`), which the API rejects. | The function names the foreign key (`users!projects_owner_id_fkey`) and reports real query errors as 500 instead of "not found". Verified on production. |

## Open items

- **Commission transfers are untested end to end.** Stripe Connect is not enabled on the test account, so shares are recorded as waiting. Charging, and holding a share until a payout account exists, are tested.
- **Banks that ask for confirmation (3-D Secure).** Commission payments use the saved card without the owner confirming with their bank. If the bank insists, the payment is declined and the owner has to use another card.
- **Disputed claims** go back to the project owner. There is no LinqSync staff screen to settle a dispute the owner ignores.
- **Multi-level (5-level) referral payouts are not active.** The payout batch functions are server-only and unscheduled. The `/join` page labels the rate table "Coming soon".
- **Live Stripe account:** check whether Managed Payments is also on by default there (R2). The opt-out handles it either way, but it's a business decision.
- **Email:** without custom SMTP, Supabase's built-in sender allows only a few confirmation emails per hour. Resend isn't configured, so invite and publish emails are skipped (the actions still succeed).
- **Card view counter:** `PublicCardPage` tries to increment `view_count` as an anonymous visitor. RLS correctly blocks it, so the counter never moves. It should go through a server-side function.
- **Lint:** 19 warnings from React Compiler readiness rules (`set-state-in-effect`) remain. They're performance patterns in data-loading effects, not bugs.
