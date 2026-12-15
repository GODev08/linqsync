-- =============================================================================
--  LINQSYNC — 10_realtime.sql
-- =============================================================================
--  Publishes the two tables the app subscribes to with supabase.channel(...)
--  (live message threads, conversation list, notification bell). Without this
--  the pages still work but only update on reload.
--
--  Same as Database → Publications → supabase_realtime in the dashboard.
--  Realtime applies each table's RLS to every subscriber, so members only
--  receive their own messages and notifications.
--
--  Run AFTER 09_account_deletion.sql. Idempotent.
-- =============================================================================

DO $$
DECLARE
  t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE EXCEPTION '10_realtime: publication supabase_realtime not found (is this a Supabase project?)';
  END IF;

  FOREACH t IN ARRAY ARRAY['messages', 'notifications'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
