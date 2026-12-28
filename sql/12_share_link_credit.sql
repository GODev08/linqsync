-- =============================================================================
--  LINQSYNC — 12_share_link_credit.sql
-- =============================================================================
--  Records who brought a guest or bidder to a brief.
--
--  A Tier 2 member shares /brief/<token>?via=<tag>; the tag is theirs for that
--  project (get_or_create_share_tag, 08). When someone who opened that link
--  responds or bids, the row stores the tag and the member it belongs to.
--
--   • bids / guest_responses: referral_tag (sent by the app) and referrer_id
--     (set here from the tag, never by the client; fixed once recorded)
--   • tagged_share_links: click_count, response_count and bid_count, kept here
--   • no credit for your own response or bid, for the project owner, or for a
--     tag that belongs to another project
--
--  This is evidence for a commission claim. It does not create or pay one.
--
--  Also closes two gaps found on the way:
--   • a bidder could insert a bid that was already 'accepted'
--   • a Tier 2 member could insert their own share link with made-up counters
--
--  Run AFTER 11_member_privacy.sql, BEFORE deploying handle-brief-view,
--  handle-brief-response and the frontend that use it. Idempotent; one
--  transaction. Verify with sql/tests/security_checks.sql.
-- =============================================================================

BEGIN;

ALTER TABLE public.bids
  ADD COLUMN IF NOT EXISTS referral_tag text,
  ADD COLUMN IF NOT EXISTS referrer_id  uuid;
ALTER TABLE public.guest_responses
  ADD COLUMN IF NOT EXISTS referral_tag text,
  ADD COLUMN IF NOT EXISTS referrer_id  uuid;
ALTER TABLE public.project_brief_views
  ADD COLUMN IF NOT EXISTS referral_tag text;
ALTER TABLE public.tagged_share_links
  ADD COLUMN IF NOT EXISTS bid_count integer NOT NULL DEFAULT 0;

-- No ON DELETE action on purpose: a credit is part of other people's records,
-- so deleting the sharer's account retires their profile (09) and keeps it.
ALTER TABLE public.bids            DROP CONSTRAINT IF EXISTS bids_referrer_id_fkey;
ALTER TABLE public.guest_responses DROP CONSTRAINT IF EXISTS guest_responses_referrer_id_fkey;
ALTER TABLE public.bids
  ADD CONSTRAINT bids_referrer_id_fkey FOREIGN KEY (referrer_id) REFERENCES public.users(id);
ALTER TABLE public.guest_responses
  ADD CONSTRAINT guest_responses_referrer_id_fkey FOREIGN KEY (referrer_id) REFERENCES public.users(id);

CREATE INDEX IF NOT EXISTS idx_brief_views_referral
  ON public.project_brief_views (referral_tag, ip_hash, viewed_at)
  WHERE referral_tag IS NOT NULL;


-- ─────────────────────────────────────────────────────────────────────────────
--  Set the credit when a bid or response is created; keep it fixed afterwards
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_referral_credit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_person uuid;
  v_email  text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.referral_tag, NEW.referrer_id) IS DISTINCT FROM (OLD.referral_tag, OLD.referrer_id)
       AND NOT public.request_is_privileged() THEN
      RAISE EXCEPTION 'The referral credit cannot be changed' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'bids' THEN
    v_person := NEW.bidder_id;
    IF NOT public.request_is_privileged() THEN
      NEW.status      := 'submitted';   -- only the owner moves a bid forward
      NEW.reviewed_at := NULL;
    END IF;
  ELSE
    v_person := NEW.responder_id;
    v_email  := lower(trim(NEW.responder_email));
  END IF;

  NEW.referrer_id := (
    SELECT t.member_id
    FROM public.tagged_share_links t
    JOIN public.users u    ON u.id = t.member_id
    JOIN public.projects p ON p.id = t.project_id
    WHERE t.tag = NEW.referral_tag
      AND t.project_id = NEW.project_id
      AND u.is_active
      AND t.member_id <> p.owner_id
      AND t.member_id IS DISTINCT FROM v_person
      AND lower(u.email) IS DISTINCT FROM v_email
  );
  IF NEW.referrer_id IS NULL THEN
    NEW.referral_tag := NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS set_referral_credit ON public.bids;
CREATE TRIGGER set_referral_credit
  BEFORE INSERT OR UPDATE ON public.bids
  FOR EACH ROW EXECUTE FUNCTION public.set_referral_credit();

DROP TRIGGER IF EXISTS set_referral_credit ON public.guest_responses;
CREATE TRIGGER set_referral_credit
  BEFORE INSERT OR UPDATE ON public.guest_responses
  FOR EACH ROW EXECUTE FUNCTION public.set_referral_credit();


-- ─────────────────────────────────────────────────────────────────────────────
--  Counters the sharer sees (repeat opens from one address count once a day)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.count_share_link_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.referral_tag IS NULL THEN
    RETURN NULL;
  END IF;

  IF TG_TABLE_NAME = 'project_brief_views' THEN
    IF EXISTS (
      SELECT 1 FROM public.project_brief_views v
      WHERE v.referral_tag = NEW.referral_tag
        AND v.ip_hash IS NOT DISTINCT FROM NEW.ip_hash
        AND v.viewed_at > NEW.viewed_at - interval '24 hours'
        AND v.id <> NEW.id
    ) THEN
      RETURN NULL;
    END IF;
  END IF;

  UPDATE public.tagged_share_links
     SET click_count    = click_count    + (TG_TABLE_NAME = 'project_brief_views')::int,
         response_count = response_count + (TG_TABLE_NAME = 'guest_responses')::int,
         bid_count      = bid_count      + (TG_TABLE_NAME = 'bids')::int
   WHERE tag = NEW.referral_tag AND project_id = NEW.project_id;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS count_share_link_activity ON public.project_brief_views;
CREATE TRIGGER count_share_link_activity
  AFTER INSERT ON public.project_brief_views
  FOR EACH ROW EXECUTE FUNCTION public.count_share_link_activity();

DROP TRIGGER IF EXISTS count_share_link_activity ON public.guest_responses;
CREATE TRIGGER count_share_link_activity
  AFTER INSERT ON public.guest_responses
  FOR EACH ROW EXECUTE FUNCTION public.count_share_link_activity();

DROP TRIGGER IF EXISTS count_share_link_activity ON public.bids;
CREATE TRIGGER count_share_link_activity
  AFTER INSERT ON public.bids
  FOR EACH ROW EXECUTE FUNCTION public.count_share_link_activity();

REVOKE ALL ON FUNCTION public.set_referral_credit()       FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.count_share_link_activity() FROM PUBLIC, anon, authenticated;


-- Share links are created only by get_or_create_share_tag().
DROP POLICY IF EXISTS "tagged_links_insert_own" ON public.tagged_share_links;

NOTIFY pgrst, 'reload schema';

COMMIT;
