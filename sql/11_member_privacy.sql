-- =============================================================================
--  LINQSYNC — 11_member_privacy.sql
-- =============================================================================
--  Signed-in members could read every column of every active member's row in
--  public.users: email, Stripe payout account id, referral code, membership.
--  After this migration a member can read only their OWN users row. Everyone
--  else is visible through public.public_profiles (safe columns only).
--
--  Three things relied on reading other members' rows and are moved first:
--   1. invites:       the recipient is now matched by email inside the database
--   2. referral_tree: recruits come from a function limited to the caller's tree
--   3. storage:       project members opening the owner's attachments
--
--  Deploy the frontend that reads public_profiles BEFORE running this on a live
--  project; older frontends show empty names in Discover, bids and messages.
--
--  Run AFTER 10_realtime.sql. Idempotent; one transaction.
--  Verify with sql/tests/security_checks.sql.
-- =============================================================================

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
--  1. INVITES — match the recipient by email on the server
--     A trigger rather than a lookup function: a callable "email → member"
--     lookup would let anyone test which addresses have accounts. It also means
--     the client can no longer point an invite at an arbitrary member.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_invite_recipient()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.request_is_privileged() AND NEW.recipient_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  NEW.recipient_id := (
    SELECT u.id FROM public.users u
    WHERE lower(u.email) = lower(trim(NEW.email)) AND u.is_active
    LIMIT 1
  );
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.set_invite_recipient() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS set_invite_recipient ON public.invites;
CREATE TRIGGER set_invite_recipient
  BEFORE INSERT ON public.invites
  FOR EACH ROW EXECUTE FUNCTION public.set_invite_recipient();


-- ─────────────────────────────────────────────────────────────────────────────
--  2. REFERRAL TREE — the caller's own recruits only
--     Same rows and columns as before; downline_summary builds on this view.
--     The view stays security_invoker, the function does the scoping.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.referral_tree_rows()
RETURNS TABLE (
  earner_id uuid, member_id uuid, parent_id uuid,
  member_name text, member_role public.user_role, level integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH RECURSIVE ctx AS (
    SELECT public.request_is_privileged() AS privileged, public.my_user_id() AS me
  ),
  tree AS (
    SELECT u.id AS root_id, u.id AS member_id, u.referred_by AS parent_id,
           u.full_name, u.role, 0 AS depth, ARRAY[u.id] AS path
    FROM public.users u, ctx
    WHERE ctx.privileged OR u.id = ctx.me

    UNION ALL

    SELECT t.root_id, u.id, u.referred_by, u.full_name, u.role, t.depth + 1, t.path || u.id
    FROM public.users u
    JOIN tree t ON u.referred_by = t.member_id
    CROSS JOIN ctx
    WHERE t.depth < 5
      AND NOT u.id = ANY (t.path)
      AND (u.is_active OR ctx.privileged)
  )
  SELECT root_id, member_id, parent_id, full_name, role, depth
  FROM tree
  WHERE depth > 0;
$$;

REVOKE ALL ON FUNCTION public.referral_tree_rows() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.referral_tree_rows() TO authenticated, service_role;

CREATE OR REPLACE VIEW public.referral_tree
WITH (security_invoker = true)
AS
SELECT earner_id, member_id, parent_id, member_name, member_role, level
FROM public.referral_tree_rows();


-- ─────────────────────────────────────────────────────────────────────────────
--  3. STORAGE — accepted project members may open the owner's attachments
--     (same rule as before, without reading the owner's users row as the caller)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.can_read_project_attachment(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    JOIN public.users owner_u     ON owner_u.id = p.owner_id
    JOIN public.project_members m ON m.project_id = p.id
    WHERE m.user_id = public.my_user_id()
      AND m.status = 'accepted'
      AND owner_u.auth_id::text = split_part(p_name, '/', 1)
      AND p_name = ANY (p.attachments)
  );
$$;

REVOKE ALL ON FUNCTION public.can_read_project_attachment(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_project_attachment(text) TO authenticated, service_role;

DROP POLICY IF EXISTS "project_attachments_owner_select" ON storage.objects;
CREATE POLICY "project_attachments_owner_select"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'project-attachments'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.can_read_project_attachment(name)
    )
  );


-- ─────────────────────────────────────────────────────────────────────────────
--  4. USERS — members read only their own row
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "users_read_all" ON public.users;

DROP POLICY IF EXISTS "users_read_own" ON public.users;
CREATE POLICY "users_read_own"
  ON public.users FOR SELECT
  TO authenticated
  USING (auth_id = auth.uid());

NOTIFY pgrst, 'reload schema';

COMMIT;
