-- =============================================================================
--  LinqSync — security regression checks for 08_security_hardening.sql
--  09_account_deletion.sql, 10_realtime.sql, 11_member_privacy.sql, 12_share_link_credit.sql
--  13_commission_claims.sql, 14_commission_without_recruiter.sql and 15_invite_inbox.sql
-- =============================================================================
--  Proves that each exploit from docs/SECURITY_AUDIT.md now fails, and that the
--  normal app flows still work. Requests are simulated exactly like PostgREST
--  does it: SET ROLE anon/authenticated + a forged request.jwt.claims.
--
--  SAFE ON ANY DATABASE: everything runs in one transaction that is ALWAYS
--  rolled back. The last statement deliberately raises an error to force that
--  rollback, so the result is reported as an error message:
--
--     SECURITY CHECKS PASSED: 130/130 ...      ← success (rolled back)
--     SECURITY CHECKS FAILED: 2 of 130 ...    ← something is wrong
--
--  Run it on a local/staging database (sql/tests/local/run.mjs does this
--  automatically) or in the Supabase SQL Editor after applying the migration.
--  Test accounts use the reserved domain security-check.invalid.
-- =============================================================================

BEGIN;

-- ── Harness ──────────────────────────────────────────────────────────────────
CREATE TEMP TABLE _sc_results (
  n      serial PRIMARY KEY,
  label  text    NOT NULL,
  passed boolean NOT NULL,
  detail text
) ON COMMIT DROP;
GRANT ALL ON _sc_results TO PUBLIC;
GRANT ALL ON SEQUENCE _sc_results_n_seq TO PUBLIC;

CREATE TEMP TABLE _sc_ids (key text PRIMARY KEY, id uuid NOT NULL) ON COMMIT DROP;
GRANT SELECT ON _sc_ids TO PUBLIC;

-- Act as: NULL = privileged (SQL Editor), 'anon', or a test account email.
CREATE FUNCTION pg_temp.sc_as(p_who text) RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE
  v_id uuid;
BEGIN
  EXECUTE 'RESET ROLE';
  IF p_who IS NULL THEN
    PERFORM set_config('request.jwt.claims', '', true);
  ELSIF p_who = 'anon' THEN
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    EXECUTE 'SET LOCAL ROLE anon';
  ELSE
    SELECT id INTO v_id FROM auth.users WHERE email = p_who;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'sc_as: unknown test account %', p_who;
    END IF;
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_id, 'role', 'authenticated', 'email', p_who)::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
  END IF;
END $fn$;

CREATE FUNCTION pg_temp.sc_record(p_label text, p_passed boolean, p_detail text)
RETURNS void LANGUAGE sql AS $fn$
  INSERT INTO pg_temp._sc_results (label, passed, detail) VALUES (p_label, p_passed, p_detail);
$fn$;

CREATE FUNCTION pg_temp.sc_id(p_key text) RETURNS uuid LANGUAGE sql STABLE AS $fn$
  SELECT id FROM pg_temp._sc_ids WHERE key = p_key;
$fn$;

-- Exploit must fail: passes on an error OR when RLS silently filters to 0 rows.
CREATE FUNCTION pg_temp.sc_blocked(p_label text, p_who text, p_sql text)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE
  v_rows bigint;
BEGIN
  PERFORM pg_temp.sc_as(p_who);
  BEGIN
    EXECUTE p_sql;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    PERFORM pg_temp.sc_as(NULL);
    IF v_rows = 0 THEN
      PERFORM pg_temp.sc_record(p_label, true, 'blocked: 0 rows (filtered by RLS)');
    ELSE
      PERFORM pg_temp.sc_record(p_label, false, format('NOT BLOCKED: statement succeeded (%s rows)', v_rows));
    END IF;
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_temp.sc_as(NULL);
    PERFORM pg_temp.sc_record(p_label, true, 'blocked: ' || SQLERRM);
  END;
END $fn$;

-- Normal flow must work: p_sql returns one value that must equal p_expected.
CREATE FUNCTION pg_temp.sc_value(p_label text, p_who text, p_sql text, p_expected text)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE
  v_got text;
BEGIN
  PERFORM pg_temp.sc_as(p_who);
  BEGIN
    EXECUTE p_sql INTO v_got;
    PERFORM pg_temp.sc_as(NULL);
    PERFORM pg_temp.sc_record(p_label, v_got IS NOT DISTINCT FROM p_expected,
      format('expected %s, got %s', p_expected, coalesce(v_got, 'NULL')));
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_temp.sc_as(NULL);
    PERFORM pg_temp.sc_record(p_label, false, 'ERROR: ' || SQLERRM);
  END;
END $fn$;

-- State assertion evaluated with full privileges.
CREATE FUNCTION pg_temp.sc_assert(p_label text, p_sql text)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE
  v_ok boolean;
BEGIN
  PERFORM pg_temp.sc_as(NULL);
  EXECUTE p_sql INTO v_ok;
  PERFORM pg_temp.sc_record(p_label, coalesce(v_ok, false), NULL);
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.sc_record(p_label, false, 'ERROR: ' || SQLERRM);
END $fn$;


-- ── Fixtures (privileged) ────────────────────────────────────────────────────
DO $fx$
DECLARE
  d text := '@security-check.invalid';
  v_owner uuid; v_ref uuid; v_str uuid; v_inv uuid;
  v_p uuid; v_p2 uuid; v_p3 uuid; v_q uuid; v_comm uuid; v_comm2 uuid;
