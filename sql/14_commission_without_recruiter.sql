-- =============================================================================
--  LINQSYNC — 14_commission_without_recruiter.sql
-- =============================================================================
--  A commission is split between the sharer, the member who recruited them
--  (their "upline") and LinqSync. When there is nobody to pay the recruiter's
--  share to, the owner is no longer charged for it; before, LinqSync kept it.
--
--  Applies when the sharer has no recruiter, the recruiter's account is gone,
--  or the recruiter is the project owner (who would be paying themselves).
--  The amounts are fixed when the claim is submitted, as before.
--
--  Run AFTER 13_commission_claims.sql. Idempotent; one transaction.
--  Verify with sql/tests/security_checks.sql.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.set_claim_totals()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.upline_id = NEW.owner_id
     OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = NEW.upline_id AND is_active) THEN
    NEW.upline_id := NULL;
  END IF;

  IF NEW.upline_id IS NULL THEN
    NEW.total_cents         := NEW.total_cents - NEW.upline_cents;
    NEW.upline_cents        := 0;
    NEW.upline_cents_actual := 0;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_claim_totals() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS set_claim_totals ON public.commission_claims;
CREATE TRIGGER set_claim_totals
  BEFORE INSERT ON public.commission_claims
  FOR EACH ROW EXECUTE FUNCTION public.set_claim_totals();

COMMIT;
