-- ============================================================
--  LINQSYNC — DATABASE SCHEMA
--  PostgreSQL 15 / Supabase
--  Run this in the Supabase SQL editor in order:
--  01_schema.sql → fix_users_rls_and_register.sql → (later) 02_rls.sql …
--
--  If you deleted tables in Table Editor and see "type user_role already exists",
--  run 00_reset_before_schema.sql first, then run this file again.
-- ============================================================

-- Enable UUID generation
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ─────────────────────────────────────────
--  ENUM TYPES
-- ─────────────────────────────────────────
CREATE TYPE user_role AS ENUM (
  'civil_engineer','architect','structural_engineer','general_contractor',
  'subcontractor','investor','developer','lender','mortgage_broker',
  'real_estate_attorney','project_manager','surveyor','appraiser',
  'home_owner','other'
);

CREATE TYPE subscription_status AS ENUM (
  'trialing','active','past_due','canceled','unpaid'
);

CREATE TYPE project_visibility AS ENUM (
  'invite_only','open_bids','connections_only'
);

CREATE TYPE project_status AS ENUM (
  'draft','active','bidding_closed','in_progress','completed','archived'
);

CREATE TYPE invite_status AS ENUM (
  'pending','accepted','declined','expired'
);

CREATE TYPE bid_status AS ENUM (
  'submitted','under_review','shortlisted','accepted','rejected','withdrawn'
);

CREATE TYPE connection_status AS ENUM (
  'pending','accepted','declined','blocked'
);

CREATE TYPE payout_status AS ENUM (
  'pending','approved','paid','failed','reversed'
);

