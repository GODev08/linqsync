-- Manually grant Tier 2 when Stripe sync cannot find the payment
-- (e.g. test vs live key mismatch). Replace the email below.

UPDATE public.users
SET
  membership_tier = 'tier_2',
  tier_2_activated_at = now(),
  tier_2_expires_at = now() + INTERVAL '1 year'
WHERE email = 'YOUR_EMAIL_HERE';

SELECT email, membership_tier, tier_2_activated_at, tier_2_expires_at
FROM public.users
WHERE email = 'YOUR_EMAIL_HERE';
