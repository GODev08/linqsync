import type { CommissionSplit } from './commission';
import type { Project } from '../types/database';

export type DashboardBrief = Project & {
  commission?: CommissionSplit;
  isDemo?: boolean;
};

const DEMO_COMMISSION_RIVERSIDE: CommissionSplit = {
  totalCents: 250_000,
  referrerPct: 80,
  uplinePct: 15,
  platformPct: 5,
};

const DEMO_COMMISSION_OAK: CommissionSplit = {
  totalCents: 80_000,
  referrerPct: 80,
  uplinePct: 15,
  platformPct: 5,
};

export type DemoBriefChunk = {
  id: string;
  title: string;
  body: string;
  chunk_type: string;
};

export type DemoBriefMeta = DashboardBrief & {
  demoOwner?: { full_name: string; role: string };
  chunks?: DemoBriefChunk[];
};

export function getDemoBriefByShareToken(token: string): DemoBriefMeta | null {
  return DEMO_DASHBOARD_BRIEFS.find((b) => b.share_token === token) ?? null;
}

export function commissionSubtitleForBrief(project: Pick<DashboardBrief, 'roles_needed'>): string {
  const primary = project.roles_needed?.[0];
  if (primary === 'architect') {
    return 'Paid to whoever brings the winning architect · On contract signing';
  }
  if (primary === 'structural_engineer' || primary === 'surveyor') {
    return 'Paid to whoever brings the winning professional · On contract signing';
  }
  return 'Paid to whoever brings the winning GC · On contract signing';
}

export function guestCommissionSubtitle(project: Pick<DashboardBrief, 'roles_needed'>, referrerCents: number): string {
  const primary = project.roles_needed?.[0];
  let role = 'GC';
  if (primary === 'architect') role = 'architect';
  else if (primary === 'structural_engineer' || primary === 'surveyor') role = 'professional';
  const amount = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(referrerCents / 100);
  return `Refer the winning ${role} and earn ${amount} · On contract signing`;
}

const RIVERSIDE_CHUNKS: DemoBriefChunk[] = [
  {
    id: 'overview',
    title: '📋 Project overview',
    chunk_type: 'overview',
    body: '120-unit mixed-use development with ground-floor retail on a 2.4-acre site. Phase 2 adds 80 residential units and 12,000 SF commercial. Seeking GC and architect partners for design-build delivery.',
  },
  {
    id: 'budget',
    title: '💰 Budget & financing',
    chunk_type: 'budget',
    body: 'Total budget $4.2M. Construction loan committed at 75% LTC. Equity stack in place — details available to qualified respondents under NDA.',
  },
  {
    id: 'timeline',
    title: '📅 Timeline',
    chunk_type: 'timeline',
    body: 'Bids due Jan 14, 2026. Permitting Q1 2026 · Ground break April 2026 · Certificate of occupancy Q4 2027.',
  },
];

const OAK_HILL_CHUNKS: DemoBriefChunk[] = [
  {
    id: 'overview',
    title: '📋 Project overview',
    chunk_type: 'overview',
    body: 'Regional stormwater detention and conveyance upgrade for Oak Hill corridor. Includes culvert replacement, bioswales, and 15-acre detention basin. Seeking structural engineer and surveyor.',
  },
  {
    id: 'budget',
    title: '💰 Budget & financing',
    chunk_type: 'budget',
    body: 'Total budget $1.8M. Municipal bond funding approved. Prevailing wage applies on public portions.',
  },
  {
    id: 'timeline',
    title: '📅 Timeline',
    chunk_type: 'timeline',
    body: 'RFQ responses due within 30 days. Design phase Q2 2026 · Construction start Q4 2026.',
  },
];

export const DEMO_DASHBOARD_STATS = {
  activeBriefs: 3,
  guestViews: 14,
  bidsIn: 4,
  commEarned: 4028,
};

export const DEMO_DASHBOARD_BRIEFS: DemoBriefMeta[] = [
  {
    id: 'demo-riverside',
    owner_id: '',
    title: 'Riverside Commons Phase 2',
    project_type: 'Mixed-Use Development',
    location: 'Austin, TX',
    budget_estimate: 4_200_000,
    description: null,
    roles_needed: ['general_contractor', 'architect'],
    visibility: 'open_bids',
    status: 'active',
    bid_deadline: '2026-01-15',
    attachments: null,
    share_token: 'demo-riverside',
    created_at: '',
    updated_at: '',
    commission: DEMO_COMMISSION_RIVERSIDE,
    isDemo: true,
    demoOwner: { full_name: 'John Doe', role: 'civil_engineer' },
    chunks: RIVERSIDE_CHUNKS,
  },
  {
    id: 'demo-oak-hill',
    owner_id: '',
    title: 'Oak Hill Stormwater System',
    project_type: 'Infrastructure',
    location: 'Denver, CO',
    budget_estimate: 1_800_000,
    description: null,
    roles_needed: ['structural_engineer', 'surveyor'],
    visibility: 'open_bids',
    status: 'active',
    bid_deadline: null,
    attachments: null,
    share_token: 'demo-oak-hill',
    created_at: '',
    updated_at: '',
    commission: DEMO_COMMISSION_OAK,
    isDemo: true,
    demoOwner: { full_name: 'John Doe', role: 'civil_engineer' },
    chunks: OAK_HILL_CHUNKS,
  },
];
