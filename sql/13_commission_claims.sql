-- =============================================================================
--  LINQSYNC — 13_commission_claims.sql
-- =============================================================================
--  What the claim screens need. The life of a claim:
--
--    pending ──approve──▶ approved ──owner pays──▶ charging ──▶ paid
--       └──reject (reason)──▶ rejected ──dispute──▶ disputed ──approve──▶ approved
--
--   • several members may have a pending claim; only approved ones use up
--     max_claims. Before, the first claim filed blocked everyone else's.
--   • the share tag is taken from the member's own link, not from the client
--   • reject and dispute are functions that notify the other side
--   • the owner can still approve a claim after it was disputed
--   • paying the last allowed claim closes the commission, so it is no longer
--     advertised in Discover or on the brief
--   • my_commission_claims() / my_shared_briefs(): a member's own rows with the
--     project title, even after the brief went invite-only
--
--  Money moves only in the edge functions charge-commission-claim and
--  release-commission-payouts.
--
--  Run AFTER 12_share_link_credit.sql, BEFORE deploying those functions and the
--  frontend that use it. Idempotent; one transaction.
--  Verify with sql/tests/security_checks.sql.
-- =============================================================================

BEGIN;

-- One charge record per claim, whatever the edge function does.
CREATE UNIQUE INDEX IF NOT EXISTS commission_claim_charges_one_per_claim
  ON public.commission_claim_charges (claim_id);


-- ─────────────────────────────────────────────────────────────────────────────
--  Submit
-- ─────────────────────────────────────────────────────────────────────────────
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
  v_name      text := nullif(trim(p_referred_name), '');
  v_email     text := lower(nullif(trim(p_referred_email), ''));
  v_notes     text := nullif(trim(p_evidence_notes), '');
  v_comm      public.post_commissions%ROWTYPE;
  v_tag       text;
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
  IF v_name IS NULL OR v_email IS NULL OR v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RAISE EXCEPTION 'Enter the name and email of the person you referred' USING ERRCODE = '22023';
  END IF;
  IF length(v_name) > 200 OR length(v_email) > 254 OR length(coalesce(v_notes, '')) > 2000 THEN
    RAISE EXCEPTION 'The name, email or note is too long' USING ERRCODE = '22001';
  END IF;
  IF v_email = lower(public.my_auth_email()) THEN
    RAISE EXCEPTION 'You cannot claim a commission for referring yourself' USING ERRCODE = '42501';
  END IF;

  -- Lock the commission row so concurrent claims cannot exceed max_claims.
  SELECT * INTO v_comm
  FROM public.post_commissions
  WHERE project_id = p_project_id AND is_active = true
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This brief has no open referral commission';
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

  SELECT t.tag INTO v_tag
  FROM public.tagged_share_links t
  WHERE t.project_id = p_project_id AND t.member_id = v_me;
  IF p_referrer_tag IS NOT NULL AND p_referrer_tag IS DISTINCT FROM v_tag THEN
    RAISE EXCEPTION 'That share tag does not belong to you for this project' USING ERRCODE = '42501';
  END IF;

  IF (SELECT count(*) FROM public.commission_claims
      WHERE commission_id = v_comm.id AND status::text IN ('approved', 'charging', 'paid'))
     >= coalesce(v_comm.max_claims, 1) THEN
    RAISE EXCEPTION 'The owner has already approved a referral for this commission';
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
    v_me, v_tag,
    v_name, v_email, p_referred_role,
    v_comm.total_cents, v_comm.referrer_cents,
    v_comm.upline_cents, v_comm.platform_cents,
    v_upline_id,
    CASE WHEN v_upline_id IS NOT NULL
      THEN FLOOR(v_comm.total_cents * v_comm.upline_pct / 100)
      ELSE 0 END,
    v_notes, 'pending'
  )
  RETURNING id INTO v_claim_id;

  INSERT INTO public.notifications (user_id, type, title, body, link)
  VALUES (
    v_comm.owner_id, 'commission_claim',
    'New referral commission claim',
    coalesce((SELECT full_name FROM public.users WHERE id = v_me), 'A member')
      || ' says they referred ' || v_name || ' to your project. Review the claim.',
    '/projects/' || p_project_id
  );

  RETURN v_claim_id;
END;
$$;


