-- =============================================================================
--  LINQSYNC — 08_security_hardening.sql
-- =============================================================================
--  Closes the access-control holes found in the December 2026 security review.
--  Each section maps to a finding in docs/SECURITY_AUDIT.md.
--
--  Run AFTER every earlier file (01–07, fix_*.sql and the sql/*.sql patches,
--  in particular two_tier_free_model.sql, project_authority_confirmation.sql,
--  stripe_pay_per_use.sql and invite_status_on_response.sql).
--
--  • Idempotent: safe to re-run. Every object is created with CREATE OR REPLACE
--    or preceded by DROP ... IF EXISTS.
--  • Atomic: wrapped in one transaction — it either applies fully or not at all.
--  • Does not edit or drop data.
--  • Verify afterwards with sql/tests/security_checks.sql.
--
--  "Privileged" below means a request that does NOT come from an app user:
--  the service-role key (edge functions), the SQL Editor, pg_cron, or the
--  auth.users signup trigger. App users are the PostgREST roles anon and
--  authenticated — including when they call a SECURITY DEFINER function.
-- =============================================================================

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
--  0. PRECONDITIONS — fail fast with a clear message instead of half-applying
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_missing text[] := '{}';
  v_col record;
BEGIN
  FOR v_col IN
    SELECT * FROM (VALUES
      ('users', 'membership_tier',            'sql/two_tier_free_model.sql'),
      ('users', 'tier_2_expires_at',          'sql/two_tier_free_model.sql'),
      ('users', 'stripe_connect_account_id',  'sql/stripe_pay_per_use.sql'),
      ('projects', 'authority_post_verified', 'sql/project_authority_confirmation.sql'),
      ('projects', 'linqsync_fee_pct',        'sql/two_tier_free_model.sql'),
      ('projects', 'fee_agreement_accepted',  'sql/two_tier_free_model.sql'),
      ('commission_claims', 'status',         '07_post_commissions.sql'),
      ('guest_responses', 'ip_hash',          '05_chunks_and_guest_responses.sql'),
      ('tier_2_payments', 'stripe_checkout_session_id', 'sql/two_tier_free_model.sql')
    ) AS t(tbl, col, src)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = v_col.tbl AND column_name = v_col.col
    ) THEN
      v_missing := v_missing || format('%s.%s (run %s)', v_col.tbl, v_col.col, v_col.src);
    END IF;
  END LOOP;

  IF to_regprocedure('public.is_tier_2_member()') IS NULL THEN
    v_missing := v_missing || 'function is_tier_2_member() (run sql/two_tier_free_model.sql)'::text;
  END IF;

  IF cardinality(v_missing) > 0 THEN
    RAISE EXCEPTION '08_security_hardening: missing prerequisites: %', array_to_string(v_missing, '; ');
  END IF;
END $$;


-- New claim status used by charge-commission-claim as an atomic lock
-- (approved → charging → paid). Only referenced inside function bodies below,
-- so it is safe to add inside this transaction.
ALTER TYPE public.claim_status ADD VALUE IF NOT EXISTS 'charging';


-- ─────────────────────────────────────────────────────────────────────────────
--  0b. DATA API GRANTS
--      Supabase projects created recently no longer give the API roles
--      (anon, authenticated, service_role) SELECT/INSERT/UPDATE/DELETE on new
--      public tables — only TRUNCATE/REFERENCES/TRIGGER. The app relies on RLS
--      for row access (every table below has RLS and policies), so grant the
--      row privileges explicitly. Sections 3, 4, 8 and 9 then narrow them again
--      (users and views from anon, claim inserts, tier_2_payments writes).
--      On older projects that granted ALL by default this is a no-op.
--      Explicit list on purpose: re-running this file must never expose a
--      table added later — grant new tables in their own migration.
-- ─────────────────────────────────────────────────────────────────────────────
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.bids,
  public.card_views,
  public.commission_claim_charges,
  public.commission_claims,
  public.commission_payouts,
  public.connections,
  public.guest_responses,
  public.invites,
  public.messages,
  public.notifications,
  public.post_commissions,
  public.professional_cards,
  public.project_brief_views,
  public.project_chunks,
  public.project_members,
  public.project_posting_charges,
  public.projects,
  public.referral_commission_rates,
  public.referral_earnings,
  public.referral_payouts,
  public.subscriptions,
  public.tagged_share_links,
  public.tier_2_payments,
  public.users
TO anon, authenticated, service_role;

-- Read-only analytics views (security_invoker, see section 8).
GRANT SELECT ON TABLE
  public.brief_analytics,
  public.commission_analytics,
  public.downline_summary,
  public.full_earnings,
  public.referral_dashboard,
  public.referral_tree
TO authenticated, service_role;


-- ─────────────────────────────────────────────────────────────────────────────
--  1. HELPERS
-- ─────────────────────────────────────────────────────────────────────────────

-- True for service role, SQL Editor, cron and the auth signup trigger.
-- False for any request made by an app user (anon / authenticated), even when
-- that user is executing a SECURITY DEFINER function.
CREATE OR REPLACE FUNCTION public.request_is_privileged()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT NOT (
    coalesce(auth.role(), '') IN ('anon', 'authenticated')
    OR (session_user::text = 'authenticator' AND coalesce(auth.role(), '') <> 'service_role')
  );
$$;

-- Caller's sign-in email (lower-cased), read from auth.users, never from client input.
CREATE OR REPLACE FUNCTION public.my_auth_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT lower(trim(email)) FROM auth.users WHERE id = auth.uid();
$$;

-- Re-assert the RLS helpers from fix_projects_rls_recursion.sql (unchanged
-- logic) so the policies below can rely on them.
CREATE OR REPLACE FUNCTION public.is_project_owner(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    INNER JOIN public.users u ON u.id = p.owner_id
    WHERE p.id = p_project_id
      AND u.auth_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_project_member(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.project_members pm
    INNER JOIN public.users u ON u.id = pm.user_id
    WHERE pm.project_id = p_project_id
      AND u.auth_id = auth.uid()
      AND pm.status = 'accepted'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_open_bids_project(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    WHERE p.id = p_project_id
      AND p.visibility = 'open_bids'
      AND p.status IN ('active', 'draft')
  );
$$;


-- ─────────────────────────────────────────────────────────────────────────────
--  2. USERS — privileged columns (finding F1: self-granted Tier 2)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.protect_user_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER            -- needs to read auth.users for the caller's email
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_email text;
BEGIN
  IF public.request_is_privileged() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NULL OR NEW.auth_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'You can only create your own profile'
        USING ERRCODE = '42501';
    END IF;

    SELECT email INTO v_auth_email FROM auth.users WHERE id = auth.uid();
    IF v_auth_email IS NULL THEN
      RAISE EXCEPTION 'Your account has no email address'
        USING ERRCODE = '42501';
    END IF;

    -- Server-controlled values: whatever the client sent is replaced.
    NEW.email                     := v_auth_email;
    NEW.membership_tier           := 'tier_1';
    NEW.tier_2_activated_at       := NULL;
    NEW.tier_2_expires_at         := NULL;
    NEW.is_verified               := false;
    NEW.is_active                 := true;
    NEW.stripe_connect_account_id := NULL;
    NEW.referral_code             := substr(md5(gen_random_uuid()::text), 1, 8);

    IF NEW.referred_by IS NOT NULL AND NEW.referred_by = NEW.id THEN
      RAISE EXCEPTION 'You cannot refer yourself'
        USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
  END IF;

  -- UPDATE by an app user
  IF (NEW.id, NEW.auth_id, NEW.email, NEW.membership_tier, NEW.tier_2_activated_at,
      NEW.tier_2_expires_at, NEW.is_verified, NEW.is_active, NEW.referral_code,
      NEW.stripe_connect_account_id)
     IS DISTINCT FROM
     (OLD.id, OLD.auth_id, OLD.email, OLD.membership_tier, OLD.tier_2_activated_at,
      OLD.tier_2_expires_at, OLD.is_verified, OLD.is_active, OLD.referral_code,
      OLD.stripe_connect_account_id)
  THEN
    RAISE EXCEPTION 'Membership, verification, billing and identity fields can only be changed by LinqSync'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.referred_by IS DISTINCT FROM OLD.referred_by THEN
    IF OLD.referred_by IS NOT NULL THEN
      RAISE EXCEPTION 'Your referrer is already set and cannot be changed'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.referred_by = NEW.id THEN
      RAISE EXCEPTION 'You cannot refer yourself'
        USING ERRCODE = '42501';
    END IF;
    -- Block loops (A refers B, B then sets A as referrer) which would let a
    -- member earn upline commission on their own payments.
    IF EXISTS (
      WITH RECURSIVE upline AS (
        SELECT u.id, u.referred_by, 1 AS depth
        FROM public.users u WHERE u.id = NEW.referred_by
        UNION ALL
        SELECT u.id, u.referred_by, up.depth + 1
        FROM public.users u
        JOIN upline up ON u.id = up.referred_by
        WHERE up.depth < 50
      )
      SELECT 1 FROM upline WHERE id = NEW.id
    ) THEN
      RAISE EXCEPTION 'That referral would create a loop'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Pre-existing bug surfaced by sql/tests: the card trigger ran with the
-- caller's rights, so a member inserting their own profile row failed on
-- professional_cards RLS (that table has no INSERT policy). Run it with owner
-- rights; it only ever creates the card for the row being inserted.
CREATE OR REPLACE FUNCTION public.create_card_for_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.professional_cards (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_user_privileged_columns ON public.users;
CREATE TRIGGER protect_user_privileged_columns
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.protect_user_privileged_columns();

-- Policies: own-row writes only, with WITH CHECK on update.
DROP POLICY IF EXISTS "users_update_own" ON public.users;
CREATE POLICY "users_update_own"
  ON public.users FOR UPDATE
  TO authenticated
  USING (auth_id = auth.uid())
  WITH CHECK (auth_id = auth.uid());

DROP POLICY IF EXISTS "users_insert_own" ON public.users;
CREATE POLICY "users_insert_own"
  ON public.users FOR INSERT
  TO authenticated
  WITH CHECK (auth_id = auth.uid());


-- ─────────────────────────────────────────────────────────────────────────────
--  3. USERS — read exposure (finding F7: anon could read every email)
-- ─────────────────────────────────────────────────────────────────────────────
-- Anonymous visitors lose all access to the users table ...
REVOKE ALL ON TABLE public.users FROM anon;

-- ... and the directory read is limited to signed-in members.
-- (Follow-up, not in this pass: narrow the columns authenticated users can
--  read once the app's ~13 cross-user reads use safe columns only.)
DROP POLICY IF EXISTS "users_read_all" ON public.users;
CREATE POLICY "users_read_all"
  ON public.users FOR SELECT
  TO authenticated
  USING (is_active = true);

-- Public pages (card, brief, referral landing) read this view instead.
-- It deliberately runs with its owner's rights (security_invoker = false) so
-- anon can see these columns — and only these columns — of active members.
CREATE OR REPLACE VIEW public.public_profiles
WITH (security_invoker = false)
AS
SELECT
  u.id,
  u.full_name,
  u.role,
  u.specialty,
  u.firm_name,
  u.location,
  u.bio,
  u.avatar_url,
  u.linqsync_handle,
  u.years_experience,
  u.is_verified,
  u.licenses          -- shown on the public professional card
FROM public.users u
WHERE u.is_active = true;

COMMENT ON VIEW public.public_profiles IS
  'Safe, public subset of users for unauthenticated pages. Intentionally not security_invoker. See docs/SECURITY_AUDIT.md (F7).';

REVOKE ALL ON public.public_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.public_profiles TO anon, authenticated, service_role;


-- ─────────────────────────────────────────────────────────────────────────────
--  4. COMMISSION CLAIMS (findings F4: referrer approves own claim)
-- ─────────────────────────────────────────────────────────────────────────────
-- Claims are only created through submit_commission_claim().
DROP POLICY IF EXISTS "claims_insert_referrer" ON public.commission_claims;
REVOKE INSERT, DELETE, TRUNCATE ON public.commission_claims FROM anon, authenticated;

-- Owner reviews claims ...
DROP POLICY IF EXISTS "claims_update_owner" ON public.commission_claims;
CREATE POLICY "claims_update_owner"
  ON public.commission_claims FOR UPDATE
  TO authenticated
  USING (owner_id = public.my_user_id())
  WITH CHECK (owner_id = public.my_user_id());

-- ... and the referrer may only dispute a rejection.
DROP POLICY IF EXISTS "claims_update_referrer_dispute" ON public.commission_claims;
CREATE POLICY "claims_update_referrer_dispute"
  ON public.commission_claims FOR UPDATE
  TO authenticated
  USING (referrer_id = public.my_user_id() AND status = 'rejected')
  WITH CHECK (referrer_id = public.my_user_id() AND status = 'disputed');

-- Transition + immutability guard (defence in depth behind the policies).
CREATE OR REPLACE FUNCTION public.guard_commission_claim_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me uuid;
BEGIN
  IF public.request_is_privileged() THEN
    RETURN NEW;   -- service role drives approved → charging → paid
  END IF;

  v_me := public.my_user_id();

  IF (NEW.id, NEW.commission_id, NEW.project_id, NEW.owner_id, NEW.referrer_id,
      NEW.referrer_tag, NEW.referred_user_id, NEW.referred_name, NEW.referred_email,
      NEW.referred_role, NEW.total_cents, NEW.referrer_cents, NEW.upline_cents,
      NEW.platform_cents, NEW.upline_id, NEW.upline_cents_actual, NEW.claimed_at)
     IS DISTINCT FROM
     (OLD.id, OLD.commission_id, OLD.project_id, OLD.owner_id, OLD.referrer_id,
      OLD.referrer_tag, OLD.referred_user_id, OLD.referred_name, OLD.referred_email,
      OLD.referred_role, OLD.total_cents, OLD.referrer_cents, OLD.upline_cents,
      OLD.platform_cents, OLD.upline_id, OLD.upline_cents_actual, OLD.claimed_at)
  THEN
    RAISE EXCEPTION 'Claim amounts and parties cannot be changed'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF v_me = OLD.owner_id AND v_me IS DISTINCT FROM OLD.referrer_id
       AND OLD.status::text = 'pending' AND NEW.status::text IN ('approved', 'rejected') THEN
      NULL;  -- owner review
    ELSIF v_me = OLD.referrer_id
       AND OLD.status::text = 'rejected' AND NEW.status::text = 'disputed' THEN
      NULL;  -- referrer dispute
    ELSE
      RAISE EXCEPTION 'Claim status cannot change from % to % by this user', OLD.status, NEW.status
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_me IS DISTINCT FROM OLD.owner_id
     AND (NEW.owner_notes, NEW.rejection_reason, NEW.reviewed_at)
         IS DISTINCT FROM (OLD.owner_notes, OLD.rejection_reason, OLD.reviewed_at) THEN
    RAISE EXCEPTION 'Only the project owner can edit review fields'
      USING ERRCODE = '42501';
  END IF;

  IF v_me IS DISTINCT FROM OLD.referrer_id
     AND (NEW.evidence_notes, NEW.evidence_links)
         IS DISTINCT FROM (OLD.evidence_notes, OLD.evidence_links) THEN
    RAISE EXCEPTION 'Only the referrer can edit claim evidence'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_commission_claim_update ON public.commission_claims;
CREATE TRIGGER guard_commission_claim_update
  BEFORE UPDATE ON public.commission_claims
  FOR EACH ROW EXECUTE FUNCTION public.guard_commission_claim_update();


-- submit_commission_claim: caller is always the referrer.
-- p_referrer_id is kept for compatibility; it must be NULL or the caller.
CREATE OR REPLACE FUNCTION public.submit_commission_claim(
  p_project_id      UUID,
  p_referrer_id     UUID,
  p_referred_name   TEXT,
  p_referred_email  TEXT,
  p_referred_role   TEXT,
  p_evidence_notes  TEXT DEFAULT NULL,
  p_referrer_tag    TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me        uuid := public.my_user_id();
  v_comm      public.post_commissions%ROWTYPE;
  v_upline_id uuid;
  v_claim_id  uuid;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;
  IF p_referrer_id IS NOT NULL AND p_referrer_id <> v_me THEN
    RAISE EXCEPTION 'You can only submit a claim as yourself' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_tier_2_member() THEN
    RAISE EXCEPTION 'Tier 2 membership is required to claim commissions' USING ERRCODE = '42501';
  END IF;

  -- Lock the commission row so concurrent claims cannot exceed max_claims.
  SELECT * INTO v_comm
  FROM public.post_commissions
  WHERE project_id = p_project_id AND is_active = true
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No active commission for project %', p_project_id;
  END IF;

  IF v_comm.owner_id = v_me THEN
    RAISE EXCEPTION 'You cannot claim the commission on your own project' USING ERRCODE = '42501';
  END IF;

  IF v_comm.eligibility = 'verified_only'
     AND NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_me AND is_verified = true) THEN
    RAISE EXCEPTION 'This commission is limited to verified professionals' USING ERRCODE = '42501';
  END IF;

  IF v_comm.eligibility = 'connections_only'
     AND NOT EXISTS (
       SELECT 1 FROM public.connections c
       WHERE c.status = 'accepted'
         AND ((c.requester_id = v_me AND c.recipient_id = v_comm.owner_id)
           OR (c.requester_id = v_comm.owner_id AND c.recipient_id = v_me))
     ) THEN
    RAISE EXCEPTION 'This commission is limited to the owner''s connections' USING ERRCODE = '42501';
  END IF;

  IF p_referrer_tag IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.tagged_share_links t
    WHERE t.tag = p_referrer_tag AND t.member_id = v_me AND t.project_id = p_project_id
  ) THEN
    RAISE EXCEPTION 'That share tag does not belong to you for this project' USING ERRCODE = '42501';
  END IF;

  IF (SELECT count(*) FROM public.commission_claims
      WHERE commission_id = v_comm.id
        AND status::text IN ('pending', 'approved', 'charging', 'paid'))
     >= coalesce(v_comm.max_claims, 1) THEN
    RAISE EXCEPTION 'Maximum number of claims already reached for this commission';
  END IF;

  IF EXISTS (SELECT 1 FROM public.commission_claims
             WHERE commission_id = v_comm.id AND referrer_id = v_me
               AND status::text <> 'rejected') THEN
    RAISE EXCEPTION 'You have already submitted a claim for this commission';
  END IF;

  SELECT referred_by INTO v_upline_id FROM public.users WHERE id = v_me;

  INSERT INTO public.commission_claims (
    commission_id, project_id, owner_id,
    referrer_id, referrer_tag,
    referred_name, referred_email, referred_role,
    total_cents, referrer_cents, upline_cents, platform_cents,
    upline_id, upline_cents_actual,
    evidence_notes, status
  ) VALUES (
    v_comm.id, p_project_id, v_comm.owner_id,
    v_me, p_referrer_tag,
    p_referred_name, p_referred_email, p_referred_role,
    v_comm.total_cents, v_comm.referrer_cents,
    v_comm.upline_cents, v_comm.platform_cents,
    v_upline_id,
    CASE WHEN v_upline_id IS NOT NULL
      THEN FLOOR(v_comm.total_cents * v_comm.upline_pct / 100)
      ELSE 0 END,
    p_evidence_notes, 'pending'
  )
  RETURNING id INTO v_claim_id;

  INSERT INTO public.notifications (user_id, type, title, body, link)
  VALUES (
    v_comm.owner_id, 'commission_claim',
    'New referral commission claim on your project',
    coalesce((SELECT full_name FROM public.users WHERE id = v_me), 'A member')
      || ' has claimed the referral commission for '
      || coalesce(p_referred_role, 'a professional') || '.',
    '/projects/' || p_project_id || '/claims/' || v_claim_id
  );

  RETURN v_claim_id;
END;
$$;


-- approve_commission_claim: caller must be the project owner (and not the
-- referrer). p_owner_id is kept for compatibility; it must be NULL or the caller.
-- Tier 2 is deliberately NOT required here: an owner must not be able to dodge
-- an approved referral by letting their Tier 2 lapse.
CREATE OR REPLACE FUNCTION public.approve_commission_claim(
  p_claim_id    UUID,
  p_owner_id    UUID,
  p_notes       TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me     uuid := public.my_user_id();
  v_claim  public.commission_claims%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;
  IF p_owner_id IS NOT NULL AND p_owner_id <> v_me THEN
    RAISE EXCEPTION 'You can only approve claims as yourself' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_claim FROM public.commission_claims WHERE id = p_claim_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Claim % not found', p_claim_id;
  END IF;
  IF v_claim.owner_id <> v_me THEN
    RAISE EXCEPTION 'Only the project owner can approve this claim' USING ERRCODE = '42501';
  END IF;
  IF v_claim.referrer_id = v_me THEN
    RAISE EXCEPTION 'You cannot approve your own claim' USING ERRCODE = '42501';
  END IF;
  IF v_claim.status::text <> 'pending' THEN
    RAISE EXCEPTION 'Claim is already %', v_claim.status;
  END IF;

  UPDATE public.commission_claims
  SET status = 'approved', reviewed_at = now(), owner_notes = p_notes
  WHERE id = p_claim_id;

  INSERT INTO public.commission_payouts (claim_id, recipient_id, leg, amount_cents, status)
  VALUES (p_claim_id, v_claim.referrer_id, 'referrer', v_claim.referrer_cents, 'pending')
  ON CONFLICT (claim_id, leg) DO NOTHING;

  IF v_claim.upline_id IS NOT NULL AND v_claim.upline_cents > 0 THEN
    INSERT INTO public.commission_payouts (claim_id, recipient_id, leg, amount_cents, status)
    VALUES (p_claim_id, v_claim.upline_id, 'upline',
            coalesce(v_claim.upline_cents_actual, v_claim.upline_cents), 'pending')
    ON CONFLICT (claim_id, leg) DO NOTHING;
  END IF;

  -- Platform fee row (internal accounting; unchanged from 07_post_commissions.sql)
  IF v_claim.platform_cents > 0 THEN
    INSERT INTO public.commission_payouts (claim_id, recipient_id, leg, amount_cents, status)
    VALUES (p_claim_id, v_claim.owner_id, 'platform', v_claim.platform_cents, 'paid')
    ON CONFLICT (claim_id, leg) DO NOTHING;
  END IF;

  INSERT INTO public.notifications (user_id, type, title, body, link)
  VALUES (
    v_claim.referrer_id, 'commission_approved',
    'Your referral commission has been approved!',
    'The project owner confirmed your referral. Payout is being processed.',
    '/earnings/claims/' || p_claim_id
  );
END;
$$;


-- get_or_create_share_tag: tag is always created for the caller.
CREATE OR REPLACE FUNCTION public.get_or_create_share_tag(
  p_project_id UUID,
  p_member_id  UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me  uuid := public.my_user_id();
  v_tag text;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;
  IF p_member_id IS NOT NULL AND p_member_id <> v_me THEN
    RAISE EXCEPTION 'You can only create share tags for yourself' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_tier_2_member() THEN
    RAISE EXCEPTION 'Tier 2 membership is required to create referral share tags' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = p_project_id) THEN
    RAISE EXCEPTION 'Project % not found', p_project_id;
  END IF;

  INSERT INTO public.tagged_share_links (project_id, member_id)
  VALUES (p_project_id, v_me)
  ON CONFLICT (project_id, member_id) DO NOTHING;

  SELECT tag INTO v_tag
  FROM public.tagged_share_links
  WHERE project_id = p_project_id AND member_id = v_me;

  RETURN v_tag;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_commission_claim(uuid, uuid, text, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_commission_claim(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_or_create_share_tag(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_commission_claim(uuid, uuid, text, text, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_commission_claim(uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_or_create_share_tag(uuid, uuid) TO authenticated, service_role;


-- ─────────────────────────────────────────────────────────────────────────────
--  5. PROJECTS, MEMBERS, INVITES, BIDS (finding F6: anyone can join any project)
-- ─────────────────────────────────────────────────────────────────────────────

-- project_members: only the owner adds members. Invitees join via accept_invite().
DROP POLICY IF EXISTS "project_members_insert" ON public.project_members;
CREATE POLICY "project_members_insert"
  ON public.project_members FOR INSERT
  TO authenticated
  WITH CHECK (public.is_project_owner(project_id));

DROP POLICY IF EXISTS "project_members_update" ON public.project_members;
CREATE POLICY "project_members_update"
  ON public.project_members FOR UPDATE
  TO authenticated
  USING (user_id = public.my_user_id() OR public.is_project_owner(project_id))
  WITH CHECK (user_id = public.my_user_id() OR public.is_project_owner(project_id));

-- A member could previously rewrite project_id on their own row and land in
-- any project. Keys are now immutable; members can only accept/decline.
CREATE OR REPLACE FUNCTION public.guard_project_member_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.request_is_privileged() THEN
    RETURN NEW;
  END IF;

  IF (NEW.id, NEW.project_id, NEW.user_id) IS DISTINCT FROM (OLD.id, OLD.project_id, OLD.user_id) THEN
    RAISE EXCEPTION 'Project membership cannot be moved to another project or user'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_project_owner(OLD.project_id) THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Only the project owner can change a member''s role'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status
       AND NOT (OLD.status = 'pending' AND NEW.status IN ('accepted', 'declined')) THEN
      RAISE EXCEPTION 'You can only accept or decline a pending membership'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_project_member_update ON public.project_members;
CREATE TRIGGER guard_project_member_update
  BEFORE UPDATE ON public.project_members
  FOR EACH ROW EXECUTE FUNCTION public.guard_project_member_update();

-- accept_invite: the only way for a non-owner to join a project.
CREATE OR REPLACE FUNCTION public.accept_invite(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me     uuid := public.my_user_id();
  v_email  text := public.my_auth_email();
  v_invite public.invites%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_invite FROM public.invites WHERE token = p_token FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invite not found';
  END IF;

  IF NOT (
    v_invite.recipient_id = v_me
    OR (v_invite.recipient_id IS NULL AND lower(trim(v_invite.email)) = v_email)
  ) THEN
    RAISE EXCEPTION 'This invite was sent to a different account' USING ERRCODE = '42501';
  END IF;

  IF v_invite.status NOT IN ('pending', 'accepted') THEN
    RAISE EXCEPTION 'This invite is %', v_invite.status;
  END IF;
  IF v_invite.status = 'pending' AND v_invite.expires_at < now() THEN
    RAISE EXCEPTION 'This invite has expired';
  END IF;

  INSERT INTO public.project_members (project_id, user_id, role, status, joined_at)
  VALUES (v_invite.project_id, v_me, v_invite.role, 'accepted', now())
  ON CONFLICT (project_id, user_id) DO UPDATE
    SET status = 'accepted',
        joined_at = coalesce(public.project_members.joined_at, now());

  UPDATE public.invites
  SET status = 'accepted',
      recipient_id = v_me,
      responded_at = coalesce(responded_at, now())
  WHERE id = v_invite.id;

  RETURN v_invite.project_id;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_invite(text) TO authenticated;

-- invites: only the project owner can invite people to it.
DROP POLICY IF EXISTS "invites_insert" ON public.invites;
CREATE POLICY "invites_insert"
  ON public.invites FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = public.my_user_id()
    AND public.is_project_owner(project_id)
    AND public.is_active_subscriber()
  );

-- Same rule as before, but the email match no longer reads public.users
-- directly. That direct read would fail for anon once anon loses SELECT on
-- users, and projects_select (used by public brief pages) reaches this policy.
DROP POLICY IF EXISTS "invites_select" ON public.invites;
CREATE POLICY "invites_select"
  ON public.invites FOR SELECT
  TO authenticated
  USING (
    sender_id = public.my_user_id()
    OR recipient_id = public.my_user_id()
    OR lower(trim(email)) = public.my_auth_email()
  );

DROP POLICY IF EXISTS "invites_update" ON public.invites;
CREATE POLICY "invites_update"
  ON public.invites FOR UPDATE
  TO authenticated
  USING (sender_id = public.my_user_id() OR recipient_id = public.my_user_id())
  WITH CHECK (sender_id = public.my_user_id() OR recipient_id = public.my_user_id());

CREATE OR REPLACE FUNCTION public.guard_invite_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.request_is_privileged() THEN
    RETURN NEW;
  END IF;

  IF (NEW.id, NEW.project_id, NEW.sender_id, NEW.email, NEW.token)
     IS DISTINCT FROM (OLD.id, OLD.project_id, OLD.sender_id, OLD.email, OLD.token) THEN
    RAISE EXCEPTION 'An invite''s project, sender, email and token cannot be changed'
      USING ERRCODE = '42501';
  END IF;

  -- recipient_id may only be claimed (NULL → me) by the person the invite was emailed to.
  IF NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
     AND NOT (
       OLD.recipient_id IS NULL
       AND NEW.recipient_id = public.my_user_id()
       AND lower(trim(OLD.email)) = public.my_auth_email()
     ) THEN
    RAISE EXCEPTION 'Invite recipient cannot be changed'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_invite_update ON public.invites;
CREATE TRIGGER guard_invite_update
  BEFORE UPDATE ON public.invites
  FOR EACH ROW EXECUTE FUNCTION public.guard_invite_update();

-- link_pending_invites_for_email: app users can only link their own invites,
-- matched on their sign-in email. Parameters are kept for compatibility.
CREATE OR REPLACE FUNCTION public.link_pending_invites_for_email(
  p_user_id uuid,
  p_email text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_email   text;
  v_count   integer;
BEGIN
  IF public.request_is_privileged() THEN
    v_user_id := p_user_id;
    v_email   := lower(trim(p_email));
  ELSE
    v_user_id := public.my_user_id();
    v_email   := public.my_auth_email();
    IF v_user_id IS NULL OR v_email IS NULL THEN
      RETURN 0;
    END IF;
    IF p_user_id IS NOT NULL AND p_user_id <> v_user_id THEN
      RAISE EXCEPTION 'You can only link your own invites' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_user_id IS NULL OR v_email IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.invites
  SET recipient_id = v_user_id,
      status = 'accepted',
      responded_at = coalesce(responded_at, now())
  WHERE lower(trim(email)) = v_email
    AND status = 'pending'
    AND (recipient_id IS NULL OR recipient_id = v_user_id);

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.link_pending_invites_for_email(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_pending_invites_for_email(uuid, text) TO authenticated, service_role;

-- projects: verification flag is server-only; fee terms lock after publish.
CREATE OR REPLACE FUNCTION public.guard_project_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.request_is_privileged() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.authority_post_verified := false;
    IF NEW.fee_agreement_accepted THEN
      NEW.fee_agreement_user_id := public.my_user_id();
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'Project ownership cannot be transferred' USING ERRCODE = '42501';
  END IF;

  IF NEW.authority_post_verified IS DISTINCT FROM OLD.authority_post_verified THEN
    RAISE EXCEPTION 'Authority verification is set by LinqSync, not by the poster'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status <> 'draft'
     AND (NEW.linqsync_fee_pct, NEW.fee_agreement_accepted,
          NEW.fee_agreement_accepted_at, NEW.fee_agreement_user_id)
         IS DISTINCT FROM
         (OLD.linqsync_fee_pct, OLD.fee_agreement_accepted,
          OLD.fee_agreement_accepted_at, OLD.fee_agreement_user_id) THEN
    RAISE EXCEPTION 'The LinqSync fee agreement is locked once a project is published'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_project_write ON public.projects;
CREATE TRIGGER guard_project_write
  BEFORE INSERT OR UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.guard_project_write();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'projects_linqsync_fee_pct_range'
      AND conrelid = 'public.projects'::regclass
  ) THEN
    ALTER TABLE public.projects
      ADD CONSTRAINT projects_linqsync_fee_pct_range
      CHECK (linqsync_fee_pct IS NULL OR (linqsync_fee_pct >= 0 AND linqsync_fee_pct <= 100))
      NOT VALID;
  END IF;

  BEGIN
    ALTER TABLE public.projects VALIDATE CONSTRAINT projects_linqsync_fee_pct_range;
  EXCEPTION WHEN check_violation THEN
    RAISE WARNING 'Existing projects have linqsync_fee_pct outside 0–100. New writes are checked; fix those rows, then run: ALTER TABLE public.projects VALIDATE CONSTRAINT projects_linqsync_fee_pct_range;';
  END;
END $$;

-- bids: bidders can only withdraw; only the project owner reviews.
CREATE OR REPLACE FUNCTION public.guard_bid_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me       uuid;
  v_is_owner boolean;
BEGIN
  IF public.request_is_privileged() THEN
    RETURN NEW;
  END IF;

  IF (NEW.id, NEW.project_id, NEW.bidder_id, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.project_id, OLD.bidder_id, OLD.created_at) THEN
    RAISE EXCEPTION 'A bid cannot be moved to another project or bidder' USING ERRCODE = '42501';
  END IF;

  v_me := public.my_user_id();
  v_is_owner := public.is_project_owner(OLD.project_id);

  IF v_is_owner AND v_me IS DISTINCT FROM OLD.bidder_id THEN
    -- Owner reviews: status + reviewed_at only; cannot rewrite the bid itself
    -- or withdraw it on the bidder's behalf.
    IF (NEW.amount, NEW.proposal, NEW.attachments)
       IS DISTINCT FROM (OLD.amount, OLD.proposal, OLD.attachments) THEN
      RAISE EXCEPTION 'Only the bidder can edit a bid''s amount or proposal' USING ERRCODE = '42501';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'withdrawn' THEN
      RAISE EXCEPTION 'Only the bidder can withdraw a bid' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF v_me = OLD.bidder_id AND NOT v_is_owner THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'withdrawn' THEN
      RAISE EXCEPTION 'You can only withdraw your own bid' USING ERRCODE = '42501';
    END IF;
    IF OLD.status <> 'submitted'
       AND (NEW.amount, NEW.proposal, NEW.attachments)
           IS DISTINCT FROM (OLD.amount, OLD.proposal, OLD.attachments) THEN
      RAISE EXCEPTION 'A bid can only be edited before the owner reviews it' USING ERRCODE = '42501';
    END IF;
    -- reviewed_at belongs to the owner; the app sends it on withdraw, so keep
    -- the old value instead of failing the withdrawal.
    NEW.reviewed_at := OLD.reviewed_at;
    RETURN NEW;
  END IF;

  IF v_me = OLD.bidder_id AND v_is_owner THEN
    RETURN NEW;  -- owner bidding on their own project: both roles apply
  END IF;

  RAISE EXCEPTION 'You cannot change this bid' USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS guard_bid_update ON public.bids;
CREATE TRIGGER guard_bid_update
  BEFORE UPDATE ON public.bids
  FOR EACH ROW EXECUTE FUNCTION public.guard_bid_update();

-- post_commissions: the owner can only attach a commission to their own project.
DROP POLICY IF EXISTS "post_comm_owner_all" ON public.post_commissions;
CREATE POLICY "post_comm_owner_all"
  ON public.post_commissions FOR ALL
  TO authenticated
  USING (owner_id = public.my_user_id() AND public.is_tier_2_member())
  WITH CHECK (
    owner_id = public.my_user_id()
    AND public.is_tier_2_member()
    AND public.is_project_owner(project_id)
  );


-- ─────────────────────────────────────────────────────────────────────────────
--  6. SERVER-ONLY FUNCTIONS (callable only by the service role)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'process_referral_earnings',
        'run_monthly_payout_batch',
        'admin_set_commission_rate',
        'mark_guest_converted',
        'mark_invites_responded_for_email',
        'seed_demo_project_extras'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END $$;


-- ─────────────────────────────────────────────────────────────────────────────
--  7. PIN search_path ON EVERY SECURITY DEFINER FUNCTION
--     (prevents object-shadowing inside functions that bypass RLS)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND NOT EXISTS (
        SELECT 1 FROM unnest(coalesce(p.proconfig, '{}'::text[])) AS c(setting)
        WHERE c.setting LIKE 'search_path=%'
      )
  LOOP
    BEGIN
      EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', r.sig);
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE WARNING 'Could not pin search_path on % (not owner) — fix manually', r.sig;
    END;
  END LOOP;
END $$;


-- ─────────────────────────────────────────────────────────────────────────────
--  8. VIEWS RUN AS THE CALLER (so table RLS applies to them)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  FOREACH v IN ARRAY ARRAY[
    'brief_analytics', 'referral_tree', 'referral_dashboard',
    'downline_summary', 'commission_analytics', 'full_earnings'
  ] LOOP
    IF to_regclass('public.' || v) IS NOT NULL THEN
      EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)', v);
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', v);
    END IF;
  END LOOP;
END $$;


-- ─────────────────────────────────────────────────────────────────────────────
--  9. TABLES WITHOUT (ENOUGH) RLS
-- ─────────────────────────────────────────────────────────────────────────────

-- tier_2_payments: members read their own rows; only the service role writes.
ALTER TABLE public.tier_2_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tier_2_payments FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.tier_2_payments FROM authenticated;
DROP POLICY IF EXISTS "tier_2_payments_read_own" ON public.tier_2_payments;
CREATE POLICY "tier_2_payments_read_own"
  ON public.tier_2_payments FOR SELECT
  TO authenticated
  USING (user_id = public.my_user_id());

-- guest_responses: no direct inserts. The handle-brief-response edge function
-- (service role) validates, rate-limits and inserts.
DROP POLICY IF EXISTS "responses_guest_insert" ON public.guest_responses;

-- Indexes for the DB-backed rate limit in handle-brief-response.
CREATE INDEX IF NOT EXISTS idx_responses_ip_hash_created
  ON public.guest_responses (ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_responses_project_created
  ON public.guest_responses (project_id, created_at);


-- ─────────────────────────────────────────────────────────────────────────────
-- 10. STORAGE — guest brief downloads without reading public.users as anon
-- ─────────────────────────────────────────────────────────────────────────────
-- Same rule as sql/project_attachments_storage.sql, moved into a function so
-- that anon no longer needs SELECT on public.users.
CREATE OR REPLACE FUNCTION public.can_read_shared_brief_object(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    JOIN public.users owner_u ON owner_u.id = p.owner_id
    JOIN public.project_chunks pc ON pc.project_id = p.id
    WHERE p.share_enabled = true
      AND pc.chunk_type = 'documents'
      AND pc.status = 'complete'
      AND pc.visible_to_guests = true
      AND pc.attachments IS NOT NULL
      AND p_name = ANY (pc.attachments)
      AND owner_u.auth_id::text = split_part(p_name, '/', 1)
  )
  OR EXISTS (
    SELECT 1
    FROM public.projects p
    JOIN public.users owner_u ON owner_u.id = p.owner_id
    WHERE p.share_enabled = true
      AND p.attachments IS NOT NULL
      AND p_name = ANY (p.attachments)
      AND owner_u.auth_id::text = split_part(p_name, '/', 1)
  );
$$;

GRANT EXECUTE ON FUNCTION public.can_read_shared_brief_object(text) TO anon, authenticated, service_role;

DO $$
BEGIN
  -- Only replace the policy if it was installed; never add new public access.
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'project_attachments_guest_brief_read'
  ) THEN
    DROP POLICY "project_attachments_guest_brief_read" ON storage.objects;
    CREATE POLICY "project_attachments_guest_brief_read"
      ON storage.objects FOR SELECT
      TO anon, authenticated
      USING (
        bucket_id = 'project-attachments'
        AND public.can_read_shared_brief_object(name)
      );
  END IF;
END $$;


-- ─────────────────────────────────────────────────────────────────────────────
-- 11. RELOAD THE API SCHEMA CACHE
-- ─────────────────────────────────────────────────────────────────────────────
NOTIFY pgrst, 'reload schema';

COMMIT;
