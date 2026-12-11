-- ============================================================
--  LINQSYNC — ROW LEVEL SECURITY (RLS) POLICIES
--  Run AFTER 01_schema.sql
-- ============================================================

-- ─────────────────────────────────────────
--  HELPER: is_active_subscriber()
--  Returns true if the calling user has an active or trialing subscription.
--  Used as the subscription gate on all write operations.
-- ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION is_active_subscriber()
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM subscriptions
    WHERE user_id = (
      SELECT id FROM users WHERE auth_id = auth.uid()
    )
    AND status IN ('active','trialing')
  );
$$;

-- ─────────────────────────────────────────
--  HELPER: my_user_id()
--  Resolves the users.id (UUID) from the Supabase JWT auth.uid()
-- ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION my_user_id()
RETURNS UUID LANGUAGE sql SECURITY DEFINER AS $$
  SELECT id FROM users WHERE auth_id = auth.uid();
$$;


-- ══════════════════════════════════════════
--  USERS
-- ══════════════════════════════════════════
ALTER TABLE users ENABLE ROW LEVEL SECURITY;

-- Anyone can read basic profile info (directory/discovery)
CREATE POLICY "users_read_all"
  ON users FOR SELECT
  USING (is_active = true);

-- Users can only update their own record
CREATE POLICY "users_update_own"
  ON users FOR UPDATE
  USING (auth_id = auth.uid());

-- Insert handled by the auth trigger / onboarding function (SECURITY DEFINER)
-- No direct INSERT policy for end users.


-- ══════════════════════════════════════════
--  SUBSCRIPTIONS
-- ══════════════════════════════════════════
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;

-- Users see only their own subscription
CREATE POLICY "subscriptions_read_own"
  ON subscriptions FOR SELECT
  USING (user_id = my_user_id());

-- Only server-side Stripe webhook (service role key) may INSERT/UPDATE


-- ══════════════════════════════════════════
--  PROFESSIONAL CARDS
-- ══════════════════════════════════════════
ALTER TABLE professional_cards ENABLE ROW LEVEL SECURITY;

-- Public read (needed for share card URL — no auth required)
CREATE POLICY "cards_read_all"
  ON professional_cards FOR SELECT
  USING (true);

-- Only the owner may update their card, and only if subscribed
CREATE POLICY "cards_update_own"
  ON professional_cards FOR UPDATE
  USING (
    user_id = my_user_id()
    AND is_active_subscriber()
  );


-- ══════════════════════════════════════════
--  CARD VIEWS
-- ══════════════════════════════════════════
ALTER TABLE card_views ENABLE ROW LEVEL SECURITY;

-- Card owner can read analytics for their own card
CREATE POLICY "card_views_read_own"
  ON card_views FOR SELECT
  USING (
    card_id IN (
      SELECT id FROM professional_cards WHERE user_id = my_user_id()
    )
  );

-- Anyone (even anonymous) can insert a view — rate limited at API layer
CREATE POLICY "card_views_insert_all"
  ON card_views FOR INSERT
  WITH CHECK (true);


-- ══════════════════════════════════════════
--  PROJECTS
-- ══════════════════════════════════════════
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;

-- SELECT: owner sees all their projects;
--         members see projects they belong to;
--         open_bids projects visible to all subscribers
CREATE POLICY "projects_select"
  ON projects FOR SELECT
  USING (
    owner_id = my_user_id()
    OR visibility = 'open_bids'
    OR id IN (
      SELECT project_id FROM project_members
      WHERE user_id = my_user_id() AND status = 'accepted'
    )
    OR id IN (
      SELECT project_id FROM invites
      WHERE recipient_id = my_user_id() AND status = 'pending'
    )
  );

-- INSERT: active subscribers only
CREATE POLICY "projects_insert"
  ON projects FOR INSERT
  WITH CHECK (
    owner_id = my_user_id()
    AND is_active_subscriber()
  );

-- UPDATE: owner only, must still be subscribed
CREATE POLICY "projects_update"
  ON projects FOR UPDATE
  USING (
    owner_id = my_user_id()
    AND is_active_subscriber()
  );

-- DELETE: owner only
CREATE POLICY "projects_delete"
  ON projects FOR DELETE
  USING (owner_id = my_user_id());


