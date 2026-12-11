-- ============================================================
--  ONE-TIME DEV SETUP — enable "Post + Commission" without Stripe
--
--  Run this entire file in Supabase SQL Editor (project in .env).
--  Safe to re-run. Does not edit 02_rls.sql on disk.
-- ============================================================

-- A) Fix RLS recursion (if you see "infinite recursion" on projects)
--    Skip if you already ran fix_projects_rls_recursion.sql
CREATE OR REPLACE FUNCTION public.is_project_owner(p_project_id uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.projects p
    INNER JOIN public.users u ON u.id = p.owner_id
    WHERE p.id = p_project_id AND u.auth_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_project_member(p_project_id uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.project_members pm
    INNER JOIN public.users u ON u.id = pm.user_id
    WHERE pm.project_id = p_project_id AND u.auth_id = auth.uid() AND pm.status = 'accepted'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_project_owner(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_project_member(uuid) TO authenticated;

DROP POLICY IF EXISTS "projects_select" ON public.projects;
CREATE POLICY "projects_select" ON public.projects FOR SELECT
  USING (
    owner_id = my_user_id()
    OR visibility = 'open_bids'
    OR is_project_member(id)
    OR id IN (
      SELECT project_id FROM public.invites
      WHERE recipient_id = my_user_id() AND status = 'pending'
    )
  );

DROP POLICY IF EXISTS "project_members_select" ON public.project_members;
CREATE POLICY "project_members_select" ON public.project_members FOR SELECT
  USING (user_id = my_user_id() OR is_project_owner(project_id));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'project_chunks') THEN
    DROP POLICY IF EXISTS "chunks_owner_all" ON public.project_chunks;
    CREATE POLICY "chunks_owner_all" ON public.project_chunks FOR ALL
      USING (is_project_owner(project_id))
      WITH CHECK (is_project_owner(project_id));
  END IF;
END $$;

-- B) Skip subscription gate for dev (fixes "row-level security" on publish)
DROP POLICY IF EXISTS "projects_insert" ON public.projects;
CREATE POLICY "projects_insert" ON public.projects FOR INSERT
  WITH CHECK (owner_id = my_user_id());

DROP POLICY IF EXISTS "projects_update" ON public.projects;
CREATE POLICY "projects_update" ON public.projects FOR UPDATE
  USING (owner_id = my_user_id());

DROP POLICY IF EXISTS "invites_insert" ON public.invites;
CREATE POLICY "invites_insert" ON public.invites FOR INSERT
  WITH CHECK (sender_id = my_user_id());

-- C) Allow saving post_commissions when publishing (no subscription required in dev)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'post_commissions'
  ) THEN
    DROP POLICY IF EXISTS "post_comm_owner_all" ON public.post_commissions;
    CREATE POLICY "post_comm_owner_all"
      ON public.post_commissions FOR ALL
      USING (owner_id = my_user_id())
      WITH CHECK (owner_id = my_user_id());
  END IF;
END $$;

-- Done — try Publish brief again in the app
SELECT 'Dev publish enabled (projects + post_commissions).' AS status;
