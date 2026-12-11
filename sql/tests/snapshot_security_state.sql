-- =============================================================================
-- LinqSync — security state snapshot (READ-ONLY)
-- =============================================================================
-- Purpose: capture what is *actually* live before and after 08_security_hardening
-- so it can be diffed against the repo SQL files. Nothing here writes data.
--
-- How to run:
--   Supabase Dashboard → SQL Editor → paste → Run → copy the single `snapshot`
--   cell into a file OUTSIDE the repo, e.g. ../backups/snapshot_pre_hardening.json
--   (it contains function bodies and policy text — do not commit it).
-- =============================================================================

SELECT jsonb_pretty(jsonb_build_object(
  'taken_at', now(),
  'server_version', current_setting('server_version'),

  -- Every RLS policy in public
  'policies', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'table', tablename, 'policy', policyname, 'cmd', cmd,
      'permissive', permissive, 'roles', roles,
      'using', qual, 'with_check', with_check
    ) ORDER BY tablename, policyname), '[]'::jsonb)
    FROM pg_policies WHERE schemaname = 'public'
  ),

  -- RLS on/off per table
  'tables_rls', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'table', c.relname, 'rls', c.relrowsecurity, 'force_rls', c.relforcerowsecurity
    ) ORDER BY c.relname), '[]'::jsonb)
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  ),

  -- Functions: definer flag, search_path config, who can execute, body hash
  'functions', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'name', p.proname,
      'args', pg_get_function_identity_arguments(p.oid),
      'security_definer', p.prosecdef,
      'config', p.proconfig,
      'owner', pg_get_userbyid(p.proowner),
      'acl', p.proacl::text[],
      'body_md5', md5(p.prosrc)
    ) ORDER BY p.proname, pg_get_function_identity_arguments(p.oid)), '[]'::jsonb)
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'
  ),

  -- Full source of SECURITY DEFINER functions (the ones that bypass RLS)
  'definer_function_sources', (
    SELECT coalesce(jsonb_object_agg(
      p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
      pg_get_functiondef(p.oid)
    ), '{}'::jsonb)
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.prosecdef
  ),

  -- Table privileges held by the API roles
  'table_grants', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'table', table_name, 'grantee', grantee, 'privilege', privilege_type
    ) ORDER BY table_name, grantee, privilege_type), '[]'::jsonb)
    FROM information_schema.role_table_grants
    WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated', 'PUBLIC')
  ),

  -- Non-internal triggers on public tables and on auth.users
  'triggers', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'schema', n.nspname, 'table', c.relname, 'trigger', t.tgname,
      'function', t.tgfoid::regproc::text, 'enabled', t.tgenabled
    ) ORDER BY n.nspname, c.relname, t.tgname), '[]'::jsonb)
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal
      AND (n.nspname = 'public' OR (n.nspname = 'auth' AND c.relname = 'users'))
  ),

  -- Views and whether they run as invoker (security_invoker) or owner
  'views', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'view', c.relname, 'options', c.reloptions, 'owner', pg_get_userbyid(c.relowner)
    ) ORDER BY c.relname), '[]'::jsonb)
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('v', 'm')
  ),

  -- Enum types and their labels
  'enums', (
    SELECT coalesce(jsonb_object_agg(typname, labels), '{}'::jsonb)
    FROM (
      SELECT t.typname, jsonb_agg(e.enumlabel ORDER BY e.enumsortorder) AS labels
      FROM pg_type t
      JOIN pg_enum e ON e.enumtypid = t.oid
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public'
      GROUP BY t.typname
    ) s
  ),

  -- Columns of the tables the hardening touches (catches drift from the files)
  'columns', (
    SELECT coalesce(jsonb_object_agg(table_name, cols), '{}'::jsonb)
    FROM (
      SELECT table_name, jsonb_agg(column_name::text || ' ' || data_type ORDER BY ordinal_position) AS cols
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN ('users', 'projects', 'project_members', 'invites', 'bids',
                           'post_commissions', 'commission_claims', 'share_tags',
                           'guest_responses', 'tier_2_payments', 'subscriptions')
      GROUP BY table_name
    ) s
  ),

  -- Row counts only (no data) — tells us how much live data a policy change affects
  'row_counts', (
    SELECT coalesce(jsonb_object_agg(c.relname, c.reltuples::bigint), '{}'::jsonb)
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
  )
)) AS snapshot;