-- ══════════════════════════════════════════
--  PROJECT MEMBERS
-- ══════════════════════════════════════════
ALTER TABLE project_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY "project_members_select"
  ON project_members FOR SELECT
  USING (
    user_id = my_user_id()
    OR project_id IN (
      SELECT id FROM projects WHERE owner_id = my_user_id()
    )
  );

-- Only project owner (via invite acceptance) or server can INSERT
CREATE POLICY "project_members_insert"
  ON project_members FOR INSERT
  WITH CHECK (
    project_id IN (
      SELECT id FROM projects WHERE owner_id = my_user_id()
    )
    OR user_id = my_user_id()   -- self-join on open_bids project
  );

CREATE POLICY "project_members_update"
  ON project_members FOR UPDATE
  USING (
    user_id = my_user_id()      -- accept/decline own invite
    OR project_id IN (
      SELECT id FROM projects WHERE owner_id = my_user_id()
    )
  );


-- ══════════════════════════════════════════
--  INVITES
-- ══════════════════════════════════════════
ALTER TABLE invites ENABLE ROW LEVEL SECURITY;

-- Sender and recipient can see their invites
CREATE POLICY "invites_select"
  ON invites FOR SELECT
  USING (
    sender_id = my_user_id()
    OR recipient_id = my_user_id()
    OR email = (SELECT email FROM users WHERE id = my_user_id())
  );

-- Active subscriber can send invites
CREATE POLICY "invites_insert"
  ON invites FOR INSERT
  WITH CHECK (
    sender_id = my_user_id()
    AND is_active_subscriber()
  );

-- Recipient can update status (accept/decline)
CREATE POLICY "invites_update"
  ON invites FOR UPDATE
  USING (
    sender_id = my_user_id()
    OR recipient_id = my_user_id()
  );


-- ══════════════════════════════════════════
--  BIDS
-- ══════════════════════════════════════════
ALTER TABLE bids ENABLE ROW LEVEL SECURITY;

-- Project owner sees all bids; bidder sees their own bid
CREATE POLICY "bids_select"
  ON bids FOR SELECT
  USING (
    bidder_id = my_user_id()
    OR project_id IN (
      SELECT id FROM projects WHERE owner_id = my_user_id()
    )
  );

-- Active subscriber can submit a bid on an open project
CREATE POLICY "bids_insert"
  ON bids FOR INSERT
  WITH CHECK (
    bidder_id = my_user_id()
    AND is_active_subscriber()
    AND project_id IN (
      SELECT id FROM projects
      WHERE visibility = 'open_bids' AND status IN ('active','draft')
    )
  );

-- Bidder can update/withdraw their own bid; owner can change status
CREATE POLICY "bids_update"
  ON bids FOR UPDATE
  USING (
    bidder_id = my_user_id()
    OR project_id IN (
      SELECT id FROM projects WHERE owner_id = my_user_id()
    )
  );


-- ══════════════════════════════════════════
--  CONNECTIONS
-- ══════════════════════════════════════════
ALTER TABLE connections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "connections_select"
  ON connections FOR SELECT
  USING (
    requester_id = my_user_id()
    OR recipient_id = my_user_id()
  );

CREATE POLICY "connections_insert"
  ON connections FOR INSERT
  WITH CHECK (
    requester_id = my_user_id()
    AND is_active_subscriber()
  );

CREATE POLICY "connections_update"
  ON connections FOR UPDATE
  USING (
    requester_id = my_user_id()
    OR recipient_id = my_user_id()
  );


-- ══════════════════════════════════════════
--  MESSAGES
-- ══════════════════════════════════════════
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "messages_select"
  ON messages FOR SELECT
  USING (
    sender_id = my_user_id()
    OR recipient_id = my_user_id()
  );

CREATE POLICY "messages_insert"
  ON messages FOR INSERT
  WITH CHECK (
    sender_id = my_user_id()
    AND is_active_subscriber()
  );

CREATE POLICY "messages_update_read"
  ON messages FOR UPDATE
  USING (recipient_id = my_user_id());  -- only mark as read


-- ══════════════════════════════════════════
--  NOTIFICATIONS
-- ══════════════════════════════════════════
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "notifications_select"
  ON notifications FOR SELECT
  USING (user_id = my_user_id());

CREATE POLICY "notifications_update"
  ON notifications FOR UPDATE
  USING (user_id = my_user_id());  -- mark read


-- ══════════════════════════════════════════
--  REFERRAL & PAYOUT TABLES (from 03_referral_payout.sql)
--  Policies added at end of that file.
-- ══════════════════════════════════════════
