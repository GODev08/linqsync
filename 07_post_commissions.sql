-- ============================================================
--  LINQSYNC — POST-LEVEL COMMISSION SYSTEM
--  07_post_commissions.sql
--  Run AFTER 01–06
--
--  This file adds:
--    1. post_commissions      — commission config attached to a project
--    2. commission_claims     — who claimed a commission + their referral tag
--    3. commission_payouts    — actual payment records per claim
--    4. tagged_share_links    — per-member tagged URLs for brief sharing
--    5. RLS policies
--    6. Triggers + functions
--    7. Updated views
-- ============================================================


-- ─────────────────────────────────────────
--  ENUM TYPES
-- ─────────────────────────────────────────
CREATE TYPE commission_trigger AS ENUM (
  'contract_signing',
  'project_completion',
  'first_payment',
  'loan_closing',
  'custom_milestone'
);

CREATE TYPE commission_eligibility AS ENUM (
  'any_member',
  'connections_only',
  'verified_only'
);

CREATE TYPE claim_status AS ENUM (
  'pending',      -- referrer submitted a claim, owner reviewing
  'approved',     -- owner confirmed the referral was valid
  'paid',         -- payment transferred to referrer
  'rejected',     -- owner rejected the claim
  'disputed'      -- referrer disputed a rejection
);


-- ─────────────────────────────────────────
--  1. POST COMMISSIONS
--  One row per project. Owner sets the total
--  amount and the split between referrer,
--  their upline, and LinqSync.
-- ─────────────────────────────────────────
CREATE TABLE post_commissions (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id            UUID NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  owner_id              UUID NOT NULL REFERENCES users(id),

  -- Amount
  total_cents           INTEGER NOT NULL CHECK (total_cents > 0),  -- e.g. 250000 = $2,500

  -- Split percentages (must sum to 100)
  referrer_pct          NUMERIC(5,2) NOT NULL DEFAULT 80.00
                          CHECK (referrer_pct BETWEEN 50 AND 95),
  upline_pct            NUMERIC(5,2) NOT NULL DEFAULT 15.00
                          CHECK (upline_pct BETWEEN 0 AND 30),
  platform_pct          NUMERIC(5,2) NOT NULL DEFAULT 5.00
                          CHECK (platform_pct >= 5),             -- LinqSync minimum 5%

  -- Derived amounts (computed on insert/update for fast reads)
  referrer_cents        INTEGER GENERATED ALWAYS AS
                          (FLOOR(total_cents * referrer_pct / 100))
                          STORED,
  upline_cents          INTEGER GENERATED ALWAYS AS
                          (FLOOR(total_cents * upline_pct / 100))
                          STORED,
  platform_cents        INTEGER GENERATED ALWAYS AS
                          (total_cents - FLOOR(total_cents * referrer_pct / 100)
                            - FLOOR(total_cents * upline_pct / 100))
                          STORED,

  -- Rules
  trigger_event         commission_trigger NOT NULL DEFAULT 'contract_signing',
  custom_trigger_desc   TEXT,                        -- used when trigger = custom_milestone
  eligibility           commission_eligibility NOT NULL DEFAULT 'any_member',
  terms                 TEXT,                        -- plain-text terms shown to potential referrers
  max_claims            SMALLINT DEFAULT 1,          -- usually 1 (one winning referrer)
  is_active             BOOLEAN NOT NULL DEFAULT true,

  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT pct_sum_check CHECK (
    ROUND(referrer_pct + upline_pct + platform_pct, 2) = 100.00
  )
);

CREATE INDEX idx_post_comm_project ON post_commissions(project_id);
CREATE INDEX idx_post_comm_owner   ON post_commissions(owner_id);
CREATE INDEX idx_post_comm_active  ON post_commissions(is_active);

CREATE TRIGGER trg_post_comm_updated
  BEFORE UPDATE ON post_commissions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();


