export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type UserRole =
  | 'civil_engineer' | 'architect' | 'structural_engineer' | 'general_contractor'
  | 'subcontractor' | 'investor' | 'developer' | 'lender' | 'mortgage_broker'
  | 'real_estate_attorney' | 'project_manager' | 'surveyor' | 'appraiser'
  | 'home_owner' | 'other';

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled' | 'unpaid';

/** Billing row: card-on-file + optional recurring Stripe sub */
export type ProjectVisibility = 'invite_only' | 'open_bids' | 'connections_only';
export type ProjectStatus = 'draft' | 'active' | 'bidding_closed' | 'in_progress' | 'completed' | 'archived';
export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'expired';
export type BidStatus = 'submitted' | 'under_review' | 'shortlisted' | 'accepted' | 'rejected' | 'withdrawn';
export type ConnectionStatus = 'pending' | 'accepted' | 'declined' | 'blocked';
export type PayoutStatus = 'pending' | 'approved' | 'paid' | 'failed' | 'reversed';
export type BillingInterval = 'monthly' | 'annual';
export type MembershipTier = 'tier_1' | 'tier_2';

export interface User {
  id: string;
  auth_id: string;
  email: string;
  full_name: string;
  role: UserRole;
  specialty: string | null;
  firm_name: string | null;
  location: string | null;
  bio: string | null;
  avatar_url: string | null;
  linqsync_handle: string | null;
  years_experience: number | null;
  licenses: string[] | null;
  is_verified: boolean;
  is_active: boolean;
  referral_code: string;
  referred_by: string | null;
  membership_tier?: MembershipTier;
  tier_2_activated_at?: string | null;
  tier_2_expires_at?: string | null;
  stripe_customer_id?: string | null;
  /** Populated from subscriptions join in authStore */
  has_payment_method?: boolean;
  payment_method_added_at?: string | null;
  /** Stripe subscription row (joined in authStore) */
  subscription_status?: SubscriptionStatus | null;
  stripe_subscription_id?: string | null;
  stripe_price_id?: string | null;
  billing_interval?: BillingInterval | null;
  subscription_period_end?: string | null;
  cancel_at_period_end?: boolean;
  stripe_connect_account_id: string | null;
  created_at: string;
  updated_at: string;
}

/** Row of the public_profiles view — the only data of other members anyone can read (users is own-row only). */
export type PublicProfile = Pick<
  User,
  | 'id'
  | 'full_name'
  | 'role'
  | 'specialty'
  | 'firm_name'
  | 'location'
  | 'bio'
  | 'avatar_url'
  | 'linqsync_handle'
  | 'years_experience'
  | 'is_verified'
  | 'licenses'
>;