-- ─────────────────────────────────────────────────────────────────────────────
--  Approve (pending, or disputed after a second look)
-- ─────────────────────────────────────────────────────────────────────────────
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
  v_max    integer;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;
  IF p_owner_id IS NOT NULL AND p_owner_id <> v_me THEN
    RAISE EXCEPTION 'You can only approve claims as yourself' USING ERRCODE = '42501';
  END IF;

  -- Commission row first (same lock order as submit), then the claim.
  SELECT coalesce(pc.max_claims, 1) INTO v_max
  FROM public.post_commissions pc
  WHERE pc.id = (SELECT commission_id FROM public.commission_claims WHERE id = p_claim_id)
  FOR UPDATE;
  SELECT * INTO v_claim FROM public.commission_claims WHERE id = p_claim_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Claim not found';
  END IF;
  IF v_claim.owner_id <> v_me THEN
    RAISE EXCEPTION 'Only the project owner can approve this claim' USING ERRCODE = '42501';
  END IF;
  IF v_claim.referrer_id = v_me THEN
    RAISE EXCEPTION 'You cannot approve your own claim' USING ERRCODE = '42501';
  END IF;
  IF v_claim.status::text NOT IN ('pending', 'disputed') THEN
    RAISE EXCEPTION 'Claim is already %', v_claim.status;
  END IF;
  IF (SELECT count(*) FROM public.commission_claims
      WHERE commission_id = v_claim.commission_id AND status::text IN ('approved', 'charging', 'paid'))
     >= v_max THEN
    RAISE EXCEPTION 'You have already approved the maximum number of referrals for this commission';
  END IF;

  UPDATE public.commission_claims
  SET status = 'approved', reviewed_at = now(), owner_notes = p_notes, rejection_reason = NULL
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
    'Your referral commission was approved',
    'The project owner confirmed your referral. You will be paid once they complete the payment.',
    '/earnings'
  );
END;
$$;