-- ─────────────────────────────────────────
--  2. TAGGED SHARE LINKS
--  Every member who shares a brief gets a
--  unique tagged URL so commissions can be
--  attributed correctly.
--  linqsync.com/p/<brief_token>?r=<tag>
-- ─────────────────────────────────────────
CREATE TABLE tagged_share_links (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  member_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tag             TEXT UNIQUE NOT NULL
                    DEFAULT substr(md5(gen_random_uuid()::text), 1, 10),
  click_count     INTEGER NOT NULL DEFAULT 0,
  response_count  INTEGER NOT NULL DEFAULT 0,   -- responses that came through this link
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(project_id, member_id)                 -- one tag per member per project
);

CREATE INDEX idx_tagged_links_project ON tagged_share_links(project_id);
CREATE INDEX idx_tagged_links_member  ON tagged_share_links(member_id);
CREATE INDEX idx_tagged_links_tag     ON tagged_share_links(tag);

-- Auto-create a tagged link when a member shares a brief
CREATE OR REPLACE FUNCTION get_or_create_share_tag(
  p_project_id UUID,
  p_member_id  UUID
)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_tag TEXT;
BEGIN
  SELECT tag INTO v_tag
  FROM tagged_share_links
  WHERE project_id = p_project_id AND member_id = p_member_id;

  IF v_tag IS NULL THEN
    INSERT INTO tagged_share_links (project_id, member_id)
    VALUES (p_project_id, p_member_id)
    RETURNING tag INTO v_tag;
  END IF;

  RETURN v_tag;
END;
$$;


