-- ============================================================
--  RESET — run BEFORE 01_schema.sql
--
--  Supabase Table Editor deletes tables but leaves enum types,
--  triggers, and functions. Re-running 01_schema.sql then fails with:
--    ERROR: type "user_role" already exists
--
--  Run this entire file once, then:
--    01_schema.sql → fix_users_rls_and_register.sql
-- ============================================================

-- Auth trigger (survives table drops)
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

-- App RPC / triggers on public schema
DROP FUNCTION IF EXISTS public.register_user(jsonb) CASCADE;
DROP FUNCTION IF EXISTS public.complete_my_profile(jsonb) CASCADE;
DROP FUNCTION IF EXISTS public.complete_my_profile(text, text, text, text) CASCADE;
DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE;

-- Core enums from 01_schema.sql (CASCADE clears any leftover column refs)
DROP TYPE IF EXISTS payout_status CASCADE;
DROP TYPE IF EXISTS connection_status CASCADE;
DROP TYPE IF EXISTS bid_status CASCADE;
DROP TYPE IF EXISTS invite_status CASCADE;
DROP TYPE IF EXISTS project_status CASCADE;
DROP TYPE IF EXISTS project_visibility CASCADE;
DROP TYPE IF EXISTS subscription_status CASCADE;
DROP TYPE IF EXISTS user_role CASCADE;

-- Optional — only if you already ran later migration files
DROP TYPE IF EXISTS guest_response_status CASCADE;
DROP TYPE IF EXISTS chunk_status CASCADE;
DROP TYPE IF EXISTS chunk_type CASCADE;
DROP TYPE IF EXISTS billing_interval CASCADE;
DROP TYPE IF EXISTS comm_payout_leg CASCADE;
DROP TYPE IF EXISTS claim_status CASCADE;
DROP TYPE IF EXISTS commission_eligibility CASCADE;
DROP TYPE IF EXISTS commission_trigger CASCADE;

NOTIFY pgrst, 'reload schema';
