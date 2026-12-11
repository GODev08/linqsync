-- ============================================================
--  LINQSYNC — REFERRAL TREE & MULTI-LEVEL PAYOUT ENGINE
--  Run AFTER 01_schema.sql and 02_rls.sql
--
--  Structure:
--    Level 1 (direct referral)   → 20% of $10 = $2.00/mo per active member
--    Level 2 (their recruits)    → 10% of $10 = $1.00/mo per active member
--    Level 3 (their recruits)    →  5% of $10 = $0.50/mo per active member
--
--  Admins can change rates in the referral_commission_rates table.
--  All earnings are logged transparently in referral_earnings.
--  Payouts are batched monthly via referral_payouts.
-- ============================================================


-- ─────────────────────────────────────────
--  COMMISSION RATE CONFIG TABLE
--  Admins update rates here — no code deploys needed.
-- ─────────────────────────────────────────
CREATE TABLE referral_commission_rates (
  level           SMALLINT PRIMARY KEY CHECK (level BETWEEN 1 AND 5),
  rate_pct        NUMERIC(5,2) NOT NULL CHECK (rate_pct >= 0 AND rate_pct <= 100),
  description     TEXT,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by      UUID REFERENCES users(id)
);

-- Seed default rates
INSERT INTO referral_commission_rates (level, rate_pct, description) VALUES
  (1, 20.00, 'Direct recruit — 20% of $10 = $2.00/mo'),
  (2, 10.00, 'Level-2 recruit — 10% of $10 = $1.00/mo'),
  (3,  5.00, 'Level-3 recruit —  5% of $10 = $0.50/mo'),
  (4,  2.50, 'Level-4 recruit —  2.5% of $10 = $0.25/mo (reserved)'),
  (5,  1.00, 'Level-5 recruit —  1% of $10 = $0.10/mo (reserved)');


