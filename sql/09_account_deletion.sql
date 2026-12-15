-- =============================================================================
--  LINQSYNC — 09_account_deletion.sql
-- =============================================================================
--  public.users is linked to auth.users only by users.auth_id (no foreign key),
--  so deleting an account in Supabase Auth used to leave its profile behind:
--  still active, still listed in public_profiles, public card still online, and
--  its email still taken, so the address could never sign up again.
--
--  After this migration, deleting an auth account:
--   • deletes the profile (with its card, billing row, memberships and
--     notifications) when nothing else refers to it, or
--   • keeps the profile when it is part of other records (projects, bids,
--     messages, commission claims, payouts, referrals) or has Tier 2 payments,
--     but retires it: deactivated (hidden from every member and from
--     public_profiles), public card removed, email replaced so the address can
--     sign up again.
--  Deleting an account never fails because of the profile.
--
--  Run AFTER 08_security_hardening.sql. Idempotent; one transaction.
--  Verify with sql/tests/security_checks.sql.
-- =============================================================================

BEGIN;

-- Server-only: retire one profile. Returns 'deleted', 'deactivated' or 'missing'.
CREATE OR REPLACE FUNCTION public.retire_member_profile(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_user_id) THEN
    RETURN 'missing';
  END IF;

  -- Tier 2 payments are financial records: never let them cascade away.
  IF NOT EXISTS (SELECT 1 FROM public.tier_2_payments WHERE user_id = p_user_id) THEN
    BEGIN
      DELETE FROM public.users WHERE id = p_user_id;
      RETURN 'deleted';
    EXCEPTION WHEN foreign_key_violation THEN
      NULL;  -- referenced by other records: keep the row, retire it below
    END;
  END IF;

  DELETE FROM public.professional_cards WHERE user_id = p_user_id;

  UPDATE public.users
     SET is_active = false,
         email     = format('deleted-%s@deleted.invalid', id)
   WHERE id = p_user_id;
  RETURN 'deactivated';
END $$;

REVOKE ALL ON FUNCTION public.retire_member_profile(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.retire_member_profile(uuid) TO service_role;


CREATE OR REPLACE FUNCTION public.handle_auth_user_deleted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.retire_member_profile(u.id) FROM public.users u WHERE u.auth_id = OLD.id;
  RETURN OLD;
END $$;

REVOKE ALL ON FUNCTION public.handle_auth_user_deleted() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_deleted ON auth.users;
CREATE TRIGGER on_auth_user_deleted
  AFTER DELETE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_deleted();


-- One-time: retire profiles whose auth account is already gone.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT u.id FROM public.users u
    WHERE NOT EXISTS (SELECT 1 FROM auth.users a WHERE a.id = u.auth_id)
      AND u.email NOT LIKE 'deleted-%@deleted.invalid'
  LOOP
    RAISE NOTICE '09_account_deletion: orphaned profile % → %', r.id, public.retire_member_profile(r.id);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
