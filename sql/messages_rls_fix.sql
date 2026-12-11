-- Fix: "new row violates row-level security policy for table messages"
-- Cause: is_active_subscriber() still checks subscription status only, while
-- pay-per-use billing uses subscriptions.has_payment_method.
--
-- Run in Supabase SQL Editor AFTER sql/subscriptions_card_on_file.sql
-- (safe to re-run)

-- Ensure column exists (no-op if already applied)
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS has_payment_method BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.has_payment_method_on_file()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT s.has_payment_method
      FROM public.subscriptions s
      INNER JOIN public.users u ON u.id = s.user_id
      WHERE u.auth_id = auth.uid()
      ORDER BY s.updated_at DESC NULLS LAST
      LIMIT 1
    ),
    false
  );
$$;

-- Align all write gates (messages, bids, invites, …) with card-on-file
CREATE OR REPLACE FUNCTION public.is_active_subscriber()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.has_payment_method_on_file()
     OR EXISTS (
       SELECT 1
       FROM public.subscriptions s
       INNER JOIN public.users u ON u.id = s.user_id
       WHERE u.auth_id = auth.uid()
         AND s.status IN ('active', 'trialing')
     );
$$;

-- Re-assert messages insert policy (unchanged shape, now uses fixed function)
DROP POLICY IF EXISTS "messages_insert" ON public.messages;
CREATE POLICY "messages_insert"
  ON public.messages FOR INSERT
  WITH CHECK (
    sender_id = my_user_id()
    AND is_active_subscriber()
  );
