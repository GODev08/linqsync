-- ============================================================
--  LINQSYNC — REGISTER USER (public.users)
--  Run in Supabase SQL Editor AFTER 01_schema.sql
--
--  Flow:
--    1. App: supabase.auth.signUp()  → row in auth.users (Authentication)
--    2. Trigger OR app RPC register_user → row in public.users (+ referral_code)
-- ============================================================

-- ── RLS on users (required for app) ──
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users_read_all" ON public.users;
CREATE POLICY "users_read_all"
  ON public.users FOR SELECT
  USING (is_active = true);

DROP POLICY IF EXISTS "users_read_own" ON public.users;
CREATE POLICY "users_read_own"
  ON public.users FOR SELECT
  USING (auth_id = auth.uid());

DROP POLICY IF EXISTS "users_insert_own" ON public.users;
CREATE POLICY "users_insert_own"
  ON public.users FOR INSERT
  TO authenticated
  WITH CHECK (auth_id = auth.uid());

DROP POLICY IF EXISTS "users_update_own" ON public.users;
CREATE POLICY "users_update_own"
  ON public.users FOR UPDATE
  USING (auth_id = auth.uid());

GRANT USAGE ON SCHEMA public TO authenticated, anon;
GRANT SELECT, INSERT, UPDATE ON public.users TO authenticated;
GRANT SELECT ON public.users TO anon;

-- ── Shared logic: insert profile for auth.uid() ──
CREATE OR REPLACE FUNCTION public.register_user(profile jsonb DEFAULT '{}'::jsonb)
RETURNS TABLE (
  user_id uuid,
  referral_code text,
  referred_by uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_auth_id     uuid := auth.uid();
  v_user_id     uuid;
  v_referred_by uuid;
  v_role        user_role;
  v_email       text;
  v_full_name   text;
  v_referral    text;
  v_specialty   text;
  v_code        text;
BEGIN
  IF v_auth_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated — sign up or sign in first';
  END IF;

  SELECT u.id, u.referral_code, u.referred_by
  INTO v_user_id, v_code, v_referred_by
  FROM public.users u
  WHERE u.auth_id = v_auth_id;

  IF v_user_id IS NOT NULL THEN
    user_id := v_user_id;
    referral_code := v_code;
    referred_by := v_referred_by;
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT au.email INTO v_email FROM auth.users au WHERE au.id = v_auth_id;
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Auth user not found for id %', v_auth_id;
  END IF;

  v_full_name := NULLIF(trim(profile->>'full_name'), '');
  IF v_full_name IS NULL THEN
    v_full_name := COALESCE(
      NULLIF(trim((SELECT raw_user_meta_data->>'full_name' FROM auth.users WHERE id = v_auth_id)), ''),
      split_part(v_email, '@', 1)
    );
  END IF;

  v_referral := NULLIF(trim(profile->>'referral_code'), '');
  v_specialty := NULLIF(trim(profile->>'specialty'), '');

  BEGIN
    v_role := NULLIF(trim(profile->>'role'), '')::user_role;
  EXCEPTION
    WHEN OTHERS THEN
      v_role := 'other';
  END;
  v_role := COALESCE(v_role, 'other');

  IF v_referral IS NOT NULL THEN
    SELECT u.id INTO v_referred_by FROM public.users u WHERE u.referral_code = v_referral;
  END IF;

  PERFORM set_config('row_security', 'off', true);

  INSERT INTO public.users (auth_id, email, full_name, role, specialty, referred_by)
  VALUES (v_auth_id, v_email, v_full_name, v_role, v_specialty, v_referred_by)
  RETURNING id, users.referral_code, users.referred_by
  INTO v_user_id, v_code, v_referred_by;

  user_id := v_user_id;
  referral_code := v_code;
  referred_by := v_referred_by;
  RETURN NEXT;
END;
$$;

ALTER FUNCTION public.register_user(jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.register_user(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_user(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_user(jsonb) TO service_role;

-- App alias (older name)
CREATE OR REPLACE FUNCTION public.complete_my_profile(profile jsonb)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.user_id FROM public.register_user(profile) AS r LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.complete_my_profile(jsonb) TO authenticated;

-- ── Auto-register on auth signup (runs as auth admin; cannot use auth.uid()) ──
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_referred_by   uuid;
  v_referral_code text;
  v_role          user_role;
  v_full_name     text;
  v_specialty     text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.users WHERE auth_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  v_referral_code := NULLIF(trim(NEW.raw_user_meta_data->>'referral_code'), '');
  IF v_referral_code IS NOT NULL THEN
    SELECT id INTO v_referred_by FROM public.users WHERE referral_code = v_referral_code;
  END IF;

  v_full_name := NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), '');
  IF v_full_name IS NULL THEN
    v_full_name := split_part(NEW.email, '@', 1);
  END IF;

  v_specialty := NULLIF(trim(NEW.raw_user_meta_data->>'specialty'), '');

  BEGIN
    v_role := NULLIF(trim(NEW.raw_user_meta_data->>'role'), '')::user_role;
  EXCEPTION
    WHEN OTHERS THEN
      v_role := 'other';
  END;
  v_role := COALESCE(v_role, 'other');

  INSERT INTO public.users (auth_id, email, full_name, role, specialty, referred_by)
  VALUES (NEW.id, NEW.email, v_full_name, v_role, v_specialty, v_referred_by);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

ALTER FUNCTION public.handle_new_user() OWNER TO postgres;
GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
GRANT INSERT ON public.users TO supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.register_user(jsonb) TO supabase_auth_admin;

-- ── Backfill: Auth users → public.users ──
INSERT INTO public.users (auth_id, email, full_name, role, referred_by)
SELECT
  au.id,
  au.email,
  COALESCE(NULLIF(trim(au.raw_user_meta_data->>'full_name'), ''), split_part(au.email, '@', 1)),
  COALESCE(NULLIF(trim(au.raw_user_meta_data->>'role'), '')::user_role, 'other'::user_role),
  referrer.id
FROM auth.users au
LEFT JOIN public.users referrer
  ON referrer.referral_code = NULLIF(trim(au.raw_user_meta_data->>'referral_code'), '')
WHERE au.email IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.auth_id = au.id)
ON CONFLICT (auth_id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