-- ─────────────────────────────────────────────────────────────────────────────
--  Reject and dispute
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.reject_commission_claim(p_claim_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me     uuid := public.my_user_id();
  v_reason text := left(nullif(trim(p_reason), ''), 1000);
  v_claim  public.commission_claims%ROWTYPE;
BEGIN
  SELECT * INTO v_claim FROM public.commission_claims WHERE id = p_claim_id FOR UPDATE;
  IF v_me IS NULL OR v_claim.owner_id IS DISTINCT FROM v_me THEN
    RAISE EXCEPTION 'Only the project owner can reject this claim' USING ERRCODE = '42501';
  END IF;
  IF v_claim.status::text <> 'pending' THEN
    RAISE EXCEPTION 'Claim is already %', v_claim.status;
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'Tell the member why you are rejecting the claim' USING ERRCODE = '22023';
  END IF;

  UPDATE public.commission_claims
  SET status = 'rejected', reviewed_at = now(), rejection_reason = v_reason
  WHERE id = p_claim_id;

  INSERT INTO public.notifications (user_id, type, title, body, link)
  VALUES (v_claim.referrer_id, 'commission_rejected', 'Your referral claim was rejected',
          'Reason: ' || v_reason || ' You can dispute this in Earnings.', '/earnings');
END;
$$;

CREATE OR REPLACE FUNCTION public.dispute_commission_claim(p_claim_id uuid, p_message text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me      uuid := public.my_user_id();
  v_message text := left(nullif(trim(p_message), ''), 1000);
  v_claim   public.commission_claims%ROWTYPE;
BEGIN
  SELECT * INTO v_claim FROM public.commission_claims WHERE id = p_claim_id FOR UPDATE;
  IF v_me IS NULL OR v_claim.referrer_id IS DISTINCT FROM v_me THEN
    RAISE EXCEPTION 'Only the member who made this claim can dispute it' USING ERRCODE = '42501';
  END IF;
  IF v_claim.status::text <> 'rejected' THEN
    RAISE EXCEPTION 'Only a rejected claim can be disputed';
  END IF;
  IF v_message IS NULL THEN
    RAISE EXCEPTION 'Explain why you disagree' USING ERRCODE = '22023';
  END IF;

  UPDATE public.commission_claims
  SET status = 'disputed',
      evidence_notes = concat_ws(E'\n\n', evidence_notes, 'Dispute: ' || v_message)
  WHERE id = p_claim_id;

  INSERT INTO public.notifications (user_id, type, title, body, link)
  VALUES (v_claim.owner_id, 'commission_claim', 'A rejected referral claim was disputed',
          coalesce((SELECT full_name FROM public.users WHERE id = v_me), 'A member')
            || ' disagrees with your decision. You can still approve the claim.',
          '/projects/' || v_claim.project_id);
END;
$$;


-- Same guard as in 08, plus: the owner may approve a disputed claim.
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
       AND ((OLD.status::text = 'pending'  AND NEW.status::text IN ('approved', 'rejected'))
         OR (OLD.status::text = 'disputed' AND NEW.status::text = 'approved')) THEN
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

-- Decisions go through the functions above (they check max_claims and notify),
-- so members no longer update claims directly.
DROP POLICY IF EXISTS "claims_update_owner"            ON public.commission_claims;
DROP POLICY IF EXISTS "claims_update_referrer_dispute" ON public.commission_claims;


-- ─────────────────────────────────────────────────────────────────────────────
--  Close the commission when its last allowed claim is paid
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.close_commission_when_paid()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.post_commissions pc
     SET is_active = false
   WHERE pc.id = NEW.commission_id
     AND pc.is_active
     AND (SELECT count(*) FROM public.commission_claims c
          WHERE c.commission_id = pc.id AND c.status::text = 'paid') >= coalesce(pc.max_claims, 1);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS close_commission_when_paid ON public.commission_claims;
CREATE TRIGGER close_commission_when_paid
  AFTER UPDATE OF status ON public.commission_claims
  FOR EACH ROW WHEN (NEW.status = 'paid' AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.close_commission_when_paid();


-- ─────────────────────────────────────────────────────────────────────────────
--  The caller's own claims and shared briefs
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.my_commission_claims()
RETURNS TABLE (
  claim_id uuid, my_role text, project_title text, referred_name text, status text,
  amount_cents integer, payout_status text, rejection_reason text, claimed_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT c.id, 'referrer', p.title, c.referred_name, c.status::text, c.referrer_cents,
         po.status::text, c.rejection_reason, c.claimed_at
  FROM public.commission_claims c
  JOIN public.projects p ON p.id = c.project_id
  LEFT JOIN public.commission_payouts po ON po.claim_id = c.id AND po.leg = 'referrer'
  WHERE c.referrer_id = public.my_user_id()
  UNION ALL
  -- Upline share: visible once approved, without naming who was referred
  SELECT c.id, 'upline', p.title, NULL, c.status::text, po.amount_cents,
         po.status::text, NULL, c.claimed_at
  FROM public.commission_payouts po
  JOIN public.commission_claims c ON c.id = po.claim_id
  JOIN public.projects p ON p.id = c.project_id
  WHERE po.leg = 'upline' AND po.recipient_id = public.my_user_id()
  ORDER BY 9 DESC;
$$;

CREATE OR REPLACE FUNCTION public.my_shared_briefs()
RETURNS TABLE (
  tag text, project_id uuid, project_title text,
  click_count integer, response_count integer, bid_count integer,
  commission_cents integer, can_claim boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT t.tag, t.project_id, p.title, t.click_count, t.response_count, t.bid_count,
         pc.referrer_cents,
         pc.id IS NOT NULL
           AND (SELECT count(*) FROM public.commission_claims c
                WHERE c.commission_id = pc.id AND c.status::text IN ('approved', 'charging', 'paid'))
               < coalesce(pc.max_claims, 1)
           AND NOT EXISTS (SELECT 1 FROM public.commission_claims c
                           WHERE c.commission_id = pc.id AND c.referrer_id = t.member_id
                             AND c.status::text <> 'rejected')
  FROM public.tagged_share_links t
  JOIN public.projects p ON p.id = t.project_id
  LEFT JOIN public.post_commissions pc ON pc.project_id = p.id AND pc.is_active
  WHERE t.member_id = public.my_user_id() AND p.owner_id <> t.member_id
  ORDER BY t.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.close_commission_when_paid()             FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reject_commission_claim(uuid, text)      FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.dispute_commission_claim(uuid, text)     FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_commission_claims()                   FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_shared_briefs()                       FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_commission_claim(uuid, text),
                          public.dispute_commission_claim(uuid, text),
                          public.my_commission_claims(),
                          public.my_shared_briefs() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
