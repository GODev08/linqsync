-- ============================================================
--  DEV: grant active subscription so you can publish briefs
--
--  Replace YOUR_EMAIL_HERE everywhere below, then run the
--  whole script in Supabase SQL Editor.
--
--  After success: refresh the app (or sign out / sign in).
-- ============================================================

-- ── SET YOUR EMAIL HERE (one place) ─────────────────────────

-- 1) Diagnose
SELECT
  u.id AS user_id,
  u.email,
  u.auth_id,
  s.id AS subscription_id,
  s.status AS subscription_status
FROM public.users u
LEFT JOIN public.subscriptions s ON s.user_id = u.id
WHERE u.email = 'YOUR_EMAIL_HERE';

-- 2) Insert dev subscription (if none active/trialing)
INSERT INTO public.subscriptions (
  user_id,
  stripe_customer_id,
  stripe_subscription_id,
  stripe_price_id,
  status,
  has_payment_method,
  current_period_start,
  current_period_end
)
SELECT
  u.id,
  'cus_dev_' || replace(u.id::text, '-', ''),
  'sub_dev_' || replace(u.id::text, '-', ''),
  'price_dev_test',
  'active'::subscription_status,
  true,
  now(),
  now() + interval '1 year'
FROM public.users u
WHERE u.email = 'YOUR_EMAIL_HERE'
  AND NOT EXISTS (
    SELECT 1 FROM public.subscriptions s
    WHERE s.user_id = u.id
      AND s.status IN ('active', 'trialing')
  );

-- 2b) If you ran 05_chunks_and_guest_responses.sql, billing_interval column exists:
-- INSERT INTO public.subscriptions (..., billing_interval)
-- SELECT ..., 'monthly'::billing_interval FROM ... (same as above)

-- 3) Re-activate existing subscription if status is canceled etc.
UPDATE public.subscriptions s
SET
  status = 'active',
  has_payment_method = true,
  payment_method_added_at = COALESCE(s.payment_method_added_at, now()),
  current_period_end = now() + interval '1 year',
  updated_at = now()
FROM public.users u
WHERE s.user_id = u.id
  AND u.email = 'YOUR_EMAIL_HERE'
  AND s.status NOT IN ('active', 'trialing');

-- 4) Confirm — must show status = active or trialing
SELECT
  u.email,
  s.status,
  s.stripe_subscription_id,
  s.current_period_end
FROM public.users u
JOIN public.subscriptions s ON s.user_id = u.id
WHERE u.email = 'YOUR_EMAIL_HERE';
