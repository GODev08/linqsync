import { supabase } from './supabase';
import { readFunctionInvokeBody } from './edgeFunctionInvoke';

export type ClaimStatus = 'pending' | 'approved' | 'charging' | 'paid' | 'rejected' | 'disputed';

/** A claim on the owner's project (owner view). */
export type ProjectClaim = {
  id: string;
  referrer_id: string;
  referred_name: string | null;
  referred_email: string | null;
  referred_role: string | null;
  total_cents: number;
  referrer_cents: number;
  upline_cents_actual: number | null;
  status: ClaimStatus;
  evidence_notes: string | null;
  rejection_reason: string | null;
  claimed_at: string;
  referrer: { full_name: string; role: string; firm_name: string | null } | null;
};

/** One of the member's own claims, or their share as the referrer's upline. */
export type MyClaim = {
  claim_id: string;
  my_role: 'referrer' | 'upline';
  project_title: string;
  referred_name: string | null;
  status: ClaimStatus;
  amount_cents: number;
  payout_status: string | null;
  rejection_reason: string | null;
  claimed_at: string;
};

type Result = { ok: true } | { ok: false; error: string };

async function callRpc(name: string, args: Record<string, unknown>): Promise<Result> {
  const { error } = await supabase.rpc(name, args);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function loadProjectClaims(projectId: string): Promise<ProjectClaim[]> {
  const { data, error } = await supabase
    .from('commission_claims')
    .select(
      'id, referrer_id, referred_name, referred_email, referred_role, total_cents, referrer_cents, upline_cents_actual, status, evidence_notes, rejection_reason, claimed_at, referrer:public_profiles!commission_claims_referrer_id_fkey(full_name, role, firm_name)',
    )
    .eq('project_id', projectId)
    .order('claimed_at', { ascending: false });
  if (error) {
    console.warn('[claims] loadProjectClaims:', error.message);
    return [];
  }
  return (data ?? []) as unknown as ProjectClaim[];
}

export const submitClaim = (p: { projectId: string; name: string; email: string; role: string; notes: string }) =>
  callRpc('submit_commission_claim', {
    p_project_id: p.projectId,
    p_referrer_id: null,
    p_referred_name: p.name,
    p_referred_email: p.email,
    p_referred_role: p.role,
    p_evidence_notes: p.notes || null,
  });

export const approveClaim = (claimId: string) =>
  callRpc('approve_commission_claim', { p_claim_id: claimId, p_owner_id: null });

export const rejectClaim = (claimId: string, reason: string) =>
  callRpc('reject_commission_claim', { p_claim_id: claimId, p_reason: reason });

export const disputeClaim = (claimId: string, message: string) =>
  callRpc('dispute_commission_claim', { p_claim_id: claimId, p_message: message });

/** Charge the owner's saved card for an approved claim and pay the referrer. */
export async function payClaim(
  claimId: string,
): Promise<{ ok: true; distributed: boolean } | { ok: false; error: string }> {
  const { data, error } = await supabase.functions.invoke('charge-commission-claim', { body: { claimId } });
  const { body, transportError } = await readFunctionInvokeBody<{
    charged?: boolean;
    distributed?: boolean;
    alreadyPaid?: boolean;
    error?: string;
  }>(data, error, 'charge-commission-claim');
  if (transportError || body?.error) return { ok: false, error: transportError ?? body?.error ?? 'Payment failed' };
  if (!body?.charged) return { ok: false, error: 'Payment failed. Please try again.' };
  return { ok: true, distributed: !!body.distributed };
}

/** Ask for commission shares that were waiting for a payout account. */
export async function releasePayouts(): Promise<
  { ok: true; paidCents: number; pendingCents: number } | { ok: false; error: string }
> {
  const { data, error } = await supabase.functions.invoke('release-commission-payouts', { body: {} });
  const { body, transportError } = await readFunctionInvokeBody<{
    paidCents?: number;
    pendingCents?: number;
    error?: string;
  }>(data, error, 'release-commission-payouts');
  if (transportError || body?.error) return { ok: false, error: transportError ?? body?.error ?? 'Request failed' };
  return { ok: true, paidCents: body?.paidCents ?? 0, pendingCents: body?.pendingCents ?? 0 };
}
