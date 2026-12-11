-- ============================================================
--  Card-on-file billing on public.subscriptions (not users)
--  Run in Supabase SQL Editor after 01_schema.sql
-- ============================================================

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS has_payment_method BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS payment_method_added_at TIMESTAMPTZ;

-- One billing row per user (pay-per-use + legacy subs)
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_user_id_key
  ON public.subscriptions (user_id);

-- Optional: copy from users if you ran the earlier pay-per-use migration
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'stripe_customer_id'
  ) THEN
    INSERT INTO public.subscriptions (
      user_id,
      stripe_customer_id,
      stripe_subscription_id,
      stripe_price_id,
      status,
      has_payment_method,
      payment_method_added_at,
      current_period_start,
      current_period_end
    )
    SELECT
      u.id,
      u.stripe_customer_id,
      'card_on_file_' || replace(u.id::text, '-', ''),
      'pay_per_use',
      CASE WHEN COALESCE(u.has_payment_method, false) THEN 'active'::subscription_status ELSE 'canceled'::subscription_status END,
      COALESCE(u.has_payment_method, false),
      u.payment_method_added_at,
      now(),
      now() + interval '10 years'
    FROM public.users u
    WHERE u.stripe_customer_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.user_id = u.id)
    ON CONFLICT (user_id) DO UPDATE SET
      stripe_customer_id = EXCLUDED.stripe_customer_id,
      has_payment_method = EXCLUDED.has_payment_method,
      payment_method_added_at = EXCLUDED.payment_method_added_at,
      status = CASE WHEN EXCLUDED.has_payment_method THEN 'active'::subscription_status ELSE subscriptions.status END,
      updated_at = now();
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.has_payment_method_on_file()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT COALESCE(
    (
      SELECT s.has_payment_method
      FROM public.subscriptions s
      JOIN public.users u ON u.id = s.user_id
      WHERE u.auth_id = auth.uid()
      ORDER BY s.updated_at DESC
      LIMIT 1
    ),
    false
  );
$$;

-- Publish gate follows card on file only (status must match — see saveSubscriptionBillingState)
CREATE OR REPLACE FUNCTION public.is_active_subscriber()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT public.has_payment_method_on_file();
$$;

-- One-time repair: status stuck active while card removed
UPDATE public.subscriptions
SET status = 'canceled', updated_at = now()
WHERE has_payment_method = false
  AND status IN ('active', 'trialing');
