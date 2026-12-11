-- ============================================================
--  Two-tier free model: Tier 1 free forever, Tier 2 $250 annual commission access
--  Run in Supabase SQL Editor after base schema migrations.
-- ============================================================

DO $$ BEGIN
  CREATE TYPE public.membership_tier AS ENUM ('tier_1', 'tier_2');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS membership_tier public.membership_tier NOT NULL DEFAULT 'tier_1',
  ADD COLUMN IF NOT EXISTS tier_2_activated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS tier_2_expires_at TIMESTAMPTZ;

-- Stripe customer id lives on subscriptions; ensure billing row can be created for Tier 2 checkout
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_user_id_key ON public.subscriptions (user_id);

COMMENT ON COLUMN public.users.membership_tier IS 'tier_1 = free forever; tier_2 = paid annual commission participation';

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS fee_agreement_accepted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS fee_agreement_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS fee_agreement_user_id UUID REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS linqsync_fee_pct NUMERIC(5,2);

COMMENT ON COLUMN public.projects.linqsync_fee_pct IS 'Agreed LinqSync success fee % at post time (platform-introduced hires)';

CREATE TABLE IF NOT EXISTS public.tier_2_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  stripe_checkout_session_id TEXT UNIQUE,
  stripe_payment_intent_id TEXT,
  amount_cents INTEGER NOT NULL DEFAULT 25000,
  currency TEXT NOT NULL DEFAULT 'usd',
  status TEXT NOT NULL DEFAULT 'pending',
  paid_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tier_2_payments_user ON public.tier_2_payments(user_id);

-- Any logged-in member can use core platform (post, message, invite, discover)
CREATE OR REPLACE FUNCTION public.is_active_subscriber()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.users u WHERE u.auth_id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.is_tier_2_member()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.auth_id = auth.uid()
      AND u.membership_tier = 'tier_2'
      AND (u.tier_2_expires_at IS NULL OR u.tier_2_expires_at > now())
  );
$$;

-- Commission economy writes require Tier 2
DROP POLICY IF EXISTS "post_comm_owner_all" ON public.post_commissions;
CREATE POLICY "post_comm_owner_all"
  ON public.post_commissions FOR ALL
  USING (owner_id = my_user_id() AND is_tier_2_member())
  WITH CHECK (owner_id = my_user_id() AND is_tier_2_member());

DROP POLICY IF EXISTS "post_comm_read_subscribers" ON public.post_commissions;
CREATE POLICY "post_comm_read_subscribers"
  ON public.post_commissions FOR SELECT
  USING (is_active = true AND is_active_subscriber());

DROP POLICY IF EXISTS "tagged_links_insert_own" ON public.tagged_share_links;
CREATE POLICY "tagged_links_insert_own"
  ON public.tagged_share_links FOR INSERT
  WITH CHECK (member_id = my_user_id() AND is_tier_2_member());

DROP POLICY IF EXISTS "claims_insert_referrer" ON public.commission_claims;
CREATE POLICY "claims_insert_referrer"
  ON public.commission_claims FOR INSERT
  WITH CHECK (referrer_id = my_user_id() AND is_tier_2_member());

-- Projects: free to publish for any member (no card / subscription gate)
DROP POLICY IF EXISTS "projects_insert_own" ON public.projects;
CREATE POLICY "projects_insert_own"
  ON public.projects FOR INSERT
  WITH CHECK (owner_id = my_user_id() AND is_active_subscriber());

DROP POLICY IF EXISTS "projects_update_own" ON public.projects;
CREATE POLICY "projects_update_own"
  ON public.projects FOR UPDATE
  USING (owner_id = my_user_id() AND is_active_subscriber());

DROP POLICY IF EXISTS "messages_insert" ON public.messages;
CREATE POLICY "messages_insert"
  ON public.messages FOR INSERT
  WITH CHECK (sender_id = my_user_id() AND is_active_subscriber());
