import { supabase } from './supabase';
import type { CommissionSplit } from './commission';

const TRIGGER_MAP: Record<string, string> = {
  contract_signing: 'contract_signing',
  invoice_paid: 'first_payment',
  loan_closing: 'loan_closing',
};

const ELIGIBILITY_MAP: Record<string, string> = {
  member: 'any_member',
  connections: 'connections_only',
  invite_only: 'connections_only',
};

/** DB requires referrer + upline + platform = 100 and platform >= 5 */
export function normalizeCommissionSplit(split: CommissionSplit): CommissionSplit {
  let referrerPct = Math.min(95, Math.max(50, split.referrerPct));
  let uplinePct = Math.min(30, Math.max(0, split.uplinePct));
  let platformPct = Math.round((100 - referrerPct - uplinePct) * 100) / 100;

  if (platformPct < 5) {
    platformPct = 5;
    const overflow = referrerPct + uplinePct + platformPct - 100;
    if (overflow > 0) {
      uplinePct = Math.max(0, uplinePct - overflow);
    }
  }

  return {
    totalCents: Math.max(1, Math.round(split.totalCents)),
    referrerPct,
    uplinePct,
    platformPct,
  };
}

export async function savePostCommission(params: {
  projectId: string;
  ownerId: string;
  split: CommissionSplit;
  commissionTrigger?: string;
  commissionAudience?: string;
}): Promise<{ error: Error | null }> {
  const split = normalizeCommissionSplit(params.split);

  if (split.totalCents <= 0) {
    return { error: new Error('Commission total must be greater than zero') };
  }

  const row = {
    project_id: params.projectId,
    owner_id: params.ownerId,
    total_cents: split.totalCents,
    referrer_pct: split.referrerPct,
    upline_pct: split.uplinePct,
    platform_pct: split.platformPct,
    trigger_event: TRIGGER_MAP[params.commissionTrigger ?? ''] ?? 'contract_signing',
    eligibility: ELIGIBILITY_MAP[params.commissionAudience ?? ''] ?? 'any_member',
    is_active: true,
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await supabase.from('post_commissions').insert(row as any);

  if (error) {
    return { error: new Error(error.message) };
  }

  return { error: null };
}
