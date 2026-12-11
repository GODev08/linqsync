-- DEV: mark card on file in subscriptions (replace YOUR_EMAIL_HERE)
UPDATE public.subscriptions s
SET
  has_payment_method = true,
  stripe_customer_id = COALESCE(s.stripe_customer_id, 'cus_dev_' || replace(s.user_id::text, '-', '')),
  status = 'active',
  payment_method_added_at = COALESCE(s.payment_method_added_at, now()),
  updated_at = now()
FROM public.users u
WHERE s.user_id = u.id
  AND u.email = 'YOUR_EMAIL_HERE';

-- If no row yet:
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
  'cus_dev_' || replace(u.id::text, '-', ''),
  'card_on_file_' || replace(u.id::text, '-', ''),
  'pay_per_use',
  'active'::subscription_status,
  true,
  now(),
  now(),
  now() + interval '10 years'
FROM public.users u
WHERE u.email = 'YOUR_EMAIL_HERE'
  AND NOT EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.user_id = u.id);

SELECT u.email, s.has_payment_method, s.stripe_customer_id, s.status
FROM public.users u
JOIN public.subscriptions s ON s.user_id = u.id
WHERE u.email = 'YOUR_EMAIL_HERE';