export interface Subscription {
  id: string;
  user_id: string;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  stripe_price_id: string;
  status: SubscriptionStatus;
  has_payment_method?: boolean;
  payment_method_added_at?: string | null;
  billing_interval: BillingInterval | null;
  current_period_start: string | null;
  current_period_end: string | null;
  trial_end: string | null;
  cancel_at_period_end: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProfessionalCard {
  id: string;
  user_id: string;
  share_token: string;
  headline: string | null;
  specialties: string[] | null;
  services: string[] | null;
  project_types: string[] | null;
  website_url: string | null;
  linkedin_url: string | null;
  phone: string | null;
  view_count: number;
  share_count: number;
  updated_at: string;
}

export interface CardView {
  id: string;
  card_id: string;
  viewer_id: string | null;
  ip_hash: string | null;
  user_agent: string | null;
  viewed_at: string;
}

export interface Project {
  id: string;
  owner_id: string;
  title: string;
  project_type: string;
  location: string | null;
  budget_estimate: number | null;
  description: string | null;
  roles_needed: string[] | null;
  visibility: ProjectVisibility;
  status: ProjectStatus;
  bid_deadline: string | null;
  attachments: string[] | null;
  share_token: string | null;
  open_to_linqsync_partnership?: boolean;
  authority_type?: string | null;
  authority_declared_at?: string | null;
  authority_document_path?: string | null;
  authority_post_verified?: boolean;
  fee_agreement_accepted?: boolean;
  fee_agreement_accepted_at?: string | null;
  fee_agreement_user_id?: string | null;
  linqsync_fee_pct?: number | null;
  created_at: string;
  updated_at: string;
  owner?: User;
}

export interface ProjectMember {
  id: string;
  project_id: string;
  user_id: string;
  role: string;
  status: InviteStatus;
  joined_at: string | null;
  created_at: string;
  user?: User;
}

export interface Invite {
  id: string;
  project_id: string;
  sender_id: string;
  recipient_id: string | null;
  email: string | null;
  role: string;
  message: string | null;
  status: InviteStatus;
  token: string;
  expires_at: string;
  responded_at: string | null;
  created_at: string;
  project?: Project;
  sender?: User;
  recipient?: User;
}

export interface Bid {
  id: string;
  project_id: string;
  bidder_id: string;
  amount: number | null;
  proposal: string | null;
  attachments: string[] | null;
  status: BidStatus;
  /** Member whose shared link brought the bidder (set by the database). */
  referrer_id?: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  project?: Project;
  bidder?: User;
}

export interface Connection {
  id: string;
  requester_id: string;
  recipient_id: string;
  status: ConnectionStatus;
  created_at: string;
  updated_at: string;
  requester?: User;
  recipient?: User;
}

export interface Message {
  id: string;
  sender_id: string;
  recipient_id: string;
  project_id: string | null;
  body: string;
  is_read: boolean;
  created_at: string;
  sender?: User;
  recipient?: User;
}

export interface Notification {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export interface ReferralEarning {
  id: string;
  earner_id: string;
  subscriber_id: string;
  subscription_id: string;
  stripe_invoice_id: string | null;
  level: number;
  rate_pct: number;
  gross_amount_cents: number;
  earned_cents: number;
  status: PayoutStatus;
  payout_id: string | null;
  earned_at: string;
  subscriber?: Pick<PublicProfile, 'full_name'> | null;
}

export interface ReferralTreeNode {
  earner_id: string;
  member_id: string;
  parent_id: string | null;
  member_name: string;
  member_role: UserRole;
  level: number;
}

export interface DownlineSummaryRow {
  earner_id: string;
  level: number;
  total_recruits: number;
  active_subscribers: number;
  lifetime_earned_cents: number;
}

export interface ReferralDashboardRow {
  earner_id: string;
  earner_name: string;
  level: number;
  payment_count: number;
  total_earned_cents: number;
  paid_cents: number;
  pending_cents: number;
  last_earned_at: string | null;
}

export interface ReferralPayout {
  id: string;
  earner_id: string;
  total_cents: number;
  status: PayoutStatus;
  stripe_transfer_id: string | null;
  period_start: string;
  period_end: string;
  approved_at: string | null;
  paid_at: string | null;
  failed_at: string | null;
  failure_message: string | null;
  created_at: string;
}

export interface CommissionRate {
  level: number;
  rate_pct: number;
  description: string | null;
  updated_at: string;
  updated_by: string | null;
}

// Extended types with relations
export type ProjectWithOwner = Project & { owner: User };
export type BidWithBidder = Bid & { bidder: User; project: Project };
export type MessageWithUsers = Message & { sender: User; recipient: User };
export type InviteWithDetails = Invite & { project: Project; sender: User; recipient?: User };

export interface Database {
  public: {
    Tables: {
      users: { Row: User; Insert: Partial<User>; Update: Partial<User> };
      subscriptions: { Row: Subscription; Insert: Partial<Subscription>; Update: Partial<Subscription> };
      professional_cards: { Row: ProfessionalCard; Insert: Partial<ProfessionalCard>; Update: Partial<ProfessionalCard> };
      card_views: { Row: CardView; Insert: Partial<CardView>; Update: Partial<CardView> };
      projects: { Row: Project; Insert: Partial<Project>; Update: Partial<Project> };
      project_members: { Row: ProjectMember; Insert: Partial<ProjectMember>; Update: Partial<ProjectMember> };
      invites: { Row: Invite; Insert: Partial<Invite>; Update: Partial<Invite> };
      bids: { Row: Bid; Insert: Partial<Bid>; Update: Partial<Bid> };
      connections: { Row: Connection; Insert: Partial<Connection>; Update: Partial<Connection> };
      messages: { Row: Message; Insert: Partial<Message>; Update: Partial<Message> };
      notifications: { Row: Notification; Insert: Partial<Notification>; Update: Partial<Notification> };
      referral_earnings: { Row: ReferralEarning; Insert: Partial<ReferralEarning>; Update: Partial<ReferralEarning> };
      referral_payouts: { Row: ReferralPayout; Insert: Partial<ReferralPayout>; Update: Partial<ReferralPayout> };
      referral_commission_rates: { Row: CommissionRate; Insert: Partial<CommissionRate>; Update: Partial<CommissionRate> };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: {
      user_role: UserRole;
      subscription_status: SubscriptionStatus;
      project_visibility: ProjectVisibility;
      project_status: ProjectStatus;
      invite_status: InviteStatus;
      bid_status: BidStatus;
      connection_status: ConnectionStatus;
      payout_status: PayoutStatus;
    };
  };
}
