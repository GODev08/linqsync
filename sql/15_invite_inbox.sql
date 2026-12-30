-- =============================================================================
--  LINQSYNC — 15_invite_inbox.sql
-- =============================================================================
--  Lets an invited member see, accept or decline an invite in the app, and
--  makes accepting it mean something:
--
--   • my_invites(): invites sent to me, with the brief's title and sender
--   • accept_invite() / decline_invite(): decide, and tell the project owner
--   • an accepted member can bid on that brief even when it is invite-only
--     (before, only briefs open for bids accepted any)
--   • signing up links pending invites but no longer marks them accepted: that
--     changed the label without giving access
--   • invites change only through these functions. Before, a recipient could
--     update the row directly, for example to extend an expired invite.
--
--  Run AFTER 14_commission_without_recruiter.sql, BEFORE the frontend that uses
--  it. Idempotent; one transaction. Verify with sql/tests/security_checks.sql.
-- =============================================================================

BEGIN;

DROP POLICY IF EXISTS "invites_update" ON public.invites;


-- ─────────────────────────────────────────────────────────────────────────────
--  Accept and decline
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.accept_invite(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me     uuid := public.my_user_id();
  v_email  text := public.my_auth_email();
  v_invite public.invites%ROWTYPE;
  v_new    boolean;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_invite FROM public.invites WHERE token = p_token FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invite not found';
  END IF;

  IF NOT (
    v_invite.recipient_id = v_me
    OR (v_invite.recipient_id IS NULL AND lower(trim(v_invite.email)) = v_email)
  ) THEN
    RAISE EXCEPTION 'This invite was sent to a different account' USING ERRCODE = '42501';
  END IF;

  IF v_invite.status NOT IN ('pending', 'accepted') THEN
    RAISE EXCEPTION 'This invite is %', v_invite.status;
  END IF;
  IF v_invite.status = 'pending' AND v_invite.expires_at < now() THEN
    RAISE EXCEPTION 'This invite has expired. Ask the project owner for a new one.';
  END IF;

  v_new := NOT EXISTS (
    SELECT 1 FROM public.project_members
    WHERE project_id = v_invite.project_id AND user_id = v_me AND status = 'accepted'
  );

  INSERT INTO public.project_members (project_id, user_id, role, status, joined_at)
  VALUES (v_invite.project_id, v_me, v_invite.role, 'accepted', now())
  ON CONFLICT (project_id, user_id) DO UPDATE
    SET status = 'accepted',
        joined_at = coalesce(public.project_members.joined_at, now());

  UPDATE public.invites
  SET status = 'accepted',
      recipient_id = v_me,
      responded_at = coalesce(responded_at, now())
  WHERE id = v_invite.id;

  IF v_new THEN
    INSERT INTO public.notifications (user_id, type, title, body, link)
    SELECT p.owner_id, 'invite_accepted',
           (SELECT full_name FROM public.users WHERE id = v_me) || ' accepted your invite',
           'They can now bid on ' || p.title || '.', '/projects/' || p.id
    FROM public.projects p WHERE p.id = v_invite.project_id;
  END IF;

  RETURN v_invite.project_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decline_invite(p_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me     uuid := public.my_user_id();
  v_invite public.invites%ROWTYPE;
BEGIN
  SELECT * INTO v_invite FROM public.invites WHERE token = p_token FOR UPDATE;
  IF v_me IS NULL OR v_invite.id IS NULL
     OR NOT (v_invite.recipient_id IS NOT DISTINCT FROM v_me
             OR (v_invite.recipient_id IS NULL AND lower(trim(v_invite.email)) = public.my_auth_email())) THEN
    RAISE EXCEPTION 'This invite was sent to a different account' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.project_members
             WHERE project_id = v_invite.project_id AND user_id = v_me AND status = 'accepted') THEN
    RAISE EXCEPTION 'You have already joined this project';
  END IF;
  IF v_invite.status NOT IN ('pending', 'accepted') THEN
    RAISE EXCEPTION 'This invite is %', v_invite.status;
  END IF;

  UPDATE public.invites
  SET status = 'declined', recipient_id = v_me, responded_at = now()
  WHERE id = v_invite.id;

  INSERT INTO public.notifications (user_id, type, title, body, link)
  SELECT p.owner_id, 'invite_declined',
         (SELECT full_name FROM public.users WHERE id = v_me) || ' declined your invite',
         'Project: ' || p.title, '/projects/' || p.id
  FROM public.projects p WHERE p.id = v_invite.project_id;
END;
$$;


-- ─────────────────────────────────────────────────────────────────────────────
--  Inbox
-- ─────────────────────────────────────────────────────────────────────────────
-- `state` is what the member can do, not the raw status: 'open' (accept or
-- decline), 'joined', 'declined' or 'expired'. An invite marked accepted by
-- answering the brief as a guest is still 'open' until the member joins.
CREATE OR REPLACE FUNCTION public.my_invites()
RETURNS TABLE (
  token text, project_id uuid, project_title text, project_location text, share_token text,
  sender_name text, role text, message text, state text, can_bid boolean, has_bid boolean,
  expires_at timestamptz, created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT ON (i.project_id)
         i.token, p.id, p.title, p.location, p.share_token,
         s.full_name, i.role, i.message, x.state,
         x.state = 'joined' AND p.status IN ('active', 'draft') AND b.id IS NULL,
         b.id IS NOT NULL,
         i.expires_at, i.created_at
  FROM public.invites i
  JOIN public.projects p ON p.id = i.project_id
  JOIN public.users s    ON s.id = i.sender_id
  LEFT JOIN public.bids b ON b.project_id = p.id AND b.bidder_id = public.my_user_id()
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN EXISTS (SELECT 1 FROM public.project_members m
                   WHERE m.project_id = p.id AND m.user_id = public.my_user_id() AND m.status = 'accepted') THEN 'joined'
      WHEN i.status = 'declined' THEN 'declined'
      WHEN i.status = 'expired' OR (i.status = 'pending' AND i.expires_at < now()) THEN 'expired'
      ELSE 'open'
    END AS state
  ) x
  WHERE p.owner_id IS DISTINCT FROM public.my_user_id()
    AND (i.recipient_id = public.my_user_id()
         OR (i.recipient_id IS NULL AND lower(trim(i.email)) = public.my_auth_email()))
  -- one line per project: an invite that can still be answered, else the newest
  ORDER BY i.project_id, (x.state = 'open') DESC, i.created_at DESC;
$$;


-- Tell members about an invite inside the app (email is optional and separate).
CREATE OR REPLACE FUNCTION public.notify_invite_recipient()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.notifications (user_id, type, title, body, link)
  SELECT NEW.recipient_id, 'project_invite',
         coalesce((SELECT full_name FROM public.users WHERE id = NEW.sender_id), 'A member') || ' invited you to a project',
         p.title, '/invites'
  FROM public.projects p
  WHERE p.id = NEW.project_id AND NEW.recipient_id IS NOT NULL AND NEW.recipient_id <> p.owner_id;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS notify_invite_recipient ON public.invites;
CREATE TRIGGER notify_invite_recipient
  AFTER INSERT ON public.invites
  FOR EACH ROW EXECUTE FUNCTION public.notify_invite_recipient();


-- Signing up connects the invite to the account; the member still decides.
CREATE OR REPLACE FUNCTION public.link_pending_invites_for_email(
  p_user_id uuid,
  p_email text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_email   text;
  v_count   integer;
BEGIN
  IF public.request_is_privileged() THEN
    v_user_id := p_user_id;
    v_email   := lower(trim(p_email));
  ELSE
    v_user_id := public.my_user_id();
    v_email   := public.my_auth_email();
    IF v_user_id IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id <> v_user_id THEN
      RAISE EXCEPTION 'You can only link your own invites' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_user_id IS NULL OR v_email IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.invites
  SET recipient_id = v_user_id
  WHERE lower(trim(email)) = v_email
    AND status = 'pending'
    AND (recipient_id IS NULL OR recipient_id = v_user_id);

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;


-- ─────────────────────────────────────────────────────────────────────────────
--  Bids: open briefs, or briefs the member accepted an invite to
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.can_bid_on_project(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.id = p_project_id
      AND p.status IN ('active', 'draft')
      AND (p.visibility = 'open_bids' OR public.is_project_member(p.id))
  );
$$;

DROP POLICY IF EXISTS "bids_insert" ON public.bids;
CREATE POLICY "bids_insert"
  ON public.bids FOR INSERT
  TO authenticated
  WITH CHECK (
    bidder_id = public.my_user_id()
    AND public.is_active_subscriber()
    AND public.can_bid_on_project(project_id)
  );

REVOKE ALL ON FUNCTION public.notify_invite_recipient()                     FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_invite(text)                           FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decline_invite(text)                          FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_invites()                                  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_bid_on_project(uuid)                      FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.link_pending_invites_for_email(uuid, text)    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_invite(text), public.decline_invite(text), public.my_invites(),
                          public.can_bid_on_project(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.link_pending_invites_for_email(uuid, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