-- ─────────────────────────────────────────
--  REFERRAL EARNINGS LOG
--  One row per billing event per ancestor.
--  Immutable audit trail — never update, only insert.
-- ─────────────────────────────────────────
CREATE TABLE referral_earnings (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Who earns the commission
  earner_id           UUID NOT NULL REFERENCES users(id),
  -- The subscriber whose payment triggered this earning
  subscriber_id       UUID NOT NULL REFERENCES users(id),
  -- Which subscription payment
  subscription_id     UUID NOT NULL REFERENCES subscriptions(id),
  stripe_invoice_id   TEXT,
  -- Tree position
  level               SMALLINT NOT NULL CHECK (level BETWEEN 1 AND 5),
  -- Amounts (in USD cents for precision)
  gross_amount_cents  INTEGER NOT NULL,   -- e.g. 1000 = $10.00 (subscriber's payment)
  rate_pct            NUMERIC(5,2) NOT NULL,
  earned_cents        INTEGER NOT NULL,   -- gross_amount_cents * rate_pct / 100
  -- Payout linkage (null until the monthly batch runs)
  payout_id           UUID,               -- FK added after referral_payouts is created
  -- Status
  status              payout_status NOT NULL DEFAULT 'pending',
  earned_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_earnings_earner      ON referral_earnings(earner_id);
CREATE INDEX idx_earnings_subscriber  ON referral_earnings(subscriber_id);
CREATE INDEX idx_earnings_status      ON referral_earnings(status);
CREATE INDEX idx_earnings_payout      ON referral_earnings(payout_id);


-- ─────────────────────────────────────────
--  REFERRAL PAYOUTS
--  Monthly batch: one row per earner per payout run.
-- ─────────────────────────────────────────
CREATE TABLE referral_payouts (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  earner_id             UUID NOT NULL REFERENCES users(id),
  -- Period this payout covers
  period_start          DATE NOT NULL,
  period_end            DATE NOT NULL,
  -- Breakdown
  total_cents           INTEGER NOT NULL DEFAULT 0,
  level_1_cents         INTEGER NOT NULL DEFAULT 0,
  level_2_cents         INTEGER NOT NULL DEFAULT 0,
  level_3_cents         INTEGER NOT NULL DEFAULT 0,
  level_4_cents         INTEGER NOT NULL DEFAULT 0,
  level_5_cents         INTEGER NOT NULL DEFAULT 0,
  earnings_count        INTEGER NOT NULL DEFAULT 0,   -- # of earnings included
  -- Payment
  status                payout_status NOT NULL DEFAULT 'pending',
  stripe_transfer_id    TEXT,
  stripe_payout_id      TEXT,
  paid_at               TIMESTAMPTZ,
  failure_reason        TEXT,
  -- Audit
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_payouts_earner  ON referral_payouts(earner_id);
CREATE INDEX idx_payouts_status  ON referral_payouts(status);
CREATE INDEX idx_payouts_period  ON referral_payouts(period_start, period_end);

-- Now add the FK back to referral_earnings
ALTER TABLE referral_earnings
  ADD CONSTRAINT fk_earnings_payout
  FOREIGN KEY (payout_id) REFERENCES referral_payouts(id);

ALTER TABLE referral_payouts ENABLE ROW LEVEL SECURITY;


-- ─────────────────────────────────────────
--  REFERRAL TREE VIEW
--  Transparent: every user can see their downline up to 5 levels.
-- ─────────────────────────────────────────
CREATE OR REPLACE VIEW referral_tree AS
WITH RECURSIVE tree AS (
  -- Anchor: start from every user
  SELECT
    id              AS root_id,
    id              AS member_id,
    referred_by     AS parent_id,
    full_name,
    role,
    0               AS depth,
    ARRAY[id]       AS path
  FROM users

  UNION ALL

  SELECT
    t.root_id,
    u.id,
    u.referred_by,
    u.full_name,
    u.role,
    t.depth + 1,
    t.path || u.id
  FROM users u
  JOIN tree t ON u.referred_by = t.member_id
  WHERE t.depth < 5
    AND NOT u.id = ANY(t.path)   -- prevent cycles
)
SELECT
  root_id         AS earner_id,
  member_id,
  parent_id,
  full_name       AS member_name,
  role            AS member_role,
  depth           AS level
FROM tree
WHERE depth > 0;  -- exclude self-row


-- ─────────────────────────────────────────
--  EARNER DASHBOARD VIEW
--  Summarises what each user earns per level — fully transparent.
-- ─────────────────────────────────────────
CREATE OR REPLACE VIEW referral_dashboard AS
SELECT
  e.earner_id,
  u.full_name                                         AS earner_name,
  e.level,
  COUNT(*)                                            AS payment_count,
  SUM(e.earned_cents)                                 AS total_earned_cents,
  SUM(e.earned_cents) FILTER (WHERE e.status = 'paid') AS paid_cents,
  SUM(e.earned_cents) FILTER (WHERE e.status = 'pending') AS pending_cents,
  MAX(e.earned_at)                                    AS last_earned_at
FROM referral_earnings e
JOIN users u ON u.id = e.earner_id
GROUP BY e.earner_id, u.full_name, e.level;


-- ─────────────────────────────────────────
--  DOWNLINE SUMMARY VIEW
--  Shows each user's active recruits per level + their contribution.
-- ─────────────────────────────────────────
CREATE OR REPLACE VIEW downline_summary AS
SELECT
  rt.earner_id,
  rt.level,
  COUNT(DISTINCT rt.member_id)                        AS total_recruits,
  COUNT(DISTINCT s.user_id)                           AS active_subscribers,
  SUM(e.earned_cents)                                 AS lifetime_earned_cents
FROM referral_tree rt
LEFT JOIN subscriptions s
  ON s.user_id = rt.member_id AND s.status IN ('active','trialing')
LEFT JOIN referral_earnings e
  ON e.earner_id = rt.earner_id AND e.subscriber_id = rt.member_id
GROUP BY rt.earner_id, rt.level;


-- ─────────────────────────────────────────
--  CORE FUNCTION: process_referral_earnings(subscription_id, invoice_id, gross_cents)
--  Called by the Stripe webhook after each successful payment.
--  Walks up to 5 levels of the referrer tree and creates earning rows.
-- ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION process_referral_earnings(
  p_subscription_id   UUID,
  p_stripe_invoice_id TEXT,
  p_gross_cents       INTEGER
)
RETURNS INTEGER                    -- returns number of earning rows created
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_subscriber_id   UUID;
  v_current_user_id UUID;
  v_upline_id       UUID;
  v_level           SMALLINT := 1;
  v_rate_pct        NUMERIC(5,2);
  v_earned          INTEGER;
  v_rows_created    INTEGER := 0;
BEGIN
  -- Get the subscriber
  SELECT user_id INTO v_subscriber_id
  FROM subscriptions WHERE id = p_subscription_id;

  IF v_subscriber_id IS NULL THEN
    RAISE EXCEPTION 'Subscription % not found', p_subscription_id;
  END IF;

  v_current_user_id := v_subscriber_id;

  -- Walk upline up to 5 levels
  LOOP
    EXIT WHEN v_level > 5;

    -- Get direct referrer of current user
    SELECT referred_by INTO v_upline_id
    FROM users WHERE id = v_current_user_id;

    EXIT WHEN v_upline_id IS NULL;

    -- Get commission rate for this level (skip if 0)
    SELECT rate_pct INTO v_rate_pct
    FROM referral_commission_rates WHERE level = v_level;

    IF v_rate_pct > 0 THEN
      -- Only pay if upline has an active subscription
      IF EXISTS (
        SELECT 1 FROM subscriptions
        WHERE user_id = v_upline_id AND status IN ('active','trialing')
      ) THEN
        v_earned := FLOOR(p_gross_cents * v_rate_pct / 100);

        INSERT INTO referral_earnings (
          earner_id, subscriber_id, subscription_id,
          stripe_invoice_id, level,
          gross_amount_cents, rate_pct, earned_cents,
          status
        ) VALUES (
          v_upline_id, v_subscriber_id, p_subscription_id,
          p_stripe_invoice_id, v_level,
          p_gross_cents, v_rate_pct, v_earned,
          'pending'
        );

        v_rows_created := v_rows_created + 1;
      END IF;
    END IF;

    v_current_user_id := v_upline_id;
    v_level := v_level + 1;
  END LOOP;

  RETURN v_rows_created;
END;
$$;


-- ─────────────────────────────────────────
--  FUNCTION: run_monthly_payout_batch(period_start, period_end)
--  Called by a scheduled job (e.g. Supabase pg_cron) on the 1st of each month.
--  Groups pending earnings into payout rows, ready for Stripe transfer.
-- ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION run_monthly_payout_batch(
  p_period_start DATE,
  p_period_end   DATE
)
RETURNS TABLE (
  earner_id       UUID,
  earner_name     TEXT,
  total_cents     INTEGER,
  earnings_count  INTEGER
)
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_payout_id UUID;
  v_row       RECORD;
BEGIN
  -- For each earner with pending earnings in this period
  FOR v_row IN
    SELECT
      e.earner_id,
      u.full_name,
      SUM(e.earned_cents)::INTEGER                                         AS total_cents,
      SUM(e.earned_cents) FILTER (WHERE e.level = 1)::INTEGER             AS l1,
      SUM(e.earned_cents) FILTER (WHERE e.level = 2)::INTEGER             AS l2,
      SUM(e.earned_cents) FILTER (WHERE e.level = 3)::INTEGER             AS l3,
      SUM(e.earned_cents) FILTER (WHERE e.level = 4)::INTEGER             AS l4,
      SUM(e.earned_cents) FILTER (WHERE e.level = 5)::INTEGER             AS l5,
      COUNT(*)::INTEGER                                                    AS cnt
    FROM referral_earnings e
    JOIN users u ON u.id = e.earner_id
    WHERE e.status = 'pending'
      AND e.earned_at >= p_period_start
      AND e.earned_at <  p_period_end + INTERVAL '1 day'
    GROUP BY e.earner_id, u.full_name
    HAVING SUM(e.earned_cents) >= 100   -- minimum $1.00 threshold to pay out
  LOOP
    -- Create payout record
    INSERT INTO referral_payouts (
      earner_id, period_start, period_end,
      total_cents, level_1_cents, level_2_cents, level_3_cents,
      level_4_cents, level_5_cents, earnings_count, status
    ) VALUES (
      v_row.earner_id, p_period_start, p_period_end,
      v_row.total_cents, COALESCE(v_row.l1,0), COALESCE(v_row.l2,0),
      COALESCE(v_row.l3,0), COALESCE(v_row.l4,0), COALESCE(v_row.l5,0),
      v_row.cnt, 'approved'
    )
    RETURNING id INTO v_payout_id;

    -- Link earnings to this payout and mark approved
    UPDATE referral_earnings
    SET payout_id = v_payout_id, status = 'approved'
    WHERE earner_id = v_row.earner_id
      AND status = 'pending'
      AND earned_at >= p_period_start
      AND earned_at < p_period_end + INTERVAL '1 day';

    -- Yield row for the caller
    earner_id       := v_row.earner_id;
    earner_name     := v_row.full_name;
    total_cents     := v_row.total_cents;
    earnings_count  := v_row.cnt;
    RETURN NEXT;
  END LOOP;
END;
$$;


-- ─────────────────────────────────────────
--  ADMIN: adjust commission rates safely
-- ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION admin_set_commission_rate(
  p_level       SMALLINT,
  p_rate_pct    NUMERIC(5,2),
  p_admin_id    UUID
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  -- Sanity: total across all levels should not exceed 50%
  IF (
    SELECT SUM(rate_pct) - (SELECT rate_pct FROM referral_commission_rates WHERE level = p_level) + p_rate_pct
    FROM referral_commission_rates
  ) > 50 THEN
    RAISE EXCEPTION 'Total commission across all levels cannot exceed 50%%';
  END IF;

  UPDATE referral_commission_rates
  SET rate_pct = p_rate_pct, updated_at = now(), updated_by = p_admin_id
  WHERE level = p_level;
END;
$$;


-- ─────────────────────────────────────────
--  RLS FOR REFERRAL TABLES
-- ─────────────────────────────────────────
ALTER TABLE referral_commission_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE referral_earnings         ENABLE ROW LEVEL SECURITY;

-- Commission rates: read-only for all authenticated users (transparency)
CREATE POLICY "commission_rates_read_all"
  ON referral_commission_rates FOR SELECT
  USING (auth.uid() IS NOT NULL);

-- Earnings: earner sees their own; service role sees all
CREATE POLICY "earnings_read_own"
  ON referral_earnings FOR SELECT
  USING (earner_id = my_user_id());

-- Payouts: earner sees their own
CREATE POLICY "payouts_read_own"
  ON referral_payouts FOR SELECT
  USING (earner_id = my_user_id());


-- ─────────────────────────────────────────
--  SCHEDULE MONTHLY PAYOUT BATCH (pg_cron)
--  Enable pg_cron in Supabase dashboard → Extensions first.
-- ─────────────────────────────────────────
-- SELECT cron.schedule(
--   'linqsync-monthly-payout',
--   '0 2 1 * *',   -- 2am UTC on the 1st of every month
--   $$
--     SELECT run_monthly_payout_batch(
--       date_trunc('month', now() - INTERVAL '1 month')::DATE,
--       (date_trunc('month', now()) - INTERVAL '1 day')::DATE
--     );
--   $$
-- );
-- Uncomment the above after enabling pg_cron.