-- ─────────────────────────────────────────
--  USERS
-- ─────────────────────────────────────────
CREATE TABLE users (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_id             UUID UNIQUE NOT NULL,           -- Supabase auth.users.id
  email               TEXT UNIQUE NOT NULL,
  full_name           TEXT NOT NULL,
  role                user_role NOT NULL DEFAULT 'other',
  specialty           TEXT,
  firm_name           TEXT,
  location            TEXT,
  bio                 TEXT,
  avatar_url          TEXT,
  linqsync_handle     TEXT UNIQUE,                    -- e.g. @jdonovan
  years_experience    SMALLINT,
  licenses            TEXT[],                         -- e.g. ['PE-TX','PE-CO']
  is_verified         BOOLEAN NOT NULL DEFAULT false,
  is_active           BOOLEAN NOT NULL DEFAULT true,
  referral_code       TEXT UNIQUE NOT NULL DEFAULT substr(md5(gen_random_uuid()::text),1,8),
  referred_by         UUID REFERENCES users(id),      -- direct upline
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────
--  SUBSCRIPTIONS
-- ─────────────────────────────────────────
CREATE TABLE subscriptions (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stripe_customer_id        TEXT UNIQUE NOT NULL,
  stripe_subscription_id    TEXT UNIQUE NOT NULL,
  stripe_price_id           TEXT NOT NULL,
  status                    subscription_status NOT NULL DEFAULT 'trialing',
  current_period_start      TIMESTAMPTZ,
  current_period_end        TIMESTAMPTZ,
  trial_end                 TIMESTAMPTZ,
  cancel_at_period_end      BOOLEAN NOT NULL DEFAULT false,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────
--  PROFESSIONAL CARDS
-- ─────────────────────────────────────────
CREATE TABLE professional_cards (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  share_token     TEXT UNIQUE NOT NULL DEFAULT substr(md5(gen_random_uuid()::text),1,12),
  headline        TEXT,
  specialties     TEXT[],
  services        TEXT[],
  project_types   TEXT[],
  website_url     TEXT,
  linkedin_url    TEXT,
  phone           TEXT,
  view_count      INTEGER NOT NULL DEFAULT 0,
  share_count     INTEGER NOT NULL DEFAULT 0,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────
--  CARD VIEWS (analytics)
-- ─────────────────────────────────────────
CREATE TABLE card_views (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id     UUID NOT NULL REFERENCES professional_cards(id) ON DELETE CASCADE,
  viewer_id   UUID REFERENCES users(id),              -- null = anonymous
  ip_hash     TEXT,
  user_agent  TEXT,
  viewed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────
--  PROJECTS
-- ─────────────────────────────────────────
CREATE TABLE projects (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id            UUID NOT NULL REFERENCES users(id),
  title               TEXT NOT NULL,
  project_type        TEXT NOT NULL,
  location            TEXT,
  budget_estimate     NUMERIC(14,2),
  description         TEXT,
  roles_needed        TEXT[],
  visibility          project_visibility NOT NULL DEFAULT 'invite_only',
  status              project_status NOT NULL DEFAULT 'draft',
  bid_deadline        TIMESTAMPTZ,
  attachments         TEXT[],                         -- Supabase Storage paths
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────
--  PROJECT MEMBERS
-- ─────────────────────────────────────────
CREATE TABLE project_members (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL,
  status      invite_status NOT NULL DEFAULT 'pending',
  joined_at   TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(project_id, user_id)
);

-- ─────────────────────────────────────────
--  INVITES
-- ─────────────────────────────────────────
CREATE TABLE invites (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  sender_id       UUID NOT NULL REFERENCES users(id),
  recipient_id    UUID REFERENCES users(id),          -- null until they sign up
  email           TEXT,                               -- used if not yet a member
  role            TEXT NOT NULL,
  message         TEXT,
  status          invite_status NOT NULL DEFAULT 'pending',
  token           TEXT UNIQUE NOT NULL DEFAULT substr(md5(gen_random_uuid()::text),1,24),
  expires_at      TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '7 days',
  responded_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────
--  BIDS
-- ─────────────────────────────────────────
CREATE TABLE bids (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  bidder_id       UUID NOT NULL REFERENCES users(id),
  amount          NUMERIC(14,2),
  proposal        TEXT,
  attachments     TEXT[],
  status          bid_status NOT NULL DEFAULT 'submitted',
  reviewed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(project_id, bidder_id)
);

-- ─────────────────────────────────────────
--  CONNECTIONS
-- ─────────────────────────────────────────
CREATE TABLE connections (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id    UUID NOT NULL REFERENCES users(id),
  recipient_id    UUID NOT NULL REFERENCES users(id),
  status          connection_status NOT NULL DEFAULT 'pending',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(requester_id, recipient_id),
  CHECK (requester_id <> recipient_id)
);

-- ─────────────────────────────────────────
--  MESSAGES
-- ─────────────────────────────────────────
CREATE TABLE messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id       UUID NOT NULL REFERENCES users(id),
  recipient_id    UUID NOT NULL REFERENCES users(id),
  project_id      UUID REFERENCES projects(id),       -- optional thread context
  body            TEXT NOT NULL,
  is_read         BOOLEAN NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────
--  NOTIFICATIONS
-- ─────────────────────────────────────────
CREATE TABLE notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,                          -- 'invite','bid','message','payout', etc.
  title       TEXT NOT NULL,
  body        TEXT,
  link        TEXT,
  is_read     BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────
--  INDEXES
-- ─────────────────────────────────────────
CREATE INDEX idx_users_referred_by     ON users(referred_by);
CREATE INDEX idx_users_referral_code   ON users(referral_code);
CREATE INDEX idx_subscriptions_user    ON subscriptions(user_id);
CREATE INDEX idx_subscriptions_status  ON subscriptions(status);
CREATE INDEX idx_projects_owner        ON projects(owner_id);
CREATE INDEX idx_projects_status       ON projects(status);
CREATE INDEX idx_project_members_proj  ON project_members(project_id);
CREATE INDEX idx_project_members_user  ON project_members(user_id);
CREATE INDEX idx_invites_token         ON invites(token);
CREATE INDEX idx_invites_project       ON invites(project_id);
CREATE INDEX idx_bids_project          ON bids(project_id);
CREATE INDEX idx_messages_recipient    ON messages(recipient_id);
CREATE INDEX idx_notifications_user    ON notifications(user_id);
CREATE INDEX idx_card_views_card       ON card_views(card_id);

-- ─────────────────────────────────────────
--  AUTO-CREATE CARD + updated_at triggers
-- ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION create_card_for_new_user()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO professional_cards (user_id) VALUES (NEW.id);
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_create_card
  AFTER INSERT ON users
  FOR EACH ROW EXECUTE FUNCTION create_card_for_new_user();

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_users_updated_at         BEFORE UPDATE ON users         FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_subscriptions_updated_at BEFORE UPDATE ON subscriptions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_projects_updated_at      BEFORE UPDATE ON projects      FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_bids_updated_at          BEFORE UPDATE ON bids          FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_connections_updated_at   BEFORE UPDATE ON connections   FOR EACH ROW EXECUTE FUNCTION set_updated_at();
