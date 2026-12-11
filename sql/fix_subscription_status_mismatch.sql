-- Run if has_payment_method = false but status is still active/trialing
UPDATE public.subscriptions
SET
  status = 'canceled'::subscription_status,
  updated_at = now()
WHERE COALESCE(has_payment_method, false) = false
  AND status IN ('active', 'trialing');

-- Re-apply gate (card on file only)
CREATE OR REPLACE FUNCTION public.is_active_subscriber()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT public.has_payment_method_on_file();
$$;
