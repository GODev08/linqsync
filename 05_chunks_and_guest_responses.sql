-- ============================================================
--  LINQSYNC — PROJECT BRIEF CHUNKS & GUEST RESPONSES
--  Run AFTER 01_schema.sql, 02_rls.sql, 03_referral_payout.sql
--
--  This file adds:
--    1. project_chunks      — the individual sections of a project brief
--    2. project_brief_views — anonymous + member views of a guest brief link
--    3. guest_responses     — responses from non-members via the brief link
--    4. annual billing      — stripe_price_annual_id column + billing_interval
--    5. RLS for all new tables
--    6. Helper functions    — brief share token, view counter, response notifier
-- ============================================================


-- ─────────────────────────────────────────
--  1. BILLING INTERVAL ON SUBSCRIPTIONS
--  Supports monthly ($10) and annual ($96) plans.
-- ─────────────────────────────────────────
CREATE TYPE billing_interval AS ENUM ('monthly', 'annual');

ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS billing_interval billing_interval NOT NULL DEFAULT 'monthly',
  ADD COLUMN IF NOT EXISTS annual_savings_cents INTEGER;  -- populated on annual signups ($24)

-- Update the subscription upsert in the Stripe webhook to pass billing_interval
-- based on which stripe_price_id matches. See 04_stripe_webhook.ts notes below.


-- ─────────────────────────────────────────
--  2. BRIEF SHARE TOKEN ON PROJECTS
--  Each project gets a public share token for the guest URL.
--  linqsync.com/p/<share_token>
-- ─────────────────────────────────────────
ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS share_token   TEXT UNIQUE DEFAULT substr(md5(gen_random_uuid()::text), 1, 12),
  ADD COLUMN IF NOT EXISTS share_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS response_form_enabled BOOLEAN NOT NULL DEFAULT true;

-- Backfill any existing projects that lack a token
UPDATE projects SET share_token = substr(md5(id::text), 1, 12) WHERE share_token IS NULL;

CREATE INDEX IF NOT EXISTS idx_projects_share_token ON projects(share_token);


-- ─────────────────────────────────────────
--  3. PROJECT CHUNKS
--  Ordered sections that make up a project brief.
--  Each chunk has a type, title, body content, and optional file attachments.
-- ─────────────────────────────────────────
CREATE TYPE chunk_type AS ENUM (
  'overview',       -- general project description
  'budget',         -- financial details
  'timeline',       -- schedule and deadlines
  'documents',      -- file uploads / drawings
  'roles',          -- roles being sought
  'how_to_respond', -- instructions for respondents
  'location',       -- site / map context
  'team',           -- existing team members
  'custom'          -- free-form
);

CREATE TYPE chunk_status AS ENUM ('draft', 'complete');

