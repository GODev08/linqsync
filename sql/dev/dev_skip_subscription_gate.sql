-- ============================================================
--  DEV ONLY — skip subscription gate for posting projects
--
--  ⚠️  Run ONLY on your local/dev Supabase project.
--  ⚠️  NEVER run on production.
--
--  Does NOT edit 02_rls.sql. Drops/recreates write policies
--  without is_active_subscriber().
--
--  To restore production rules, re-run the INSERT/UPDATE policies
--  from 02_rls.sql (or use sql/dev/dev_restore_subscription_gate.sql).
-- ============================================================

-- ── projects (post brief) ───────────────────────────────────
DROP POLICY IF EXISTS "projects_insert" ON public.projects;
CREATE POLICY "projects_insert"
  ON public.projects FOR INSERT
  WITH CHECK (owner_id = my_user_id());

DROP POLICY IF EXISTS "projects_update" ON public.projects;
CREATE POLICY "projects_update"
  ON public.projects FOR UPDATE
  USING (owner_id = my_user_id());

-- ── invites (send invite after publish) ─────────────────────
DROP POLICY IF EXISTS "invites_insert" ON public.invites;
CREATE POLICY "invites_insert"
  ON public.invites FOR INSERT
  WITH CHECK (sender_id = my_user_id());

-- ── optional: other subscriber-gated writes (dev convenience) ─
DROP POLICY IF EXISTS "cards_update_own" ON public.professional_cards;
CREATE POLICY "cards_update_own"
  ON public.professional_cards FOR UPDATE
  USING (user_id = my_user_id());

DROP POLICY IF EXISTS "bids_insert" ON public.bids;
CREATE POLICY "bids_insert"
  ON public.bids FOR INSERT
  WITH CHECK (bidder_id = my_user_id());

DROP POLICY IF EXISTS "connections_insert" ON public.connections;
CREATE POLICY "connections_insert"
  ON public.connections FOR INSERT
  WITH CHECK (requester_id = my_user_id());

DROP POLICY IF EXISTS "messages_insert" ON public.messages;
CREATE POLICY "messages_insert"
  ON public.messages FOR INSERT
  WITH CHECK (sender_id = my_user_id());

-- post_commissions (if 07_post_commissions.sql was deployed)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'post_commissions'
  ) THEN
    DROP POLICY IF EXISTS "post_comm_owner_all" ON public.post_commissions;
    EXECUTE $policy$
      CREATE POLICY "post_comm_owner_all"
        ON public.post_commissions FOR ALL
        USING (owner_id = my_user_id())
    $policy$;
  END IF;
END $$;
