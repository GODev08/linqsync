import { supabase } from './supabase';
import type { Bid, BidStatus, Project } from '../types/database';
import { readShareTag } from './shareLinks';

export const OWNER_BID_STATUSES: BidStatus[] = [
  'under_review',
  'shortlisted',
  'accepted',
  'rejected',
];

export type BidWithProject = Bid & {
  project: Pick<Project, 'id' | 'title' | 'location' | 'status' | 'visibility' | 'owner_id'> | null;
};

export type BidWithBidderProfile = Bid & {
  bidder: { id: string; full_name: string; avatar_url: string | null; role: string; firm_name?: string | null } | null;
  referrer?: { full_name: string } | null;
};

export async function submitBid(params: {
  projectId: string;
  bidderId: string;
  shareToken: string | null;
  amount: number | null;
  proposal: string;
}): Promise<{ ok: true; bid: Bid } | { ok: false; error: string }> {
  const proposal = params.proposal.trim();
  if (!proposal) {
    return { ok: false, error: 'Proposal is required.' };
  }

  const { data, error } = await supabase
    .from('bids')
    .insert({
      project_id: params.projectId,
      bidder_id: params.bidderId,
      amount: params.amount,
      proposal,
      status: 'submitted',
      referral_tag: readShareTag(params.shareToken),
    })
    .select()
    .single();

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, bid: data as Bid };
}

export async function updateBidStatus(
  bidId: string,
  status: BidStatus,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase
    .from('bids')
    .update({
      status,
      reviewed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', bidId);

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function withdrawBid(bidId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  return updateBidStatus(bidId, 'withdrawn');
}

/** `invited`: the member accepted an invite to this brief, so it need not be open. */
export type BidOpportunity = Project & { my_bid_id?: string | null; invited: boolean };

export function canSubmitOnProject(
  project: Pick<BidOpportunity, 'visibility' | 'status' | 'owner_id' | 'invited'>,
  userId: string | undefined,
  existingBid: boolean,
): { allowed: boolean; reason?: string } {
  if (!userId) return { allowed: false, reason: 'Sign in to submit a bid.' };
  if (project.owner_id === userId) {
    return { allowed: false, reason: 'You own this project.' };
  }
  if (existingBid) {
    return { allowed: false, reason: 'You already submitted a bid on this project.' };
  }
  if (project.visibility !== 'open_bids' && !project.invited) {
    return {
      allowed: false,
      reason: 'This brief is invite-only. Ask the owner for an invite or respond via their share link.',
    };
  }
  if (!['active', 'draft'].includes(project.status)) {
    return { allowed: false, reason: `Bidding is closed (project status: ${project.status}).` };
  }
  return { allowed: true };
}

export async function loadMyBids(userId: string): Promise<BidWithProject[]> {
  const { data, error } = await supabase
    .from('bids')
    .select('*, project:project_id(id, title, location, status, visibility, owner_id)')
    .eq('bidder_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    console.warn('[bids] loadMyBids:', error.message);
    return [];
  }
  return (data ?? []) as BidWithProject[];
}

export async function loadIncomingBids(ownerId: string): Promise<BidWithBidderProfile[]> {
  const { data: projects } = await supabase.from('projects').select('id').eq('owner_id', ownerId);
  const projectIds = (projects ?? []).map((p) => p.id);
  if (projectIds.length === 0) return [];

  const { data, error } = await supabase
    .from('bids')
    .select('*, bidder:public_profiles!bids_bidder_id_fkey(id, full_name, avatar_url, role, firm_name), referrer:public_profiles!bids_referrer_id_fkey(full_name)')
    .in('project_id', projectIds)
    .order('created_at', { ascending: false });

  if (error) {
    console.warn('[bids] loadIncomingBids:', error.message);
    return [];
  }
  return (data ?? []) as BidWithBidderProfile[];
}

export async function loadOpenBidProjects(
  userId: string,
): Promise<BidOpportunity[]> {
  const { data: memberships } = await supabase
    .from('project_members')
    .select('project_id')
    .eq('user_id', userId)
    .eq('status', 'accepted');
  const invitedIds = new Set((memberships ?? []).map((m) => m.project_id as string));

  const { data: projects, error } = await supabase
    .from('projects')
    .select('*')
    .or(['visibility.eq.open_bids', ...(invitedIds.size ? [`id.in.(${[...invitedIds].join(',')})`] : [])].join(','))
    .in('status', ['active', 'draft'])
    .neq('owner_id', userId)
    .order('created_at', { ascending: false })
    .limit(40);

  if (error || !projects?.length) return [];

  const { data: myBids } = await supabase
    .from('bids')
    .select('id, project_id')
    .eq('bidder_id', userId)
    .in(
      'project_id',
      projects.map((p) => p.id),
    );

  const bidByProject = Object.fromEntries((myBids ?? []).map((b) => [b.project_id, b.id]));

  return projects.map((p) => ({
    ...(p as Project),
    my_bid_id: bidByProject[p.id] ?? null,
    invited: invitedIds.has(p.id),
  }));
}
