-- Mark project invites as accepted when the invitee responds or signs up.
-- Run once in Supabase SQL Editor.

CREATE OR REPLACE FUNCTION public.mark_invites_responded_for_email(
  p_project_id uuid,
  p_email text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.invites
  SET
    status = 'accepted',
    responded_at = COALESCE(responded_at, now())
  WHERE project_id = p_project_id
    AND lower(trim(email)) = lower(trim(p_email))
    AND status = 'pending';

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.mark_invites_responded_for_email(uuid, text) TO service_role;

-- Signup: link user + mark accepted
CREATE OR REPLACE FUNCTION public.link_pending_invites_for_email(
  p_user_id uuid,
  p_email text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.invites
  SET
    recipient_id = p_user_id,
    status = 'accepted',
    responded_at = COALESCE(responded_at, now())
  WHERE lower(trim(email)) = lower(trim(p_email))
    AND status = 'pending'
    AND (recipient_id IS NULL OR recipient_id = p_user_id);

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.link_pending_invites_for_email(uuid, text) TO authenticated;

-- One-time fix for invites already responded before this patch:
-- UPDATE public.invites
-- SET status = 'accepted', responded_at = COALESCE(responded_at, now())
-- WHERE lower(trim(email)) = '' AND status = 'pending';
