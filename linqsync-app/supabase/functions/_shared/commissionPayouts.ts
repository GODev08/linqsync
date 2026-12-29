// Sends a member's share of a paid commission claim to their Stripe Connect
// account. Used when the owner pays and again when a member whose share was
// waiting sets up payouts. Safe to repeat: Stripe's own list of transfers for
// the claim is checked first, and the request carries an idempotency key.
import type Stripe from 'https://esm.sh/stripe@14?target=deno';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export type PayoutLeg = { role: 'referrer' | 'upline'; userId: string; cents: number };
export type LegResult = {
  role: PayoutLeg['role'];
  recipientId: string;
  amount: number;
  transferId?: string;
  pendingReason?: string;
};

export async function payCommissionLeg(
  stripe: Stripe,
  admin: SupabaseClient,
  claim: { id: string; project_id: string },
  leg: PayoutLeg,
  sourceCharge: string | null,
): Promise<LegResult> {
  const result: LegResult = { role: leg.role, recipientId: leg.userId, amount: leg.cents };
  const group = `claim-${claim.id}`;

  const { data: payee } = await admin
    .from('users')
    .select('stripe_connect_account_id')
    .eq('id', leg.userId)
    .maybeSingle();
  const account = payee?.stripe_connect_account_id as string | null | undefined;

  if (!account) {
    result.pendingReason = 'no_connect_account';
  } else {
    try {
      const sent = await stripe.transfers.list({ transfer_group: group, limit: 100 });
      const existing = sent.data.find(
        (t: { metadata?: Record<string, string>; reversed?: boolean }) =>
          t.metadata?.payee_role === leg.role && !t.reversed,
      );
      const transfer = existing ?? await stripe.transfers.create(
        {
          amount: leg.cents,
          currency: 'usd',
          destination: account,
          transfer_group: group,
          ...(sourceCharge ? { source_transaction: sourceCharge } : {}),
          metadata: { claim_id: claim.id, project_id: claim.project_id, payee_role: leg.role },
        },
        { idempotencyKey: `${group}-${leg.role}-${account}` },
      );
      result.transferId = transfer.id;
    } catch (err) {
      console.error('[commission-payout]', { claimId: claim.id, role: leg.role, err });
      result.pendingReason = 'transfer_failed';
    }
  }

  await admin.from('commission_payouts').upsert(
    {
      claim_id: claim.id,
      recipient_id: leg.userId,
      leg: leg.role,
      amount_cents: leg.cents,
      status: result.transferId ? 'paid' : 'pending',
      stripe_transfer_id: result.transferId ?? null,
      paid_at: result.transferId ? new Date().toISOString() : null,
      failure_reason: result.pendingReason ?? null,
    },
    { onConflict: 'claim_id,leg' },
  );
  return result;
}

/** Everyone's share is out: mark the owner's charge as distributed. */
export async function markDistributedWhenComplete(admin: SupabaseClient, claimId: string): Promise<boolean> {
  const { data } = await admin
    .from('commission_payouts')
    .select('status')
    .eq('claim_id', claimId)
    .in('leg', ['referrer', 'upline']);
  const done = !!data?.length && data.every((p: { status: string }) => p.status === 'paid');
  if (done) {
    await admin.from('commission_claim_charges').update({ status: 'distributed' }).eq('claim_id', claimId);
  }
  return done;
}
