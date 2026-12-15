-- =============================================================================
--  Minimal Supabase platform stub for local tests (PGlite / plain Postgres).
--  Recreates only what the LinqSync SQL files rely on:
--    • API roles anon / authenticated / service_role (+ authenticator)
--    • auth.users, auth.uid(), auth.role(), auth.jwt()  — same definitions as Supabase
--    • storage.buckets / storage.objects / storage.foldername()
--    • Supabase's default grants on the public schema
--  NOT for use on a real Supabase project (those objects already exist there).
-- =============================================================================

CREATE ROLE anon NOLOGIN NOINHERIT;
CREATE ROLE authenticated NOLOGIN NOINHERIT;
CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
CREATE ROLE authenticator NOINHERIT;
GRANT anon, authenticated, service_role TO authenticator;
CREATE ROLE supabase_auth_admin NOLOGIN;
CREATE ROLE supabase_storage_admin NOLOGIN;

CREATE SCHEMA auth;
CREATE SCHEMA storage;
-- Supabase creates this (empty) publication for Realtime; 10_realtime.sql adds tables.
CREATE PUBLICATION supabase_realtime;
CREATE SCHEMA extensions;
GRANT USAGE ON SCHEMA auth, storage, extensions TO anon, authenticated, service_role;

CREATE TABLE auth.users (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id        uuid,
  aud                varchar(255),
  role               varchar(255),
  email              varchar(255) UNIQUE,
  raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
  created_at         timestamptz DEFAULT now(),
  updated_at         timestamptz DEFAULT now()
);

CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text
$$;

CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$$;

GRANT EXECUTE ON FUNCTION auth.uid(), auth.role(), auth.jwt() TO anon, authenticated, service_role;

CREATE TABLE storage.buckets (
  id              text PRIMARY KEY,
  name            text NOT NULL,
  public          boolean DEFAULT false,
  file_size_limit bigint,
  created_at      timestamptz DEFAULT now()
);

CREATE TABLE storage.objects (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id  text REFERENCES storage.buckets (id),
  name       text,
  owner      uuid,
  created_at timestamptz DEFAULT now()
);

CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
  SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;

GRANT ALL ON storage.buckets, storage.objects TO anon, authenticated, service_role;

-- Default privileges of a current Supabase project (verified on the production
-- project, Dec 2026): tables that `postgres` creates in public give the API
-- roles only TRUNCATE/REFERENCES/TRIGGER/MAINTAIN — no SELECT/INSERT/UPDATE/
-- DELETE — and sequences nothing. Functions keep PostgreSQL's default EXECUTE
-- for PUBLIC. Older projects granted ALL; 08_security_hardening.sql now grants
-- the row privileges explicitly so it works on both.
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES TO anon, authenticated, service_role;
