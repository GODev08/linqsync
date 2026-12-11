-- ============================================================
--  LINQSYNC — Pay-per-use Stripe model (replaces subscription gate)
--  Run in Supabase SQL Editor AFTER 01_schema.sql / 02_rls.sql
--
--  • Free to join — no monthly subscription required
--  • Card on file (has_payment_method on subscriptions)
--  • $15 posting fee per published brief (project_posting_charges)
--  • Success fees on approved commission claims (commission_claim_charges)
-- ============================================================

--  Card-on-file: sql/subscriptions_card_on_file.sql (stripe_customer_id + has_payment_method on subscriptions)
--  stripe_connect_account_id stays on users (Connect payouts only)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS stripe_connect_account_id TEXT;

-- ── Posting fee ($15 per publish) ───────────────────────────
CREATE TABLE IF NOT EXISTS public.project_posting_charges (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id            UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  owner_id              UUID NOT NULL REFERENCES public.users(id),
  amount_cents          INTEGER NOT NULL DEFAULT 1500,
  stripe_payment_intent_id TEXT UNIQUE,
  status                TEXT NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded')),
  failure_message       TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at               TIMESTAMPTZ,
  UNIQUE (project_id)
);

CREATE INDEX IF NOT EXISTS idx_posting_charges_owner ON public.project_posting_charges(owner_id);

-- ── Success fee (commission claim approved) ─────────────────
CREATE TABLE IF NOT EXISTS public.commission_claim_charges (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id              UUID NOT NULL,
  project_id            UUID NOT NULL REFERENCES public.projects(id),
  owner_id              UUID NOT NULL REFERENCES public.users(id),
  commission_cents      INTEGER NOT NULL,
  platform_fee_cents    INTEGER NOT NULL,
  total_charged_cents   INTEGER NOT NULL,
  stripe_payment_intent_id TEXT UNIQUE,
  status                TEXT NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending', 'succeeded', 'failed', 'distributed')),
  failure_message       TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at               TIMESTAMPTZ
);

-- Link to commission_claims when that table exists (07_post_commissions.sql)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'commission_claims'
  ) THEN
    ALTER TABLE public.commission_claim_charges
      DROP CONSTRAINT IF EXISTS commission_claim_charges_claim_id_fkey;
    ALTER TABLE public.commission_claim_charges
      ADD CONSTRAINT commission_claim_charges_claim_id_fkey
      FOREIGN KEY (claim_id) REFERENCES public.commission_claims(id) ON DELETE CASCADE;
  END IF;
END $$;

-- ── Gate: run sql/subscriptions_card_on_file.sql for has_payment_method_on_file() ─

-- ── RLS for new tables ──────────────────────────────────────
ALTER TABLE public.project_posting_charges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "posting_charges_read_own" ON public.project_posting_charges;
CREATE POLICY "posting_charges_read_own"
  ON public.project_posting_charges FOR SELECT
  USING (owner_id = public.my_user_id());

DROP POLICY IF EXISTS "commission_claim_charges_read_own" ON public.commission_claim_charges;
CREATE POLICY "commission_claim_charges_read_own"
  ON public.commission_claim_charges FOR SELECT
  USING (owner_id = public.my_user_id());

ALTER TABLE public.commission_claim_charges ENABLE ROW LEVEL SECURITY;
