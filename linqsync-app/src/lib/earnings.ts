import { supabase } from './supabase';
import type {
  CommissionRate,
  DownlineSummaryRow,
  ReferralDashboardRow,
  ReferralEarning,
  ReferralPayout,
  ReferralTreeNode,
} from '../types/database';

/** One of the member's own tracked brief links and what came through it. */
export type SharedBrief = {
  tag: string;
  click_count: number;
  response_count: number;
  bid_count: number;
  project: { title: string } | null;
};

export type EarningsDashboardData = {
  sharedBriefs: SharedBrief[];
  tree: ReferralTreeNode[];
  downline: DownlineSummaryRow[];
  levelStats: ReferralDashboardRow[];
  rates: CommissionRate[];
  recentEarnings: ReferralEarning[];
  payouts: ReferralPayout[];
};

export async function loadEarningsDashboard(userId: string): Promise<EarningsDashboardData> {
  const [treeRes, downlineRes, dashboardRes, ratesRes, earningsRes, payoutsRes, sharedRes] =
    await Promise.all([
      supabase
        .from('referral_tree')
        .select('*')
        .eq('earner_id', userId)
        .order('level')
        .order('member_name'),
      supabase.from('downline_summary').select('*').eq('earner_id', userId).order('level'),
      supabase.from('referral_dashboard').select('*').eq('earner_id', userId).order('level'),
      supabase.from('referral_commission_rates').select('*').order('level'),
      supabase
        .from('referral_earnings')
        .select('*, subscriber:public_profiles!referral_earnings_subscriber_id_fkey(full_name)')
        .eq('earner_id', userId)
        .order('earned_at', { ascending: false })
        .limit(100),
      supabase
        .from('referral_payouts')
        .select('*')
        .eq('earner_id', userId)
        .order('created_at', { ascending: false }),
      supabase
        .from('tagged_share_links')
        .select('tag, click_count, response_count, bid_count, project:project_id(title)')
        .eq('member_id', userId)
        .order('created_at', { ascending: false }),
    ]);

  return {
    sharedBriefs: (sharedRes.data ?? []) as unknown as SharedBrief[],
    tree: (treeRes.data ?? []) as ReferralTreeNode[],
    downline: (downlineRes.data ?? []) as DownlineSummaryRow[],
    levelStats: (dashboardRes.data ?? []) as ReferralDashboardRow[],
    rates: (ratesRes.data ?? []) as CommissionRate[],
    recentEarnings: (earningsRes.data ?? []) as ReferralEarning[],
    payouts: (payoutsRes.data ?? []) as ReferralPayout[],
  };
}

export function centsToUsd(cents: number): number {
  return cents / 100;
}

export function sumEarningsCents(earnings: ReferralEarning[], status?: ReferralEarning['status']) {
  return earnings
    .filter((e) => (status ? e.status === status : true))
    .reduce((s, e) => s + (e.earned_cents ?? 0), 0);
}

export function groupTreeByLevel(tree: ReferralTreeNode[]): Map<number, ReferralTreeNode[]> {
  const map = new Map<number, ReferralTreeNode[]>();
  for (const node of tree) {
    const list = map.get(node.level) ?? [];
    list.push(node);
    map.set(node.level, list);
  }
  return map;
}