CREATE TABLE project_chunks (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  chunk_type      chunk_type NOT NULL DEFAULT 'custom',
  title           TEXT NOT NULL,                        -- display label, e.g. "Budget & Financing"
  body            TEXT,                                 -- rich text / markdown content
  attachments     TEXT[],                               -- Supabase Storage paths
  sort_order      SMALLINT NOT NULL DEFAULT 0,          -- controls display order
  status          chunk_status NOT NULL DEFAULT 'draft',
  visible_to_guests BOOLEAN NOT NULL DEFAULT true,      -- owner can hide sensitive chunks from guests
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_chunks_project   ON project_chunks(project_id);
CREATE INDEX idx_chunks_order     ON project_chunks(project_id, sort_order);

CREATE TRIGGER trg_chunks_updated_at
  BEFORE UPDATE ON project_chunks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Auto-seed default chunks when a project is created
CREATE OR REPLACE FUNCTION seed_default_chunks()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO project_chunks (project_id, chunk_type, title, sort_order, status) VALUES
    (NEW.id, 'overview',       'Project overview',   0, 'draft'),
    (NEW.id, 'budget',         'Budget & financing', 1, 'draft'),
    (NEW.id, 'timeline',       'Timeline',           2, 'draft'),
    (NEW.id, 'documents',      'Documents & drawings', 3, 'draft'),
    (NEW.id, 'roles',          'Roles we are inviting', 4, 'draft'),
    (NEW.id, 'how_to_respond', 'How to respond',     5, 'draft');
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_seed_chunks
  AFTER INSERT ON projects
  FOR EACH ROW EXECUTE FUNCTION seed_default_chunks();


-- ─────────────────────────────────────────
--  4. PROJECT BRIEF VIEWS
--  Logged every time someone opens a guest brief link.
--  Drives the "3 people viewed your brief today" dashboard stat.
-- ─────────────────────────────────────────
CREATE TABLE project_brief_views (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  viewer_id       UUID REFERENCES users(id),    -- null = anonymous / non-member
  ip_hash         TEXT,                          -- hashed for privacy
  referral_source TEXT,                          -- 'direct','email','sms','whatsapp', etc.
  user_agent      TEXT,
  became_member   BOOLEAN NOT NULL DEFAULT false, -- flips to true if they sign up
  viewed_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_brief_views_project  ON project_brief_views(project_id);
CREATE INDEX idx_brief_views_viewed   ON project_brief_views(viewed_at);

-- Increment a denormalised view counter on the project for cheap reads
CREATE OR REPLACE FUNCTION increment_brief_view_count()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  -- Store a running total in a dedicated column (add it below)
  UPDATE projects SET brief_view_count = COALESCE(brief_view_count, 0) + 1 WHERE id = NEW.project_id;
  RETURN NEW;
END;
$$;

ALTER TABLE projects ADD COLUMN IF NOT EXISTS brief_view_count INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER trg_brief_view_count
  AFTER INSERT ON project_brief_views
  FOR EACH ROW EXECUTE FUNCTION increment_brief_view_count();


-- ─────────────────────────────────────────
--  5. GUEST RESPONSES
--  Submitted by anyone (member or non-member) via the brief response form.
--  Non-members provide their details inline; members are auto-identified.
-- ─────────────────────────────────────────
CREATE TYPE guest_response_status AS ENUM (
  'new',          -- just submitted, owner hasn't seen it
  'read',         -- owner has opened it
  'replied',      -- owner has sent a message back
  'shortlisted',  -- owner flagged as promising
  'declined'      -- owner marked as not a fit
);

CREATE TABLE guest_responses (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,

  -- Who responded
  -- If they're already a member, responder_id is set; otherwise we capture inline.
  responder_id    UUID REFERENCES users(id),     -- null if non-member
  responder_name  TEXT,                          -- captured from form (non-members)
  responder_firm  TEXT,
  responder_role  TEXT,
  responder_email TEXT,
  responder_phone TEXT,

  -- What they said
  message         TEXT NOT NULL,
  bid_amount      NUMERIC(14,2),                 -- optional if they want to quote
  attachments     TEXT[],                        -- files they upload with their response

  -- Tracking
  status          guest_response_status NOT NULL DEFAULT 'new',
  ip_hash         TEXT,
  source          TEXT,                          -- 'brief_link','invite_email','sms', etc.

  -- Conversion tracking — did they join LinqSync after responding?
  converted_to_member   BOOLEAN NOT NULL DEFAULT false,
  converted_at          TIMESTAMPTZ,
  converted_user_id     UUID REFERENCES users(id),

  -- Owner notes (private)
  owner_notes     TEXT,

  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_responses_project   ON guest_responses(project_id);
CREATE INDEX idx_responses_status    ON guest_responses(status);
CREATE INDEX idx_responses_email     ON guest_responses(responder_email);

CREATE TRIGGER trg_responses_updated_at
  BEFORE UPDATE ON guest_responses
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();


-- ─────────────────────────────────────────
--  6. NOTIFY OWNER ON NEW GUEST RESPONSE
--  Inserts a notification row and can call out to Resend via a webhook.
-- ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION notify_owner_of_response()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_owner_id    UUID;
  v_proj_title  TEXT;
  v_from        TEXT;
BEGIN
  SELECT owner_id, title INTO v_owner_id, v_proj_title
  FROM projects WHERE id = NEW.project_id;

  v_from := COALESCE(NEW.responder_name, NEW.responder_email, 'Someone');

  INSERT INTO notifications (user_id, type, title, body, link)
  VALUES (
    v_owner_id,
    'guest_response',
    v_from || ' responded to ' || v_proj_title,
    COALESCE(NEW.responder_role, 'A professional') || ' submitted a response via your project brief.',
    '/projects/' || NEW.project_id || '/responses/' || NEW.id
  );

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_notify_on_response
  AFTER INSERT ON guest_responses
  FOR EACH ROW EXECUTE FUNCTION notify_owner_of_response();


-- ─────────────────────────────────────────
--  7. MARK VIEWER AS CONVERTED
--  Called when a guest who viewed a brief later signs up.
--  Pass their email and the project_id from the session.
-- ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION mark_guest_converted(
  p_project_id  UUID,
  p_email       TEXT,
  p_new_user_id UUID
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  -- Mark their response as converted
  UPDATE guest_responses
  SET converted_to_member = true,
      converted_at        = now(),
      converted_user_id   = p_new_user_id
  WHERE project_id = p_project_id
    AND responder_email = p_email
    AND converted_to_member = false;

  -- Mark their view as converted
  UPDATE project_brief_views
  SET became_member = true
  WHERE project_id = p_project_id
    AND ip_hash = (
      SELECT ip_hash FROM project_brief_views
      WHERE project_id = p_project_id
      ORDER BY viewed_at DESC LIMIT 1
    );
END;
$$;


-- ─────────────────────────────────────────
--  8. BRIEF ANALYTICS VIEW
--  Gives each project owner a summary of their brief's reach.
-- ─────────────────────────────────────────
CREATE OR REPLACE VIEW brief_analytics AS
SELECT
  p.id                                                      AS project_id,
  p.owner_id,
  p.title,
  p.share_token,
  p.brief_view_count                                        AS total_views,
  COUNT(DISTINCT pbv.id)
    FILTER (WHERE pbv.viewer_id IS NULL)                    AS anonymous_views,
  COUNT(DISTINCT pbv.id)
    FILTER (WHERE pbv.viewer_id IS NOT NULL)                AS member_views,
  COUNT(DISTINCT pbv.id)
    FILTER (WHERE pbv.became_member = true)                 AS views_that_converted,
  COUNT(DISTINCT gr.id)                                     AS total_responses,
  COUNT(DISTINCT gr.id)
    FILTER (WHERE gr.status = 'new')                        AS unread_responses,
  COUNT(DISTINCT gr.id)
    FILTER (WHERE gr.responder_id IS NULL)                  AS non_member_responses,
  COUNT(DISTINCT gr.id)
    FILTER (WHERE gr.converted_to_member = true)            AS responses_that_joined,
  COUNT(DISTINCT pc.id)
    FILTER (WHERE pc.status = 'complete')                   AS chunks_complete,
  COUNT(DISTINCT pc.id)                                     AS chunks_total,
  MAX(pbv.viewed_at)                                        AS last_viewed_at,
  MAX(gr.created_at)                                        AS last_response_at
FROM projects p
LEFT JOIN project_brief_views pbv ON pbv.project_id = p.id
LEFT JOIN guest_responses gr      ON gr.project_id  = p.id
LEFT JOIN project_chunks  pc      ON pc.project_id  = p.id
GROUP BY p.id, p.owner_id, p.title, p.share_token, p.brief_view_count;


-- ─────────────────────────────────────────
--  9. CHUNK COMPLETION HELPER
--  Returns true if all non-optional chunks are complete.
-- ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION brief_is_ready(p_project_id UUID)
RETURNS BOOLEAN LANGUAGE sql AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM project_chunks
    WHERE project_id = p_project_id
      AND status = 'draft'
      AND chunk_type IN ('overview', 'roles', 'how_to_respond')
  );
$$;


-- ─────────────────────────────────────────
--  10. RLS FOR NEW TABLES
-- ─────────────────────────────────────────

-- PROJECT CHUNKS
ALTER TABLE project_chunks ENABLE ROW LEVEL SECURITY;

-- Owner sees all their chunks; guests see only visible_to_guests = true chunks
-- (guest access is enforced at the API/Edge Function level via share_token,
--  not via RLS auth — because guests have no auth.uid())
CREATE POLICY "chunks_owner_all"
  ON project_chunks FOR ALL
  USING (
    project_id IN (SELECT id FROM projects WHERE owner_id = my_user_id())
  );

-- Project members can read chunks for projects they're on
CREATE POLICY "chunks_members_read"
  ON project_chunks FOR SELECT
  USING (
    project_id IN (
      SELECT project_id FROM project_members
      WHERE user_id = my_user_id() AND status = 'accepted'
    )
  );


-- PROJECT BRIEF VIEWS
ALTER TABLE project_brief_views ENABLE ROW LEVEL SECURITY;

-- Owner reads analytics for their own projects
CREATE POLICY "brief_views_owner_read"
  ON project_brief_views FOR SELECT
  USING (
    project_id IN (SELECT id FROM projects WHERE owner_id = my_user_id())
  );

-- Anyone (service role / Edge Function) can insert a view — no auth needed
-- This is enforced at the API layer, not via user RLS.
-- Use service role key in the Edge Function that handles guest brief page loads.


-- GUEST RESPONSES
ALTER TABLE guest_responses ENABLE ROW LEVEL SECURITY;

-- Owner sees all responses to their projects
CREATE POLICY "responses_owner_read"
  ON guest_responses FOR SELECT
  USING (
    project_id IN (SELECT id FROM projects WHERE owner_id = my_user_id())
  );

-- Owner can update status, notes
CREATE POLICY "responses_owner_update"
  ON guest_responses FOR UPDATE
  USING (
    project_id IN (SELECT id FROM projects WHERE owner_id = my_user_id())
  );

-- Authenticated members can see their own responses
CREATE POLICY "responses_responder_read"
  ON guest_responses FOR SELECT
  USING (responder_id = my_user_id());

-- INSERT is service-role only (Edge Function handles both member + guest submissions)
-- No end-user INSERT policy — the brief response form posts to an Edge Function
-- that validates the share_token, rate-limits by IP, and inserts via service role.


-- ─────────────────────────────────────────
--  11. ANNUAL BILLING — STRIPE WEBHOOK NOTE
--  In 04_stripe_webhook.ts, update upsertSubscription() to detect interval:
--
--  const interval = sub.items.data[0]?.price.recurring?.interval;
--  const billingInterval = interval === 'year' ? 'annual' : 'monthly';
--  const annualSavings = billingInterval === 'annual' ? 2400 : null; -- $24.00 in cents
--
--  Then include in the upsert:
--    billing_interval:      billingInterval,
--    annual_savings_cents:  annualSavings,
--
--  Create two Stripe prices on the LinqSync product:
--    Price A: $10.00 / month  (recurring, interval: month)
--    Price B: $96.00 / year   (recurring, interval: year)
--  Both point to the same webhook. Interval is auto-detected above.
-- ─────────────────────────────────────────


-- ─────────────────────────────────────────
--  12. EDGE FUNCTION NEEDED: handle-brief-response
--  Deploy as: supabase/functions/handle-brief-response/index.ts
--
--  POST /handle-brief-response
--  Body: { share_token, name, firm, role, email, phone, message, bid_amount }
--
--  Logic:
--    1. Look up project by share_token — 404 if not found or share_enabled=false
--    2. Check response_form_enabled — 403 if disabled
--    3. Rate-limit by IP hash (max 3 submissions per IP per project per hour)
--    4. Check if email matches an existing user → set responder_id
--    5. INSERT into guest_responses (service role)
--    6. INSERT into project_brief_views if not already logged this session
--    7. Trigger Resend email to project owner: "New response on [Project Title]"
--    8. Return 200 { success: true }
--
--  Also needed: handle-brief-view
--  GET /handle-brief-view?token=<share_token>
--    1. Validate token → return project + visible chunks
--    2. INSERT project_brief_views row (service role)
--    3. Return { project, chunks, owner_card }
-- ─────────────────────────────────────────


-- ─────────────────────────────────────────
--  SUMMARY OF ALL TABLES (complete picture)
-- ─────────────────────────────────────────
-- Core:
--   users                  — profiles, referral codes, Stripe Connect
--   subscriptions          — Stripe subscription state (monthly or annual)
--   professional_cards     — shareable digital card with share_token
--   card_views             — analytics on card views
--
-- Projects & Briefs:
--   projects               — project record + share_token + brief_view_count
--   project_chunks         — ordered sections of the project brief
--   project_brief_views    — every guest/member view of the brief link
--   project_members        — team members accepted onto a project
--
-- Engagement:
--   invites                — formal invites (email or handle) to join a project
--   guest_responses        — form submissions from brief link (member or non-member)
--   bids                   — structured bid submissions (members only)
--
-- Network:
--   connections            — bilateral connection requests
--   messages               — direct and project-threaded messages
--   notifications          — in-app alerts
--
-- Referral & Billing:
--   referral_commission_rates  — admin-adjustable per-level rates
--   referral_earnings          — per-payment earning rows
--   referral_payouts           — monthly batch payout records
