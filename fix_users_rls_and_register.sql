-- ============================================================
--  FIX: "new row violates row-level security policy" on users
--  Run this ENTIRE script in Supabase → SQL Editor (once)
--  Safe to re-run. Does NOT change your table columns.
-- ============================================================

-- 1) Policies so the app can read/insert own profile
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users_read_all" ON public.users;
CREATE POLICY "users_read_all"
  ON public.users FOR SELECT
  USING (is_active = true);

DROP POLICY IF EXISTS "users_read_own" ON public.users;
CREATE POLICY "users_read_own"
  ON public.users FOR SELECT
  TO authenticated
  USING (auth_id = auth.uid());

DROP POLICY IF EXISTS "users_insert_own" ON public.users;
CREATE POLICY "users_insert_own"
  ON public.users FOR INSERT
  TO authenticated
  WITH CHECK (auth_id = auth.uid());

DROP POLICY IF EXISTS "users_update_own" ON public.users;
CREATE POLICY "users_update_own"
  ON public.users FOR UPDATE
  TO authenticated
  USING (auth_id = auth.uid())
  WITH CHECK (auth_id = auth.uid());

GRANT USAGE ON SCHEMA public TO authenticated, anon;
GRANT SELECT, INSERT, UPDATE ON public.users TO authenticated;
GRANT SELECT ON public.users TO anon;

-- 2) Register function (bypasses RLS — use this from the app)
DROP FUNCTION IF EXISTS public.register_user(jsonb);
DROP FUNCTION IF EXISTS public.complete_my_profile(jsonb);
DROP FUNCTION IF EXISTS public.complete_my_profile(text, text, text, text);

CREATE OR REPLACE FUNCTION public.register_user(profile jsonb DEFAULT '{}'::jsonb)
RETURNS uuid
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
BEGIN
  IF v_auth_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT id INTO v_user_id FROM public.users WHERE auth_id = v_auth_id;
  IF v_user_id IS NOT NULL THEN
    RETURN v_user_id;
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_auth_id;
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Auth user not found';
  END IF;

  v_full_name := NULLIF(trim(profile->>'full_name'), '');
  IF v_full_name IS NULL THEN
    v_full_name := split_part(v_email, '@', 1);
  END IF;

  v_referral := NULLIF(trim(profile->>'referral_code'), '');
  v_specialty := NULLIF(trim(profile->>'specialty'), '');

  BEGIN
    v_role := NULLIF(trim(profile->>'role'), '')::user_role;
  EXCEPTION WHEN OTHERS THEN
    v_role := 'other';
  END;
  v_role := COALESCE(v_role, 'other');

  IF v_referral IS NOT NULL THEN
    SELECT id INTO v_referred_by FROM public.users WHERE referral_code = v_referral;
  END IF;

  PERFORM set_config('row_security', 'off', true);

  INSERT INTO public.users (auth_id, email, full_name, role, specialty, referred_by)
  VALUES (v_auth_id, v_email, v_full_name, v_role, v_specialty, v_referred_by)
  RETURNING id INTO v_user_id;

  RETURN v_user_id;
END;
$$;

ALTER FUNCTION public.register_user(jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.register_user(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_user(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_user(jsonb) TO service_role;

-- 3) Auto-create profile when Auth user is created
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_referred_by uuid;
  v_role        user_role;
  v_full_name   text;
  v_referral    text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.users WHERE auth_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  v_referral := NULLIF(trim(NEW.raw_user_meta_data->>'referral_code'), '');
  IF v_referral IS NOT NULL THEN
    SELECT id INTO v_referred_by FROM public.users WHERE referral_code = v_referral;
  END IF;

  v_full_name := NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), '');
  IF v_full_name IS NULL THEN
    v_full_name := split_part(NEW.email, '@', 1);
  END IF;

  BEGIN
    v_role := NULLIF(trim(NEW.raw_user_meta_data->>'role'), '')::user_role;
  EXCEPTION WHEN OTHERS THEN
    v_role := 'other';
  END;

  INSERT INTO public.users (auth_id, email, full_name, role, specialty, referred_by)
  VALUES (
    NEW.id,
    NEW.email,
    v_full_name,
    COALESCE(v_role, 'other'),
    NULLIF(trim(NEW.raw_user_meta_data->>'specialty'), ''),
    v_referred_by
  );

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

-- 4) Backfill existing Authentication users into public.users
INSERT INTO public.users (auth_id, email, full_name, role)
SELECT
  au.id,
  au.email,
  COALESCE(NULLIF(trim(au.raw_user_meta_data->>'full_name'), ''), split_part(au.email, '@', 1)),
  COALESCE(NULLIF(trim(au.raw_user_meta_data->>'role'), '')::user_role, 'other'::user_role)
FROM auth.users au
WHERE au.email IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.auth_id = au.id)
ON CONFLICT (auth_id) DO NOTHING;

NOTIFY pgrst, 'reload schema';

-- Verify (should show 4 policies including users_insert_own):
-- SELECT policyname, cmd FROM pg_policies WHERE tablename = 'users';
