-- ============================================================
--  FIX: infinite recursion in RLS on projects
--
--  Use this on Supabase projects that ALREADY ran:
--    01_schema.sql → 02_rls.sql → 05_chunks_and_guest_responses.sql
--
--  Do NOT re-run or edit 02_rls.sql / 05_chunks on a live DB for this fix.
--  Run this file once in Supabase SQL Editor instead.
--
--  Cause: policies cross-query projects ↔ project_members (and
--  project_chunks → projects). PostgreSQL re-applies RLS on each
--  subquery and loops forever when publishing a brief.
--
--  Safe to re-run (drops/recreates policies + functions).
-- ============================================================
-- Bypass RLS inside these helpers (SECURITY DEFINER + owner privileges)
CREATE OR REPLACE FUNCTION public.is_project_owner(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    INNER JOIN public.users u ON u.id = p.owner_id
    WHERE p.id = p_project_id
      AND u.auth_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_project_member(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.project_members pm
    INNER JOIN public.users u ON u.id = pm.user_id
    WHERE pm.project_id = p_project_id
      AND u.auth_id = auth.uid()
      AND pm.status = 'accepted'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_open_bids_project(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    WHERE p.id = p_project_id
      AND p.visibility = 'open_bids'
      AND p.status IN ('active', 'draft')
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_project_owner(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_project_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_open_bids_project(uuid) TO authenticated;

-- ── projects ────────────────────────────────────────────────
DROP POLICY IF EXISTS "projects_select" ON public.projects;
CREATE POLICY "projects_select"
  ON public.projects FOR SELECT
  USING (
    owner_id = my_user_id()
    OR visibility = 'open_bids'
    OR is_project_member(id)
    OR id IN (
      SELECT project_id FROM public.invites
      WHERE recipient_id = my_user_id() AND status = 'pending'
    )
  );

-- ── project_members ─────────────────────────────────────────
DROP POLICY IF EXISTS "project_members_select" ON public.project_members;
CREATE POLICY "project_members_select"
  ON public.project_members FOR SELECT
  USING (
    user_id = my_user_id()
    OR is_project_owner(project_id)
  );

DROP POLICY IF EXISTS "project_members_insert" ON public.project_members;
CREATE POLICY "project_members_insert"
  ON public.project_members FOR INSERT
  WITH CHECK (
    is_project_owner(project_id)
    OR user_id = my_user_id()
  );

DROP POLICY IF EXISTS "project_members_update" ON public.project_members;
CREATE POLICY "project_members_update"
  ON public.project_members FOR UPDATE
  USING (
    user_id = my_user_id()
    OR is_project_owner(project_id)
  );

-- ── bids ────────────────────────────────────────────────────
DROP POLICY IF EXISTS "bids_select" ON public.bids;
CREATE POLICY "bids_select"
  ON public.bids FOR SELECT
  USING (
    bidder_id = my_user_id()
    OR is_project_owner(project_id)
  );

DROP POLICY IF EXISTS "bids_insert" ON public.bids;
CREATE POLICY "bids_insert"
  ON public.bids FOR INSERT
  WITH CHECK (
    bidder_id = my_user_id()
    AND is_active_subscriber()
    AND is_open_bids_project(project_id)
  );

DROP POLICY IF EXISTS "bids_update" ON public.bids;
CREATE POLICY "bids_update"
  ON public.bids FOR UPDATE
  USING (
    bidder_id = my_user_id()
    OR is_project_owner(project_id)
  );

-- ── project_chunks (from 05_chunks — only if table exists) ──
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'project_chunks'
  ) THEN
    DROP POLICY IF EXISTS "chunks_owner_all" ON public.project_chunks;
    CREATE POLICY "chunks_owner_all"
      ON public.project_chunks FOR ALL
      USING (is_project_owner(project_id))
      WITH CHECK (is_project_owner(project_id));

    DROP POLICY IF EXISTS "chunks_members_read" ON public.project_chunks;
    CREATE POLICY "chunks_members_read"
      ON public.project_chunks FOR SELECT
      USING (is_project_member(project_id));
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'project_brief_views'
  ) THEN
    DROP POLICY IF EXISTS "brief_views_owner_read" ON public.project_brief_views;
    CREATE POLICY "brief_views_owner_read"
      ON public.project_brief_views FOR SELECT
      USING (is_project_owner(project_id));
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'guest_responses'
  ) THEN
    DROP POLICY IF EXISTS "responses_owner_read" ON public.guest_responses;
    CREATE POLICY "responses_owner_read"
      ON public.guest_responses FOR SELECT
      USING (is_project_owner(project_id));

    DROP POLICY IF EXISTS "responses_owner_update" ON public.guest_responses;
    CREATE POLICY "responses_owner_update"
      ON public.guest_responses FOR UPDATE
      USING (is_project_owner(project_id));
  END IF;
END $$;