BEGIN
  PERFORM pg_temp.sc_as(NULL);

  INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
  SELECT gen_random_uuid(), 'sc-' || k || d, jsonb_build_object('full_name', 'SC ' || k), 'authenticated', 'authenticated'
  FROM unnest(ARRAY['owner', 'referrer', 'stranger', 'invitee', 'newbie', 'direct']) AS k;

  -- Profiles normally come from the on_auth_user_created trigger; create any missing.
  INSERT INTO public.users (auth_id, email, full_name)
  SELECT au.id, au.email, au.raw_user_meta_data->>'full_name'
  FROM auth.users au
  WHERE au.email LIKE 'sc-%' || d
    AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.auth_id = au.id);

  -- newbie (via register_user) and direct (via table insert) create their own
  -- profiles in the tests, like a signup whose trigger did not run.
  DELETE FROM public.users WHERE email IN ('sc-newbie' || d, 'sc-direct' || d);

  -- Signup through a referral link: the app puts the referrer's share code in
  -- the auth metadata and the on_auth_user_created trigger sets referred_by.
  INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
  SELECT gen_random_uuid(), 'sc-reffed' || d,
         jsonb_build_object('full_name', 'SC reffed', 'referrer_code', u.referral_code, 'referral_code', u.referral_code),
         'authenticated', 'authenticated'
  FROM public.users u WHERE u.email = 'sc-referrer' || d;

  SELECT id INTO v_owner FROM public.users WHERE email = 'sc-owner' || d;
  SELECT id INTO v_ref   FROM public.users WHERE email = 'sc-referrer' || d;
  SELECT id INTO v_str   FROM public.users WHERE email = 'sc-stranger' || d;
  SELECT id INTO v_inv   FROM public.users WHERE email = 'sc-invitee' || d;

  UPDATE public.users
  SET membership_tier = 'tier_2', tier_2_activated_at = now(), tier_2_expires_at = now() + interval '1 year'
  WHERE id IN (v_owner, v_ref);
  UPDATE public.users SET referred_by = v_owner WHERE id = v_ref;   -- referrer's upline = owner

  INSERT INTO public.projects (owner_id, title, project_type, visibility, status, linqsync_fee_pct)
  VALUES (v_owner, 'SC open project', 'commercial', 'open_bids', 'active', 10) RETURNING id INTO v_p;
  INSERT INTO public.projects (owner_id, title, project_type, visibility, status)
  VALUES (v_owner, 'SC second project', 'commercial', 'invite_only', 'active') RETURNING id INTO v_p2;
  INSERT INTO public.projects (owner_id, title, project_type, visibility, status)
  VALUES (v_owner, 'SC third project', 'commercial', 'invite_only', 'active') RETURNING id INTO v_p3;
  INSERT INTO public.projects (owner_id, title, project_type, visibility, status)
  VALUES (v_str, 'SC stranger project', 'commercial', 'invite_only', 'active') RETURNING id INTO v_q;

  INSERT INTO public.post_commissions (project_id, owner_id, total_cents)
  VALUES (v_p, v_owner, 100000) RETURNING id INTO v_comm;
  INSERT INTO public.post_commissions (project_id, owner_id, total_cents)
  VALUES (v_p2, v_owner, 50000) RETURNING id INTO v_comm2;

  INSERT INTO pg_temp._sc_ids VALUES
    ('owner', v_owner), ('referrer', v_ref), ('stranger', v_str), ('invitee', v_inv),
    ('P', v_p), ('P2', v_p2), ('P3', v_p3), ('Q', v_q);

  WITH x AS (
    INSERT INTO public.commission_claims (commission_id, project_id, owner_id, referrer_id,
      total_cents, referrer_cents, upline_cents, platform_cents, upline_id, status)
    VALUES (v_comm, v_p, v_owner, v_ref, 100000, 80000, 15000, 5000, v_owner, 'pending')
    RETURNING id
  )
  INSERT INTO pg_temp._sc_ids SELECT 'C', id FROM x;

  WITH x AS (
    INSERT INTO public.commission_claims (commission_id, project_id, owner_id, referrer_id,
      total_cents, referrer_cents, upline_cents, platform_cents, status)
    VALUES (v_comm2, v_p2, v_owner, v_ref, 50000, 40000, 7500, 2500, 'rejected')
    RETURNING id
  )
  INSERT INTO pg_temp._sc_ids SELECT 'C2', id FROM x;

  WITH x AS (
    INSERT INTO public.invites (project_id, sender_id, email, role, token)
    VALUES (v_p, v_owner, 'sc-invitee' || d, 'architect', 'sc-invite-token-0001')
    RETURNING id
  )
  INSERT INTO pg_temp._sc_ids SELECT 'INV', id FROM x;

  INSERT INTO public.invites (project_id, sender_id, email, role, token) VALUES
    (v_p2, v_owner, 'sc-newbie' || d,   'surveyor', 'sc-invite-token-0002'),
    (v_p2, v_owner, 'sc-stranger' || d, 'surveyor', 'sc-invite-token-0003');

  WITH x AS (
    INSERT INTO public.bids (project_id, bidder_id, amount, proposal, status)
    VALUES (v_p, v_str, 12345, 'SC proposal', 'submitted')
    RETURNING id
  )
  INSERT INTO pg_temp._sc_ids SELECT 'B', id FROM x;

  INSERT INTO public.tier_2_payments (user_id, stripe_checkout_session_id, status, amount_cents)
  VALUES (v_str, 'cs_test_sc_0001', 'pending', 25000);

  -- Billing row so process_referral_earnings has a real subscription to work on.
  -- Upsert: the app may already have created one for this user.
  WITH x AS (
    INSERT INTO public.subscriptions (user_id, stripe_customer_id, stripe_subscription_id, stripe_price_id, status)
    VALUES (v_str, 'cus_sc_0001', 'sub_sc_0001', 'price_sc', 'active')
    ON CONFLICT (user_id) DO UPDATE SET status = EXCLUDED.status
    RETURNING id
  )
  INSERT INTO pg_temp._sc_ids SELECT 'SUB', id FROM x;
END $fx$;


-- ── Checks ───────────────────────────────────────────────────────────────────
DO $checks$
DECLARE
  d     text := '@security-check.invalid';
  own   text := 'sc-owner@security-check.invalid';
  ref   text := 'sc-referrer@security-check.invalid';
  str   text := 'sc-stranger@security-check.invalid';
  inv   text := 'sc-invitee@security-check.invalid';
  newb  text := 'sc-newbie@security-check.invalid';
  P  uuid := pg_temp.sc_id('P');
  P2 uuid := pg_temp.sc_id('P2');
  P3 uuid := pg_temp.sc_id('P3');
  Q  uuid := pg_temp.sc_id('Q');
  C  uuid := pg_temp.sc_id('C');
  C2 uuid := pg_temp.sc_id('C2');
  B  uuid := pg_temp.sc_id('B');
  inv_id uuid := pg_temp.sc_id('INV');
  v_tag text; v_other text; v_own text; v_claim uuid;
  u_owner uuid := pg_temp.sc_id('owner');
  u_ref   uuid := pg_temp.sc_id('referrer');
  u_str   uuid := pg_temp.sc_id('stranger');
  u_inv   uuid := pg_temp.sc_id('invitee');
