-- ============================================================
--  Signup: resolve referrer by share code OR pending project invite email
--  Run once in Supabase SQL Editor (does not edit 02_rls.sql).
--
--  Fixes: invited user signs up with same email but gets
--  "referrer code was not found" (project invite ≠ share code).
-- ============================================================

CREATE OR REPLACE FUNCTION public.resolve_signup_referrer(
  p_referrer_code text DEFAULT NULL,
  p_signup_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
DECLARE
  v_code text := NULLIF(trim(p_referrer_code), '');
  v_email text := NULLIF(trim(lower(p_signup_email)), '');
  v_referrer_id uuid;
  v_referral_code text;
BEGIN
  -- 1) Pending project invite (email) — before share code so a bad ?ref= does not block invites
  IF v_email IS NOT NULL THEN
    SELECT u.id, u.referral_code
    INTO v_referrer_id, v_referral_code
    FROM public.invites i
    JOIN public.users u ON u.id = i.sender_id
    WHERE lower(trim(i.email)) = v_email
      AND i.status = 'pending'
    ORDER BY i.created_at DESC
    LIMIT 1;

    IF v_referrer_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'referrer_id', v_referrer_id,
        'referral_code', v_referral_code,
        'source', 'project_invite'
      );
    END IF;
  END IF;

  -- 2) Explicit share code (join?ref= or typed on signup)
  IF v_code IS NOT NULL THEN
    SELECT u.id, u.referral_code
    INTO v_referrer_id, v_referral_code
    FROM public.users u
    WHERE u.referral_code = v_code
      AND u.is_active = true;

    IF v_referrer_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'referrer_id', v_referrer_id,
        'referral_code', v_referral_code,
        'source', 'referral_code'
      );
    END IF;

    RETURN jsonb_build_object('referrer_id', null, 'invalid_code', true);
  END IF;

  RETURN jsonb_build_object('referrer_id', null);
END;
$$;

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

GRANT EXECUTE ON FUNCTION public.resolve_signup_referrer(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.link_pending_invites_for_email(uuid, text) TO authenticated;

-- Optional: register_user accepts direct referred_by_id from app
CREATE OR REPLACE FUNCTION public.register_user(profile jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auth_id       uuid;
  v_email         text;
  v_full_name     text;
  v_role          user_role;
  v_specialty     text;
  v_referral      text;
  v_referred_by   uuid;
  v_referred_by_id uuid;
  v_user_id       uuid;
BEGIN
  v_auth_id := auth.uid();
  IF v_auth_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_email := NULLIF(trim(profile->>'email'), '');
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'email is required';
  END IF;

  v_full_name := COALESCE(NULLIF(trim(profile->>'full_name'), ''), 'Member');
  v_specialty := NULLIF(trim(profile->>'specialty'), '');

  BEGIN
    v_role := NULLIF(trim(profile->>'role'), '')::user_role;
  EXCEPTION WHEN OTHERS THEN
    v_role := 'other';
  END;
  v_role := COALESCE(v_role, 'other');

  v_referral := NULLIF(trim(COALESCE(profile->>'referrer_code', profile->>'referral_code')), '');

  IF profile->>'referred_by_id' IS NOT NULL
     AND trim(profile->>'referred_by_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_referred_by_id := (trim(profile->>'referred_by_id'))::uuid;
    SELECT id INTO v_referred_by FROM public.users WHERE id = v_referred_by_id AND is_active = true;
  END IF;

  IF v_referred_by IS NULL AND v_referral IS NOT NULL THEN
    SELECT id INTO v_referred_by FROM public.users WHERE referral_code = v_referral AND is_active = true;
    IF v_referred_by IS NULL THEN
      RAISE EXCEPTION 'Invalid referrer code: %', v_referral;
    END IF;
  END IF;

  INSERT INTO public.users (auth_id, email, full_name, role, specialty, referred_by)
  VALUES (v_auth_id, v_email, v_full_name, v_role, v_specialty, v_referred_by)
  ON CONFLICT (auth_id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    role = EXCLUDED.role,
    specialty = EXCLUDED.specialty,
    referred_by = COALESCE(EXCLUDED.referred_by, public.users.referred_by),
    updated_at = now()
  RETURNING id INTO v_user_id;

  PERFORM public.link_pending_invites_for_email(v_user_id, v_email);

  RETURN v_user_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.register_user(jsonb) TO authenticated;