-- ─────────────────────────────────────────
--  3. COMMISSION CLAIMS
--  When a project owner hires someone and
--  a referrer was responsible, a claim is
--  created and reviewed before payout.
-- ─────────────────────────────────────────
CREATE TABLE commission_claims (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commission_id       UUID NOT NULL REFERENCES post_commissions(id) ON DELETE CASCADE,
  project_id          UUID NOT NULL REFERENCES projects(id),
  owner_id            UUID NOT NULL REFERENCES users(id),       -- project owner

  -- The person who made the referral
  referrer_id         UUID NOT NULL REFERENCES users(id),
  referrer_tag        TEXT REFERENCES tagged_share_links(tag),  -- which link they used

  -- The person they referred (may or may not be a member)
  referred_user_id    UUID REFERENCES users(id),                -- null if non-member
  referred_name       TEXT,
  referred_email      TEXT,
  referred_role       TEXT,

  -- Amounts at time of claim (snapshot from post_commissions)
  total_cents         INTEGER NOT NULL,
  referrer_cents      INTEGER NOT NULL,
  upline_cents        INTEGER NOT NULL,
  platform_cents      INTEGER NOT NULL,

  -- Upline (referrer's direct referrer, if any)
  upline_id           UUID REFERENCES users(id),
  upline_cents_actual INTEGER,

  -- Status
  status              claim_status NOT NULL DEFAULT 'pending',
  owner_notes         TEXT,
  rejection_reason    TEXT,

  -- Evidence
  evidence_notes      TEXT,                 -- referrer explains their claim
  evidence_links      TEXT[],              -- optional doc links

  claimed_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at         TIMESTAMPTZ,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_claims_commission ON commission_claims(commission_id);
CREATE INDEX idx_claims_project    ON commission_claims(project_id);
CREATE INDEX idx_claims_referrer   ON commission_claims(referrer_id);
CREATE INDEX idx_claims_owner      ON commission_claims(owner_id);
CREATE INDEX idx_claims_status     ON commission_claims(status);

CREATE TRIGGER trg_claims_updated
  BEFORE UPDATE ON commission_claims
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();


-- ─────────────────────────────────────────
--  4. COMMISSION PAYOUTS
--  One row per payment leg (referrer gets
--  one row, upline gets another).
-- ─────────────────────────────────────────
CREATE TYPE comm_payout_leg AS ENUM ('referrer', 'upline', 'platform');

CREATE TABLE commission_payouts (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id              UUID NOT NULL REFERENCES commission_claims(id),
  recipient_id          UUID NOT NULL REFERENCES users(id),
  leg                   comm_payout_leg NOT NULL,
  amount_cents          INTEGER NOT NULL CHECK (amount_cents > 0),
  stripe_transfer_id    TEXT,
  status                payout_status NOT NULL DEFAULT 'pending',
  paid_at               TIMESTAMPTZ,
  failure_reason        TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(claim_id, leg)
);

CREATE INDEX idx_comm_payouts_claim     ON commission_payouts(claim_id);
CREATE INDEX idx_comm_payouts_recipient ON commission_payouts(recipient_id);
CREATE INDEX idx_comm_payouts_status    ON commission_payouts(status);

CREATE TRIGGER trg_comm_payouts_updated
  BEFORE UPDATE ON commission_payouts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();


-- ─────────────────────────────────────────
--  5. FUNCTION: approve_commission_claim()
--  Called by project owner when they
--  confirm a referral. Creates payout rows
--  for referrer and upline automatically.
-- ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION approve_commission_claim(
  p_claim_id    UUID,
  p_owner_id    UUID,
  p_notes       TEXT DEFAULT NULL
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_claim   commission_claims%ROWTYPE;
  v_comm    post_commissions%ROWTYPE;
BEGIN
  -- Fetch and validate claim
  SELECT * INTO v_claim FROM commission_claims WHERE id = p_claim_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Claim % not found', p_claim_id; END IF;
  IF v_claim.owner_id <> p_owner_id THEN
    RAISE EXCEPTION 'Only the project owner can approve this claim';
  END IF;
  IF v_claim.status <> 'pending' THEN
    RAISE EXCEPTION 'Claim is already %', v_claim.status;
  END IF;

  SELECT * INTO v_comm FROM post_commissions WHERE id = v_claim.commission_id;

  -- Mark claim approved
  UPDATE commission_claims
  SET status = 'approved', reviewed_at = now(), owner_notes = p_notes
  WHERE id = p_claim_id;

  -- Create referrer payout row
  INSERT INTO commission_payouts (claim_id, recipient_id, leg, amount_cents, status)
  VALUES (p_claim_id, v_claim.referrer_id, 'referrer', v_claim.referrer_cents, 'pending');

  -- Create upline payout row if there is an upline
  IF v_claim.upline_id IS NOT NULL AND v_claim.upline_cents > 0 THEN
    INSERT INTO commission_payouts (claim_id, recipient_id, leg, amount_cents, status)
    VALUES (p_claim_id, v_claim.upline_id, 'upline',
            COALESCE(v_claim.upline_cents_actual, v_claim.upline_cents), 'pending');
  END IF;

  -- Platform fee row (for internal accounting)
  INSERT INTO commission_payouts (claim_id, recipient_id, leg, amount_cents, status)
  VALUES (p_claim_id, v_comm.owner_id, 'platform', v_claim.platform_cents, 'paid');
  -- Note: platform leg is marked paid immediately; it stays with LinqSync

  -- Notify referrer
  INSERT INTO notifications (user_id, type, title, body, link)
  VALUES (
    v_claim.referrer_id, 'commission_approved',
    'Your referral commission has been approved!',
    'The project owner confirmed your referral. Payout is being processed.',
    '/earnings/claims/' || p_claim_id
  );
END;
$$;


-- ─────────────────────────────────────────
--  6. FUNCTION: submit_commission_claim()
--  Called by the referrer to claim their
--  commission after a hire is made.
-- ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION submit_commission_claim(
  p_project_id      UUID,
  p_referrer_id     UUID,
  p_referred_name   TEXT,
  p_referred_email  TEXT,
  p_referred_role   TEXT,
  p_evidence_notes  TEXT DEFAULT NULL,
  p_referrer_tag    TEXT DEFAULT NULL
)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_comm      post_commissions%ROWTYPE;
  v_upline_id UUID;
  v_claim_id  UUID;
BEGIN
  -- Get commission config
  SELECT * INTO v_comm FROM post_commissions
  WHERE project_id = p_project_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'No active commission for project %', p_project_id; END IF;

  -- Check eligibility
  IF v_comm.eligibility = 'verified_only' THEN
    IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_referrer_id AND is_verified = true) THEN
      RAISE EXCEPTION 'This commission is limited to verified professionals';
    END IF;
  END IF;

  -- Check claim limit
  IF (SELECT COUNT(*) FROM commission_claims
      WHERE commission_id = v_comm.id AND status IN ('pending','approved','paid'))
     >= v_comm.max_claims THEN
    RAISE EXCEPTION 'Maximum number of claims already reached for this commission';
  END IF;

  -- Prevent duplicate claim from same referrer
  IF EXISTS (SELECT 1 FROM commission_claims
             WHERE commission_id = v_comm.id AND referrer_id = p_referrer_id
             AND status NOT IN ('rejected')) THEN
    RAISE EXCEPTION 'You have already submitted a claim for this commission';
  END IF;

  -- Find upline
  SELECT referred_by INTO v_upline_id FROM users WHERE id = p_referrer_id;

  -- Insert claim
  INSERT INTO commission_claims (
    commission_id, project_id, owner_id,
    referrer_id, referrer_tag,
    referred_name, referred_email, referred_role,
    total_cents, referrer_cents, upline_cents, platform_cents,
    upline_id, upline_cents_actual,
    evidence_notes, status
  ) VALUES (
    v_comm.id, p_project_id, v_comm.owner_id,
    p_referrer_id, p_referrer_tag,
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

  -- Notify project owner
  INSERT INTO notifications (user_id, type, title, body, link)
  VALUES (
    v_comm.owner_id, 'commission_claim',
    'New referral commission claim on your project',
    (SELECT full_name FROM users WHERE id = p_referrer_id)
      || ' has claimed the referral commission for '
      || COALESCE(p_referred_role, 'a professional') || '.',
    '/projects/' || p_project_id || '/claims/' || v_claim_id
  );

  RETURN v_claim_id;
END;
$$;


-- ─────────────────────────────────────────
--  7. COMMISSION ANALYTICS VIEW
--  Full picture of every member's direct
--  post commissions (separate from MLM).
-- ─────────────────────────────────────────
CREATE OR REPLACE VIEW commission_analytics AS
SELECT
  cp.recipient_id                                         AS member_id,
  u.full_name                                             AS member_name,
  cp.leg,
  COUNT(*)                                                AS total_claims,
  SUM(cp.amount_cents)                                    AS total_cents,
  SUM(cp.amount_cents) FILTER (WHERE cp.status = 'paid') AS paid_cents,
  SUM(cp.amount_cents) FILTER (WHERE cp.status = 'pending') AS pending_cents,
  MAX(cp.created_at)                                      AS last_claim_at
FROM commission_payouts cp
JOIN users u ON u.id = cp.recipient_id
GROUP BY cp.recipient_id, u.full_name, cp.leg;


-- ─────────────────────────────────────────
--  8. FULL EARNINGS VIEW
--  Combines MLM membership commissions
--  AND direct post commissions in one place.
--  Powers the earnings dashboard.
-- ─────────────────────────────────────────
CREATE OR REPLACE VIEW full_earnings AS
-- MLM membership earnings
SELECT
  e.earner_id           AS member_id,
  'mlm'                 AS earning_type,
  'Level ' || e.level   AS source_label,
  e.earned_cents        AS amount_cents,
  e.status::TEXT        AS status,
  e.earned_at           AS earned_at
FROM referral_earnings e

UNION ALL

-- Direct post commission earnings
SELECT
  cp.recipient_id,
  CASE cp.leg
    WHEN 'referrer' THEN 'direct_commission'
    WHEN 'upline'   THEN 'upline_share'
    ELSE 'platform_fee'
  END,
  'Project: ' || p.title,
  cp.amount_cents,
  cp.status::TEXT,
  cp.created_at
FROM commission_payouts cp
JOIN commission_claims cc ON cc.id = cp.claim_id
JOIN projects p ON p.id = cc.project_id
WHERE cp.leg IN ('referrer', 'upline');


-- ─────────────────────────────────────────
--  9. RLS POLICIES
-- ─────────────────────────────────────────

-- POST COMMISSIONS
ALTER TABLE post_commissions ENABLE ROW LEVEL SECURITY;

-- All active subscribers can read commissions (needed for discover feed)
CREATE POLICY "post_comm_read_subscribers"
  ON post_commissions FOR SELECT
  USING (is_active = true AND is_active_subscriber());

-- Owner manages their own commission
CREATE POLICY "post_comm_owner_all"
  ON post_commissions FOR ALL
  USING (owner_id = my_user_id() AND is_active_subscriber());

-- TAGGED SHARE LINKS
ALTER TABLE tagged_share_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tagged_links_read_own"
  ON tagged_share_links FOR SELECT
  USING (member_id = my_user_id());

CREATE POLICY "tagged_links_insert_own"
  ON tagged_share_links FOR INSERT
  WITH CHECK (member_id = my_user_id() AND is_active_subscriber());

-- COMMISSION CLAIMS
ALTER TABLE commission_claims ENABLE ROW LEVEL SECURITY;

CREATE POLICY "claims_read_parties"
  ON commission_claims FOR SELECT
  USING (referrer_id = my_user_id() OR owner_id = my_user_id());

CREATE POLICY "claims_insert_referrer"
  ON commission_claims FOR INSERT
  WITH CHECK (referrer_id = my_user_id() AND is_active_subscriber());

CREATE POLICY "claims_update_owner"
  ON commission_claims FOR UPDATE
  USING (owner_id = my_user_id() OR referrer_id = my_user_id());

-- COMMISSION PAYOUTS
ALTER TABLE commission_payouts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "comm_payouts_read_own"
  ON commission_payouts FOR SELECT
  USING (
    recipient_id = my_user_id()
    OR claim_id IN (
      SELECT id FROM commission_claims WHERE owner_id = my_user_id()
    )
  );


-- ─────────────────────────────────────────
--  10. STRIPE WEBHOOK ADDITIONS
--  When a commission payout transfer
--  completes, mark it paid. Add these
--  cases to 04_stripe_webhook.ts:
--
--  case 'transfer.paid':
--    const payoutId = transfer.metadata?.linqsync_comm_payout_id;
--    if (payoutId) {
--      await supabase.from('commission_payouts')
--        .update({ status: 'paid', stripe_transfer_id: transfer.id,
--                  paid_at: new Date().toISOString() })
--        .eq('id', payoutId);
--      -- notify recipient
--    }
--
--  The executeCommissionPayouts() function (analogous to
--  executeApprovedPayouts in 04_stripe_webhook.ts) should:
--    1. Fetch all commission_payouts WHERE status = 'pending'
--    2. For each, fire a Stripe Connect transfer to recipient's
--       stripe_connect_account_id
--    3. Store linqsync_comm_payout_id in transfer metadata
--    4. Mark as paid on transfer.paid webhook event
-- ─────────────────────────────────────────


-- ─────────────────────────────────────────
--  SUMMARY: COMPLETE TABLE LIST (v7)
-- ─────────────────────────────────────────
--
--  Core
--    users
--    subscriptions                (monthly + annual)
--    professional_cards
--    card_views
--
--  Projects & Briefs
--    projects                     (+ share_token, brief_view_count)
--    project_chunks
--    project_brief_views
--    project_members
--
--  Engagement
--    invites
--    guest_responses
--    bids
--
--  Commissions (NEW in this file)
--    post_commissions             owner sets total + split per project
--    tagged_share_links           per-member referral tags for brief URLs
--    commission_claims            referrer submits claim after hire
--    commission_payouts           payment legs (referrer + upline)
--
--  Network
--    connections
--    messages
--    notifications
--
--  Referral & Billing (MLM)
--    referral_commission_rates
--    referral_earnings
--    referral_payouts