BEGIN
  -- F1 — users can grant themselves Tier 2 / privileged fields
  PERFORM pg_temp.sc_blocked('F1 member grants self Tier 2', str,
    $q$UPDATE public.users SET membership_tier = 'tier_2', tier_2_expires_at = now() + interval '10 years' WHERE auth_id = auth.uid()$q$);
  PERFORM pg_temp.sc_blocked('F1 member marks self verified', str,
    $q$UPDATE public.users SET is_verified = true WHERE auth_id = auth.uid()$q$);
  PERFORM pg_temp.sc_blocked('F1 member changes own email', str,
    $q$UPDATE public.users SET email = 'attacker@example.com' WHERE auth_id = auth.uid()$q$);
  PERFORM pg_temp.sc_blocked('F1 member sets own Stripe Connect id', str,
    $q$UPDATE public.users SET stripe_connect_account_id = 'acct_attacker' WHERE auth_id = auth.uid()$q$);
  PERFORM pg_temp.sc_blocked('F1 member sets referred_by to self', str,
    $q$UPDATE public.users SET referred_by = id WHERE auth_id = auth.uid()$q$);
  PERFORM pg_temp.sc_blocked('F1 member creates referral loop', own,
    format($q$UPDATE public.users SET referred_by = %L WHERE auth_id = auth.uid()$q$, u_ref));
  PERFORM pg_temp.sc_blocked('F1 member edits another member', str,
    format($q$UPDATE public.users SET full_name = 'pwned' WHERE id = %L$q$, u_owner));
  PERFORM pg_temp.sc_blocked('F1 member creates profile for another account', newb,
    $q$INSERT INTO public.users (auth_id, email, full_name) VALUES (gen_random_uuid(), 'x@example.com', 'X')$q$);

  PERFORM pg_temp.sc_value('OK member edits own profile', str,
    $q$WITH x AS (UPDATE public.users SET full_name = 'SC Stranger', bio = 'hello' WHERE auth_id = auth.uid() RETURNING 1) SELECT count(*)::text FROM x$q$, '1');
  PERFORM pg_temp.sc_value('OK member sets referrer once while empty', str,
    format($q$WITH x AS (UPDATE public.users SET referred_by = %L WHERE auth_id = auth.uid() RETURNING 1) SELECT count(*)::text FROM x$q$, u_ref), '1');
  PERFORM pg_temp.sc_blocked('F1 member changes an existing referrer', str,
    format($q$UPDATE public.users SET referred_by = %L WHERE auth_id = auth.uid()$q$, u_owner));
  PERFORM pg_temp.sc_assert('OK signup with a referral code sets referred_by (signup trigger)',
    format($q$SELECT EXISTS (SELECT 1 FROM public.users WHERE email = %L AND referred_by = %L)$q$,
      'sc-reffed' || d, u_ref));

  -- App signup path: register_user RPC with a spoofed email in the payload.
  PERFORM pg_temp.sc_value('OK new member registers via register_user', newb,
    format($q$SELECT (public.register_user(jsonb_build_object(
              'email', 'spoofed@example.com', 'full_name', 'SC newbie', 'referred_by_id', %L)) IS NOT NULL)::text$q$, u_ref), 'true');
  PERFORM pg_temp.sc_assert('F1 register_user stores the real sign-in email, Tier 1, referral kept',
    format($q$SELECT membership_tier = 'tier_1' AND NOT is_verified AND referred_by = %L
              FROM public.users WHERE email = %L$q$, u_ref, newb));
  PERFORM pg_temp.sc_assert('F6 register_user links only invites sent to the real email',
    format($q$SELECT EXISTS (SELECT 1 FROM public.invites i JOIN public.users u ON u.id = i.recipient_id
              WHERE i.token = 'sc-invite-token-0002' AND u.email = %L)$q$, newb));

  -- Fallback signup path: direct insert trying to set privileged columns.
  PERFORM pg_temp.sc_value('OK new member inserts own profile row', 'sc-direct' || d,
    format($q$WITH x AS (INSERT INTO public.users (auth_id, email, full_name, membership_tier, is_verified, stripe_connect_account_id, referred_by)
              VALUES (auth.uid(), 'spoofed@example.com', 'SC direct', 'tier_2', true, 'acct_x', %L) RETURNING 1)
              SELECT count(*)::text FROM x$q$, u_ref), '1');
  PERFORM pg_temp.sc_assert('F1 direct insert forced to Tier 1, unverified, no Connect id, real email',
    format($q$SELECT membership_tier = 'tier_1' AND NOT is_verified AND stripe_connect_account_id IS NULL
              AND referred_by = %L FROM public.users WHERE email = %L$q$, u_ref, 'sc-direct' || d));

  -- F4 — commission claims
  PERFORM pg_temp.sc_blocked('F4 referrer approves own claim (UPDATE)', ref,
    format($q$UPDATE public.commission_claims SET status = 'approved' WHERE id = %L$q$, C));
  PERFORM pg_temp.sc_blocked('F4 referrer approves own claim (RPC, owner id passed)', ref,
    format($q$SELECT public.approve_commission_claim(%L, %L)$q$, C, u_owner));
  PERFORM pg_temp.sc_blocked('F4 referrer approves own claim (RPC as self)', ref,
    format($q$SELECT public.approve_commission_claim(%L, NULL)$q$, C));
  PERFORM pg_temp.sc_blocked('F4 owner rewrites claim amounts', own,
    format($q$UPDATE public.commission_claims SET referrer_cents = 1 WHERE id = %L$q$, C));
  PERFORM pg_temp.sc_blocked('F4 referrer inserts a claim directly', ref,
    format($q$INSERT INTO public.commission_claims (commission_id, project_id, owner_id, referrer_id, total_cents, referrer_cents, upline_cents, platform_cents)
              SELECT id, project_id, owner_id, %L, 1, 1, 0, 0 FROM public.post_commissions WHERE project_id = %L$q$, u_ref, P3));
  PERFORM pg_temp.sc_blocked('F4 claim submitted on behalf of another member', ref,
    format($q$SELECT public.submit_commission_claim(%L, %L, 'X', 'x@example.com', 'architect')$q$, P2, u_str));
  PERFORM pg_temp.sc_blocked('F4 owner claims commission on own project', own,
    format($q$SELECT public.submit_commission_claim(%L, NULL, 'X', 'x@example.com', 'architect')$q$, P2));
  PERFORM pg_temp.sc_blocked('F4 Tier 1 member claims a commission', str,
    format($q$SELECT public.submit_commission_claim(%L, NULL, 'X', 'x@example.com', 'architect')$q$, P2));

  PERFORM pg_temp.sc_value('OK owner approves claim via RPC', own,
    format($q$SELECT 'done' FROM (SELECT public.approve_commission_claim(%L, %L)) s$q$, C, u_owner), 'done');
  PERFORM pg_temp.sc_assert('OK approval created payout rows',
    format($q$SELECT (SELECT status::text FROM public.commission_claims WHERE id = %L) = 'approved'
              AND (SELECT string_agg(leg::text, ',' ORDER BY leg) FROM public.commission_payouts WHERE claim_id = %L) = 'referrer,platform'$q$, C, C));
  PERFORM pg_temp.sc_blocked('F4 owner marks claim paid without charging', own,
    format($q$UPDATE public.commission_claims SET status = 'paid' WHERE id = %L$q$, C));
  PERFORM pg_temp.sc_value('OK Tier 2 member submits a claim', ref,
    format($q$SELECT (public.submit_commission_claim(%L, NULL, 'Ann', 'ann@example.com', 'architect') IS NOT NULL)::text$q$, P2), 'true');
  PERFORM pg_temp.sc_blocked('Referrer edits a claim directly instead of through the functions', ref,
    format($q$UPDATE public.commission_claims SET status = 'disputed' WHERE id = %L$q$, C2));
  PERFORM pg_temp.sc_blocked('Another member disputes a claim that is not theirs', str,
    format($q$SELECT public.dispute_commission_claim(%L, 'mine')$q$, C2));

  -- Claim decisions (13_commission_claims.sql): sc-referrer's claim on P2 is
  -- pending; sc-invitee files a competing one.
  BEGIN
  PERFORM pg_temp.sc_as(NULL);
  UPDATE public.users SET membership_tier = 'tier_2', tier_2_expires_at = now() + interval '1 year', referred_by = u_str WHERE id = u_inv;
  v_claim := (SELECT id FROM public.commission_claims WHERE project_id = P2 AND status = 'pending');
  PERFORM pg_temp.sc_blocked('Member claims a commission for referring themselves', inv,
    format($q$SELECT public.submit_commission_claim(%L, NULL, 'Me', %L, 'architect')$q$, P2, upper(inv)));
  PERFORM pg_temp.sc_value('OK a pending claim does not block another member''s claim', inv,
    format($q$SELECT (public.submit_commission_claim(%L, NULL, 'Bea', 'bea@example.com', 'architect') IS NOT NULL)::text$q$, P2), 'true');
  PERFORM pg_temp.sc_blocked('Referrer rejects a competing claim', ref,
    format($q$SELECT public.reject_commission_claim(c.id, 'no') FROM (SELECT %L::uuid AS id) c$q$, (SELECT id FROM public.commission_claims WHERE project_id = P2 AND referrer_id = u_inv)));
  PERFORM pg_temp.sc_blocked('Owner rejects a claim without giving a reason', own,
    format($q$SELECT public.reject_commission_claim(%L, '  ')$q$, v_claim));
  PERFORM pg_temp.sc_value('OK owner rejects a claim with a reason', own,
    format($q$SELECT 'done' FROM (SELECT public.reject_commission_claim(%L, 'We already knew them')) s$q$, v_claim), 'done');
  PERFORM pg_temp.sc_value('OK referrer disputes the rejection', ref,
    format($q$SELECT 'done' FROM (SELECT public.dispute_commission_claim(%L, 'I introduced them')) s$q$, v_claim), 'done');
  PERFORM pg_temp.sc_value('OK owner approves the disputed claim after all', own,
    format($q$SELECT 'done' FROM (SELECT public.approve_commission_claim(%L, NULL)) s$q$, v_claim), 'done');
  PERFORM pg_temp.sc_blocked('Owner approves more claims than the commission allows', own,
    format($q$SELECT public.approve_commission_claim(%L, NULL)$q$, (SELECT id FROM public.commission_claims WHERE project_id = P2 AND referrer_id = u_inv)));
  PERFORM pg_temp.sc_value('OK both sides were notified of reject, dispute and approve', NULL,
    format($q$SELECT string_agg(type, ',' ORDER BY type) FROM public.notifications WHERE (user_id = %L AND type IN ('commission_rejected', 'commission_approved')) OR (user_id = %L AND title LIKE '%%disputed')$q$, u_ref, u_owner), 'commission_approved,commission_approved,commission_claim,commission_rejected');
  PERFORM pg_temp.sc_value('OK member lists own claims with the project title', ref,
    $q$SELECT string_agg(project_title || ':' || status, ', ' ORDER BY project_title, status) FROM public.my_commission_claims() WHERE my_role = 'referrer'$q$, 'SC open project:approved, SC second project:approved, SC second project:rejected');
  PERFORM pg_temp.sc_value('Member cannot list anyone else''s claims', str,
    $q$SELECT count(*)::text FROM public.my_commission_claims()$q$, '0');
  -- 14: sc-owner recruited sc-referrer, so nobody is owed the recruiter's share;
  -- sc-stranger recruited sc-invitee and is.
  PERFORM pg_temp.sc_assert('OK owner is not charged a recruiter''s share when there is no recruiter to pay',
    format($q$SELECT total_cents = referrer_cents + platform_cents AND total_cents = 42500 AND upline_id IS NULL AND upline_cents_actual = 0 FROM public.commission_claims WHERE id = %L$q$, v_claim));
  PERFORM pg_temp.sc_assert('OK the recruiter''s share is still charged when there is one',
    format($q$SELECT total_cents = 50000 AND upline_cents_actual = 7500 AND upline_id = %L FROM public.commission_claims WHERE project_id = %L AND referrer_id = %L$q$, u_str, P2, u_inv));
  PERFORM pg_temp.sc_as(NULL);
  UPDATE public.post_commissions SET max_claims = 2 WHERE project_id = P2;
  PERFORM pg_temp.sc_value('OK owner approves a second claim when the commission allows two', own,
    format($q$SELECT 'done' FROM (SELECT public.approve_commission_claim(%L, NULL)) s$q$, (SELECT id FROM public.commission_claims WHERE project_id = P2 AND referrer_id = u_inv)), 'done');
  PERFORM pg_temp.sc_value('OK recruiter sees own share without the referred person''s name', str,
    $q$SELECT string_agg(amount_cents || ' ' || coalesce(referred_name, 'no name'), ',') FROM public.my_commission_claims() WHERE my_role = 'upline'$q$, '7500 no name');
  PERFORM pg_temp.sc_as(NULL);
  UPDATE public.post_commissions SET max_claims = 1 WHERE project_id = P2;
  UPDATE public.commission_claims SET status = 'charging' WHERE id = v_claim;
  UPDATE public.commission_claims SET status = 'paid' WHERE id = v_claim;
  PERFORM pg_temp.sc_assert('OK paying the last allowed claim closes the commission',
    format($q$SELECT NOT is_active FROM public.post_commissions WHERE project_id = %L$q$, P2));
  EXCEPTION WHEN OTHERS THEN   -- before 08/13: no such status or functions
    PERFORM pg_temp.sc_as(NULL);
    PERFORM pg_temp.sc_record('Claim decisions are installed (13_commission_claims.sql)', false, 'ERROR: ' || SQLERRM);
  END;

  -- F6 — projects, members, invites, bids
  PERFORM pg_temp.sc_blocked('F6 member joins another''s project directly', str,
    format($q$INSERT INTO public.project_members (project_id, user_id, role, status) VALUES (%L, %L, 'architect', 'accepted')$q$, P, u_str));
  PERFORM pg_temp.sc_blocked('F6 member invites people to another''s project', str,
    format($q$INSERT INTO public.invites (project_id, sender_id, email, role) VALUES (%L, %L, 'friend@example.com', 'architect')$q$, P, u_str));
  PERFORM pg_temp.sc_blocked('F6 member accepts an invite sent to someone else', str,
    $q$SELECT public.accept_invite('sc-invite-token-0001')$q$);
  PERFORM pg_temp.sc_blocked('F6 sender redirects an invite to another email', own,
    format($q$UPDATE public.invites SET email = 'attacker@example.com' WHERE id = %L$q$, inv_id));

  PERFORM pg_temp.sc_value('OK owner invites to own project', own,
    format($q$WITH x AS (INSERT INTO public.invites (project_id, sender_id, email, role) VALUES (%L, %L, 'colleague@example.com', 'surveyor') RETURNING 1) SELECT count(*)::text FROM x$q$, P, u_owner), '1');
  PERFORM pg_temp.sc_value('OK invitee accepts own invite', inv,
    $q$SELECT (public.accept_invite('sc-invite-token-0001') IS NOT NULL)::text$q$, 'true');
  PERFORM pg_temp.sc_assert('OK invitee is now an accepted member',
    format($q$SELECT EXISTS (SELECT 1 FROM public.project_members WHERE project_id = %L AND user_id = %L AND status = 'accepted')$q$, P, u_inv));
  PERFORM pg_temp.sc_blocked('F6 member moves own membership to another project', inv,
    format($q$UPDATE public.project_members SET project_id = %L WHERE user_id = public.my_user_id()$q$, Q));
  PERFORM pg_temp.sc_value('OK member links invites sent to own email', str,
    format($q$SELECT public.link_pending_invites_for_email(%L, 'ignored@example.com')::text$q$, u_str), '1');
  PERFORM pg_temp.sc_blocked('F6 member links another member''s invites', str,
    format($q$SELECT public.link_pending_invites_for_email(%L, %L)$q$, u_inv, inv));

  -- Invite inbox (15_invite_inbox.sql): sc-stranger and sc-newbie are invited to P2 (invite-only)
  PERFORM pg_temp.sc_assert('OK signing up links the invite but leaves the decision to the member',
    format($q$SELECT status::text = 'pending' AND recipient_id = %L FROM public.invites WHERE token = 'sc-invite-token-0003'$q$, u_str));
  PERFORM pg_temp.sc_value('OK invited member sees the invite with the brief and sender', str,
    $q$SELECT string_agg(project_title || ' / ' || sender_name || ' / ' || state || ' / ' || can_bid, ',') FROM public.my_invites()$q$, 'SC second project / SC owner / open / false');
  PERFORM pg_temp.sc_blocked('Invited member bids before accepting', str,
    format($q$INSERT INTO public.bids (project_id, bidder_id, proposal) VALUES (%L, %L, 'early')$q$, P2, u_str));
  PERFORM pg_temp.sc_blocked('Invited member extends the invite''s expiry directly', str,
    $q$UPDATE public.invites SET expires_at = now() + interval '1 year' WHERE token = 'sc-invite-token-0003'$q$);
  PERFORM pg_temp.sc_blocked('Member declines an invite sent to someone else', str,
    $q$SELECT public.decline_invite('sc-invite-token-0002')$q$);
  PERFORM pg_temp.sc_value('OK invited member accepts', str,
    $q$SELECT (public.accept_invite('sc-invite-token-0003') IS NOT NULL)::text$q$, 'true');
  PERFORM pg_temp.sc_value('OK accepted member bids on an invite-only brief', str,
    format($q$WITH x AS (INSERT INTO public.bids (project_id, bidder_id, proposal) VALUES (%L, %L, 'invited') RETURNING status) SELECT status::text FROM x$q$, P2, u_str), 'submitted');
  PERFORM pg_temp.sc_value('OK invited member declines', newb,
    $q$SELECT 'done' FROM (SELECT public.decline_invite('sc-invite-token-0002')) s$q$, 'done');
  PERFORM pg_temp.sc_blocked('Declined invite is accepted later', newb,
    $q$SELECT public.accept_invite('sc-invite-token-0002')$q$);
  PERFORM pg_temp.sc_blocked('Uninvited member bids on an invite-only brief', inv,
    format($q$INSERT INTO public.bids (project_id, bidder_id, proposal) VALUES (%L, %L, 'uninvited')$q$, P2, u_inv));
  PERFORM pg_temp.sc_value('OK owner is told who accepted and declined', NULL,
    format($q$SELECT string_agg(type, ',' ORDER BY type) FROM public.notifications WHERE user_id = %L AND type LIKE 'invite_%%' AND body LIKE '%%SC second project%%'$q$, u_owner), 'invite_accepted,invite_declined');

  PERFORM pg_temp.sc_blocked('F6 bidder accepts own bid', str,
    format($q$UPDATE public.bids SET status = 'accepted' WHERE id = %L$q$, B));
  PERFORM pg_temp.sc_blocked('F6 owner rewrites a bid amount', own,
    format($q$UPDATE public.bids SET amount = 1 WHERE id = %L$q$, B));
  PERFORM pg_temp.sc_value('OK owner shortlists a bid', own,
    format($q$WITH x AS (UPDATE public.bids SET status = 'shortlisted', reviewed_at = now() WHERE id = %L RETURNING 1) SELECT count(*)::text FROM x$q$, B), '1');
  PERFORM pg_temp.sc_value('OK bidder withdraws own bid (app payload)', str,
    format($q$WITH x AS (UPDATE public.bids SET status = 'withdrawn', reviewed_at = now(), updated_at = now() WHERE id = %L RETURNING 1) SELECT count(*)::text FROM x$q$, B), '1');

  PERFORM pg_temp.sc_blocked('F6 owner self-verifies project authority', own,
    format($q$UPDATE public.projects SET authority_post_verified = true WHERE id = %L$q$, P));
  PERFORM pg_temp.sc_blocked('F6 owner changes LinqSync fee after publish', own,
    format($q$UPDATE public.projects SET linqsync_fee_pct = 0 WHERE id = %L$q$, P));
  PERFORM pg_temp.sc_blocked('F6 LinqSync fee above 100 percent', own,
    format($q$INSERT INTO public.projects (owner_id, title, project_type, status, linqsync_fee_pct) VALUES (%L, 'SC bad fee', 'commercial', 'active', 150)$q$, u_owner));
  PERFORM pg_temp.sc_value('OK publish with authority document (flag forced false)', own,
    format($q$WITH x AS (INSERT INTO public.projects (owner_id, title, project_type, status, authority_post_verified, linqsync_fee_pct)
              VALUES (%L, 'SC published', 'commercial', 'active', true, 8) RETURNING authority_post_verified)
              SELECT authority_post_verified::text FROM x$q$, u_owner), 'false');
  PERFORM pg_temp.sc_blocked('F6 Tier 2 member attaches commission to another''s project', ref,
    format($q$INSERT INTO public.post_commissions (project_id, owner_id, total_cents) VALUES (%L, %L, 1000)$q$, Q, u_ref));
  PERFORM pg_temp.sc_value('OK owner attaches commission to own project', own,
    format($q$WITH x AS (INSERT INTO public.post_commissions (project_id, owner_id, total_cents) VALUES (%L, %L, 5000) RETURNING 1) SELECT count(*)::text FROM x$q$, P3, u_owner), '1');

  -- F7 — anonymous read exposure
  PERFORM pg_temp.sc_blocked('F7 anon reads member emails', 'anon',
    $q$SELECT email FROM public.users$q$);
  PERFORM pg_temp.sc_blocked('F7 anon reads referral tree', 'anon',
    $q$SELECT * FROM public.referral_tree$q$);
  PERFORM pg_temp.sc_value('OK anon reads public profiles', 'anon',
    format($q$SELECT count(*)::text FROM public.public_profiles WHERE id = %L$q$, u_owner), '1');
  PERFORM pg_temp.sc_value('OK anon reads an open-bids project (public brief)', 'anon',
    format($q$SELECT count(*)::text FROM public.projects WHERE id = %L$q$, P), '1');
  PERFORM pg_temp.sc_assert('F7 public_profiles exposes no email or billing columns',
    $q$SELECT NOT EXISTS (SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'public_profiles'
         AND column_name IN ('email', 'auth_id', 'referral_code', 'referred_by', 'membership_tier', 'stripe_connect_account_id'))$q$);

  -- Server-only functions and tables
  -- Arguments are valid, so each call would succeed if the member were allowed to make it.
  PERFORM pg_temp.sc_blocked('Member calls admin_set_commission_rate', str,
    $q$SELECT public.admin_set_commission_rate(5::smallint, 1.5::numeric, NULL::uuid)$q$);
  PERFORM pg_temp.sc_blocked('Member calls process_referral_earnings', str,
    format($q$SELECT public.process_referral_earnings(%L, 'in_sc_0001', 1000)$q$, pg_temp.sc_id('SUB')));
  PERFORM pg_temp.sc_blocked('Member calls run_monthly_payout_batch', str,
    $q$SELECT count(*) FROM public.run_monthly_payout_batch(current_date - 30, current_date)$q$);
  PERFORM pg_temp.sc_blocked('Member calls mark_invites_responded_for_email', str,
    format($q$SELECT public.mark_invites_responded_for_email(%L, 'x@example.com')$q$, P));
  PERFORM pg_temp.sc_blocked('Member inserts a Tier 2 payment', str,
    format($q$INSERT INTO public.tier_2_payments (user_id, status, amount_cents) VALUES (%L, 'paid', 25000)$q$, u_str));
  PERFORM pg_temp.sc_blocked('Member marks own Tier 2 payment paid', str,
    $q$UPDATE public.tier_2_payments SET status = 'paid' WHERE stripe_checkout_session_id = 'cs_test_sc_0001'$q$);
  PERFORM pg_temp.sc_value('OK member reads own Tier 2 payments', str,
    $q$SELECT count(*)::text FROM public.tier_2_payments WHERE stripe_checkout_session_id = 'cs_test_sc_0001'$q$, '1');
  PERFORM pg_temp.sc_value('Member cannot read others'' Tier 2 payments', ref,
    $q$SELECT count(*)::text FROM public.tier_2_payments WHERE stripe_checkout_session_id = 'cs_test_sc_0001'$q$, '0');
  PERFORM pg_temp.sc_blocked('Anon inserts guest response directly', 'anon',
    format($q$INSERT INTO public.guest_responses (project_id, message) VALUES (%L, 'spam')$q$, P));

  -- Brief visibility (collaboration room → Settings): owner only.
  PERFORM pg_temp.sc_blocked('Member opens another''s brief for bids', str,
    format($q$UPDATE public.projects SET visibility = 'open_bids' WHERE id = %L$q$, P3));
  PERFORM pg_temp.sc_value('OK owner opens own brief for bids', own,
    format($q$WITH x AS (UPDATE public.projects SET visibility = 'open_bids' WHERE id = %L RETURNING visibility) SELECT visibility::text FROM x$q$, P3), 'open_bids');
  PERFORM pg_temp.sc_value('OK owner makes the brief invite-only again', own,
    format($q$WITH x AS (UPDATE public.projects SET visibility = 'invite_only' WHERE id = %L RETURNING visibility) SELECT visibility::text FROM x$q$, P3), 'invite_only');

  -- F8 — members' private data (11_member_privacy.sql)
  PERFORM pg_temp.sc_value('F8 member cannot read any other member''s users row', str,
    format($q$SELECT count(*)::text FROM public.users WHERE id <> %L$q$, u_str), '0');
  PERFORM pg_temp.sc_value('OK member reads own full row', str,
    format($q$SELECT email FROM public.users WHERE id = %L$q$, u_str), str);
  PERFORM pg_temp.sc_value('OK member finds other members in public_profiles', str,
    format($q$SELECT full_name FROM public.public_profiles WHERE id = %L$q$, u_owner), 'SC owner');
  PERFORM pg_temp.sc_value('OK owner sees own recruit in the referral tree', own,
    format($q$SELECT member_name FROM public.referral_tree WHERE member_id = %L AND level = 1$q$, u_ref), 'SC referrer');
  PERFORM pg_temp.sc_value('F8 member cannot read another member''s referral tree', str,
    format($q$SELECT count(*)::text FROM public.referral_tree WHERE earner_id <> %L$q$, u_str), '0');
  PERFORM pg_temp.sc_value('OK invite to a member''s email is linked to that member', own,
    format($q$WITH x AS (INSERT INTO public.invites (project_id, sender_id, email, role) VALUES (%L, %L, ' SC-Referrer@security-check.invalid', 'surveyor') RETURNING recipient_id) SELECT recipient_id::text FROM x$q$, P2, u_owner), u_ref::text);
  PERFORM pg_temp.sc_value('F8 sender cannot point an invite at another member', own,
    format($q$WITH x AS (INSERT INTO public.invites (project_id, sender_id, recipient_id, email, role) VALUES (%L, %L, %L, 'nobody@example.com', 'surveyor') RETURNING recipient_id) SELECT coalesce(recipient_id::text, 'none') FROM x$q$, P2, u_owner, u_str), 'none');
  PERFORM pg_temp.sc_as(NULL);
  UPDATE public.projects SET attachments = ARRAY[(SELECT auth_id::text FROM public.users WHERE id = u_owner) || '/plan.pdf'] WHERE id = P2;
  INSERT INTO public.project_members (project_id, user_id, role, status) VALUES (P2, u_ref, 'architect', 'accepted') ON CONFLICT DO NOTHING;
  PERFORM pg_temp.sc_value('OK accepted project member can open the owner''s attachment', ref,
    format($q$SELECT public.can_read_project_attachment(p.attachments[1])::text FROM public.projects p WHERE p.id = %L$q$, P2), 'true');
  PERFORM pg_temp.sc_value('F8 non-member cannot open the owner''s attachment', newb,
    format($q$SELECT public.can_read_project_attachment(%L)::text$q$, (SELECT attachments[1] FROM public.projects WHERE id = P2)), 'false');

  -- Tracked share links (12_share_link_credit.sql): sc-referrer shares project P
  PERFORM pg_temp.sc_value('OK Tier 2 member gets one stable share tag per project', ref,
    format($q$SELECT (public.get_or_create_share_tag(%1$L, NULL) = public.get_or_create_share_tag(%1$L, NULL))::text$q$, P), 'true');
  PERFORM pg_temp.sc_blocked('Tier 1 member gets a commission share tag', str,
    format($q$SELECT public.get_or_create_share_tag(%L, NULL)$q$, P));
  PERFORM pg_temp.sc_blocked('Member inserts a share link with made-up counters', ref,
    format($q$INSERT INTO public.tagged_share_links (project_id, member_id, click_count) VALUES (%L, %L, 999)$q$, Q, u_ref));
  PERFORM pg_temp.sc_value('Bid cannot be created already accepted', newb,
    format($q$WITH x AS (INSERT INTO public.bids (project_id, bidder_id, proposal, status, reviewed_at) SELECT %L, public.my_user_id(), 'pre-accepted', 'accepted', now() RETURNING status, reviewed_at) SELECT status || ' ' || (reviewed_at IS NULL) FROM x$q$, P), 'submitted true');
  BEGIN
  PERFORM pg_temp.sc_as(NULL);
  INSERT INTO public.tagged_share_links (project_id, member_id) VALUES (P, u_ref), (P2, u_ref), (P, u_owner) ON CONFLICT DO NOTHING;
  v_tag   := (SELECT tag FROM public.tagged_share_links WHERE project_id = P  AND member_id = u_ref);
  v_other := (SELECT tag FROM public.tagged_share_links WHERE project_id = P2 AND member_id = u_ref);
  v_own   := (SELECT tag FROM public.tagged_share_links WHERE project_id = P  AND member_id = u_owner);

  PERFORM pg_temp.sc_value('OK bid through a shared link credits the sharer, not who the bidder names', inv,
    format($q$WITH x AS (INSERT INTO public.bids (project_id, bidder_id, proposal, referral_tag, referrer_id) VALUES (%L, %L, 'via link', %L, %L) RETURNING referrer_id) SELECT referrer_id::text FROM x$q$, P, u_inv, v_tag, u_str), u_ref::text);
  PERFORM pg_temp.sc_value('Sharer gets no credit for their own bid', ref,
    format($q$WITH x AS (INSERT INTO public.bids (project_id, bidder_id, proposal, referral_tag) VALUES (%L, %L, 'self', %L) RETURNING referrer_id, referral_tag) SELECT coalesce(referrer_id::text, referral_tag, 'none') FROM x$q$, P, u_ref, v_tag), 'none');
  PERFORM pg_temp.sc_blocked('Bidder changes the referral credit on own bid', inv,
    format($q$UPDATE public.bids SET referrer_id = %L WHERE project_id = %L AND bidder_id = %L$q$, u_str, P, u_inv));
  PERFORM pg_temp.sc_blocked('Owner removes the referral credit from a bid', own,
    format($q$UPDATE public.bids SET referrer_id = NULL, referral_tag = NULL WHERE project_id = %L AND bidder_id = %L$q$, P, u_inv));

  -- Guest responses and views are written by the edge functions (service role).
  PERFORM pg_temp.sc_as(NULL);
  INSERT INTO public.guest_responses (project_id, responder_name, responder_email, message, referral_tag) VALUES
    (P, 'via',   'sc-g1@example.com', 'x', v_tag),
    (P, 'other', 'sc-g2@example.com', 'x', v_other),
    (P, 'owner', 'sc-g3@example.com', 'x', v_own),
    (P, 'self',  upper(ref),          'x', v_tag),
    (P, 'fake',  'sc-g4@example.com', 'x', 'ffffffffff');
  INSERT INTO public.project_brief_views (project_id, ip_hash, referral_tag) VALUES (P, 'sc-ip-1', v_tag);
  INSERT INTO public.project_brief_views (project_id, ip_hash, referral_tag) VALUES (P, 'sc-ip-1', v_tag);
  INSERT INTO public.project_brief_views (project_id, ip_hash, referral_tag) VALUES (P, 'sc-ip-2', v_tag);
  INSERT INTO public.project_brief_views (project_id, ip_hash, referral_tag) VALUES (P, 'sc-ip-3', v_other);
  PERFORM pg_temp.sc_assert('OK guest response through a shared link credits the sharer',
    format($q$SELECT referrer_id = %L FROM public.guest_responses WHERE responder_email = 'sc-g1@example.com'$q$, u_ref));
  PERFORM pg_temp.sc_assert('No credit for another project''s tag, the owner''s tag, the sharer''s own email or a fake tag',
    format($q$SELECT count(*) = 4 AND bool_and(referrer_id IS NULL AND referral_tag IS NULL) FROM public.guest_responses WHERE project_id = %L AND responder_name IN ('other', 'owner', 'self', 'fake')$q$, P));
  PERFORM pg_temp.sc_value('OK sharer sees own link counts (repeat opens counted once)', ref,
    format($q$SELECT click_count || ' opens, ' || response_count || ' response, ' || bid_count || ' bid' FROM public.tagged_share_links WHERE project_id = %L$q$, P), '2 opens, 1 response, 1 bid');
  PERFORM pg_temp.sc_value('Member cannot see another member''s share links', str,
    $q$SELECT count(*)::text FROM public.tagged_share_links$q$, '0');
  PERFORM pg_temp.sc_value('OK owner sees who referred a bidder, by name only', own,
    format($q$SELECT pr.full_name FROM public.bids b JOIN public.public_profiles pr ON pr.id = b.referrer_id WHERE b.project_id = %L AND b.bidder_id = %L$q$, P, u_inv), 'SC referrer');
  PERFORM pg_temp.sc_blocked('Owner reassigns the referral credit on a response', own,
    $q$UPDATE public.guest_responses SET referrer_id = NULL, referral_tag = NULL WHERE responder_email = 'sc-g1@example.com'$q$);
  PERFORM pg_temp.sc_value('OK owner still updates a credited response', own,
    $q$WITH x AS (UPDATE public.guest_responses SET owner_notes = 'call back' WHERE responder_email = 'sc-g1@example.com' RETURNING 1) SELECT count(*)::text FROM x$q$, '1');
  EXCEPTION WHEN OTHERS THEN   -- before 12: the credit columns do not exist
    PERFORM pg_temp.sc_as(NULL);
    PERFORM pg_temp.sc_record('Share-link credit is installed (12_share_link_credit.sql)', false, 'ERROR: ' || SQLERRM);
  END;

  -- Structural checks
  PERFORM pg_temp.sc_assert('Every SECURITY DEFINER function pins search_path',
    $q$SELECT NOT EXISTS (
       SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.prosecdef
         AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}'::text[])) c(s) WHERE c.s LIKE 'search_path=%'))$q$);
  PERFORM pg_temp.sc_assert('Referral and analytics views run as the caller',
    $q$SELECT bool_and(coalesce(c.reloptions, '{}'::text[]) @> ARRAY['security_invoker=true'])
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relname IN ('brief_analytics', 'referral_tree', 'referral_dashboard',
                           'downline_summary', 'commission_analytics', 'full_earnings')$q$);
  PERFORM pg_temp.sc_assert('tier_2_payments has RLS enabled',
    $q$SELECT relrowsecurity FROM pg_class WHERE oid = 'public.tier_2_payments'::regclass$q$);
  -- Edge functions use the service-role key: it bypasses RLS but still needs
  -- table privileges (new Supabase projects no longer grant them by default).
  PERFORM pg_temp.sc_assert('OK service role (edge functions) can read and write every app table',
    $q$SELECT bool_and(has_table_privilege('service_role', c.oid, 'SELECT')
                   AND has_table_privilege('service_role', c.oid, 'INSERT')
                   AND has_table_privilege('service_role', c.oid, 'UPDATE')
                   AND has_table_privilege('service_role', c.oid, 'DELETE'))
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'$q$);
  PERFORM pg_temp.sc_assert('Realtime publishes messages and notifications (10_realtime.sql)',
    $q$SELECT count(*) = 2 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
         AND tablename IN ('messages', 'notifications')$q$);
  PERFORM pg_temp.sc_assert('Every table the API roles can reach has RLS enabled',
    $q$SELECT NOT EXISTS (
       SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity
         AND (has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
              OR has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')))$q$);
END $checks$;


-- ── Account deletion (09_account_deletion.sql) — runs last: deletes sc-owner ──
DO $deletion$
DECLARE
  d     text := '@security-check.invalid';
  str   text := 'sc-stranger@security-check.invalid';
  v_old uuid;
BEGIN
  PERFORM pg_temp.sc_blocked('Member calls retire_member_profile', str,
    format($q$SELECT public.retire_member_profile(%L)$q$, pg_temp.sc_id('referrer')));

  -- A brand-new account with no history: profile and card disappear.
  PERFORM pg_temp.sc_as(NULL);
  INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
  VALUES (gen_random_uuid(), 'sc-leaver' || d, '{"full_name":"SC leaver"}', 'authenticated', 'authenticated');
  INSERT INTO pg_temp._sc_ids SELECT 'leaver', id FROM public.users WHERE email = 'sc-leaver' || d;
  DELETE FROM auth.users WHERE email = 'sc-leaver' || d;
  PERFORM pg_temp.sc_assert('OK deleting a new account removes its profile and card',
    format($q$SELECT %L::uuid IS NOT NULL
                 AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = %L)
                 AND NOT EXISTS (SELECT 1 FROM public.professional_cards WHERE user_id = %L)$q$,
           pg_temp.sc_id('leaver'), pg_temp.sc_id('leaver'), pg_temp.sc_id('leaver')));

  -- An account other records depend on (sc-owner owns projects and claims).
  v_old := pg_temp.sc_id('owner');
  DELETE FROM auth.users WHERE email = 'sc-owner' || d;
  PERFORM pg_temp.sc_assert('OK deleting an account with history keeps its records but retires it',
    format($q$SELECT EXISTS (SELECT 1 FROM public.users
                              WHERE id = %1$L AND NOT is_active AND email LIKE 'deleted-%%@deleted.invalid')
                 AND EXISTS (SELECT 1 FROM public.projects WHERE owner_id = %1$L)
                 AND EXISTS (SELECT 1 FROM public.commission_claims WHERE owner_id = %1$L)$q$, v_old));
  PERFORM pg_temp.sc_value('Deleted account disappears from public profiles and cards', 'anon',
    format($q$SELECT ((SELECT count(*) FROM public.public_profiles WHERE id = %1$L)
                     + (SELECT count(*) FROM public.professional_cards WHERE user_id = %1$L))::text$q$, v_old),
    '0');

  -- The freed email can sign up again and gets a fresh, active profile.
  PERFORM pg_temp.sc_as(NULL);
  BEGIN
    INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role)
    VALUES (gen_random_uuid(), 'sc-owner' || d, '{"full_name":"SC owner again"}', 'authenticated', 'authenticated');
    PERFORM pg_temp.sc_assert('OK the email of a deleted account can sign up again',
      format($q$SELECT EXISTS (SELECT 1 FROM public.users
                                WHERE email = 'sc-owner@security-check.invalid' AND is_active AND id <> %L)$q$, v_old));
  EXCEPTION WHEN OTHERS THEN   -- before 09: the old profile still holds the email
    PERFORM pg_temp.sc_as(NULL);
    PERFORM pg_temp.sc_record('OK the email of a deleted account can sign up again', false, 'ERROR: ' || SQLERRM);
  END;
END $deletion$;


-- ── Report (always rolls back) ───────────────────────────────────────────────
DO $report$
DECLARE
  v_total  int;
  v_failed int;
  v_lines  text;
BEGIN
  PERFORM pg_temp.sc_as(NULL);
  SELECT count(*),
         count(*) FILTER (WHERE NOT passed),
         string_agg(format('%s  %s%s', CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END, label,
                           CASE WHEN detail IS NULL THEN '' ELSE '  — ' || detail END),
                    E'\n' ORDER BY n)
  INTO v_total, v_failed, v_lines
  FROM pg_temp._sc_results;

  IF v_failed > 0 THEN
    RAISE EXCEPTION E'SECURITY CHECKS FAILED: % of % (all test data rolled back)\n%', v_failed, v_total, v_lines;
  END IF;
  RAISE EXCEPTION E'SECURITY CHECKS PASSED: %/% (this error is expected — it rolls back all test data)\n%', v_total, v_total, v_lines;
END $report$;

ROLLBACK;
