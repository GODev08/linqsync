/// <reference path="../deno.d.ts" />
/**
 * Charges the project owner for an APPROVED commission claim, then pays the
 * referrer (and upline) through Stripe Connect.
 *
 * NOT WIRED TO THE UI YET — no claim screens exist. Call it with the owner's
 * JWT: POST { claimId }.
 *
 * Safety (see docs/SECURITY_AUDIT.md, F5):
 *  - only the project owner who posted the commission can trigger it;
 *  - an atomic DB lock (approved → charging) lets exactly one request charge,
 *    so parallel or repeated calls cannot double-charge;
 *  - Stripe idempotency keys per claim (+ card) and per payout leg;
 *  - amounts come from the claim snapshot taken at submission/approval;
 *  - a failed charge returns the claim to approved with the error recorded;
 *  - skipped/failed transfers stay "pending" on commission_payouts, never "paid".
 */
import Stripe from 'https://esm.sh/stripe@14?target=deno';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { loadOwnerBilling, resolveDefaultPaymentMethod } from '../_shared/stripeBilling.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

type Leg = { role: 'referrer' | 'upline'; userId: string; cents: number };
type LegResult = { role: Leg['role']; recipientId: string; amount: number; transferId?: string; pendingReason?: string };

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
  if (!stripeKey) return json({ error: 'STRIPE_SECRET_KEY not set' }, 500);

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401);

  const { claimId } = (await req.json().catch(() => ({}))) as { claimId?: string };
  if (!claimId) return json({ error: 'Missing claimId' }, 400);

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: authData } = await userClient.auth.getUser();
  if (!authData?.user) return json({ error: 'Unauthorized' }, 401);

  const admin = createClient(supabaseUrl, serviceKey);
  const stripe = new Stripe(stripeKey, { apiVersion: '2023-10-16' });

  // ── Who is calling, and do they own this claim's commission? ──────────────
  const { data: caller } = await admin
    .from('users')
    .select('id')
    .eq('auth_id', authData.user.id)
    .maybeSingle();
  if (!caller) return json({ error: 'User profile not found' }, 404);

  const { data: claim } = await admin
    .from('commission_claims')
    .select('id, commission_id, project_id, owner_id, referrer_id, upline_id, status, total_cents, referrer_cents, upline_cents, upline_cents_actual, platform_cents')
    .eq('id', claimId)
    .maybeSingle();
  if (!claim) return json({ error: 'Claim not found' }, 404);

  const { data: comm } = await admin
    .from('post_commissions')
    .select('owner_id')
    .eq('id', claim.commission_id)
    .maybeSingle();
  if (!comm || comm.owner_id !== caller.id || claim.owner_id !== caller.id) {
    return json({ error: 'Only the project owner can pay this commission' }, 403);
  }

  if (claim.status === 'paid') return json({ charged: true, alreadyPaid: true });
  if (claim.status === 'charging') return json({ error: 'This claim is already being charged' }, 409);
  if (claim.status !== 'approved') {
    return json({ error: 'Claim must be approved before charging the success fee' }, 400);
  }

  // ── Card on file (read-only checks before taking the lock) ────────────────
  const billing = await loadOwnerBilling(admin, caller.id);
  if (!billing?.stripe_customer_id || !billing.has_payment_method) {
    return json({ error: 'You have no payment method on file' }, 402);
  }
  const paymentMethodId = await resolveDefaultPaymentMethod(stripe, billing.stripe_customer_id);
  if (!paymentMethodId) return json({ error: 'You have no default card' }, 402);

  // ── Atomic lock: exactly one request moves approved → charging ────────────
  const { data: locked, error: lockErr } = await admin
    .from('commission_claims')
    .update({ status: 'charging' })
    .eq('id', claimId)
    .eq('status', 'approved')
    .select('id');
  if (lockErr) return json({ error: lockErr.message }, 500);
  if (!locked || locked.length === 0) {
    return json({ error: 'This claim is already being charged or is no longer approved' }, 409);
  }

  const releaseLock = () =>
    admin.from('commission_claims').update({ status: 'approved' }).eq('id', claimId).eq('status', 'charging');

  const { data: existingCharge } = await admin
    .from('commission_claim_charges')
    .select('id, status, stripe_payment_intent_id')
    .eq('claim_id', claimId)
    .maybeSingle();

  if (existingCharge?.status === 'succeeded' || existingCharge?.status === 'distributed') {
    // Owner was already charged (e.g. an earlier run crashed before marking
    // the claim paid). Never charge twice — just close the claim.
    await admin.from('commission_claims').update({ status: 'paid' }).eq('id', claimId).eq('status', 'charging');
    return json({ charged: true, alreadyPaid: true, paymentIntentId: existingCharge.stripe_payment_intent_id });
  }

  const chargeRow = {
    claim_id: claimId,
    project_id: claim.project_id,
    owner_id: caller.id,
    commission_cents: claim.referrer_cents + (claim.upline_id ? (claim.upline_cents_actual ?? claim.upline_cents) : 0),
    platform_fee_cents: claim.platform_cents,
    total_charged_cents: claim.total_cents,
  };
  const saveCharge = (fields: Record<string, unknown>) =>
    existingCharge?.id
      ? admin.from('commission_claim_charges').update({ ...chargeRow, ...fields }).eq('id', existingCharge.id)
      : admin.from('commission_claim_charges').insert({ ...chargeRow, ...fields });

  // ── Charge the owner (once) ───────────────────────────────────────────────
  let paymentIntent: Stripe.PaymentIntent;
  try {
    paymentIntent = await stripe.paymentIntents.create(
      {
        amount: claim.total_cents,
        currency: 'usd',
        customer: billing.stripe_customer_id,
        payment_method: paymentMethodId,
        confirm: true,
        off_session: true,
        description: `LinqSync commission success fee (claim ${claimId})`,
        metadata: { type: 'commission_success', claim_id: claimId, project_id: claim.project_id },
      },
      // Same claim + same card → Stripe returns the original result instead of
      // charging again. A new card after a decline gets a fresh attempt.
      { idempotencyKey: `claim-${claimId}-${paymentMethodId}` },
    );
  } catch (err) {
    const message = (err as Error).message ?? 'Charge failed';
    await saveCharge({ status: 'failed', failure_message: message });
    await releaseLock();
    return json({ charged: false, error: message }, 402);
  }

  if (paymentIntent.status !== 'succeeded') {
    const message = paymentIntent.last_payment_error?.message ?? `Payment ${paymentIntent.status}`;
    await saveCharge({ status: 'failed', failure_message: message, stripe_payment_intent_id: paymentIntent.id });
    await releaseLock();
    return json({ charged: false, error: message }, 402);
  }

  // Money is collected: from here on the claim must never return to approved.
  const paidAt = new Date().toISOString();
  const { error: chargeSaveErr } = await saveCharge({
    status: 'succeeded',
    stripe_payment_intent_id: paymentIntent.id,
    failure_message: null,
    paid_at: paidAt,
  });
  const { error: claimPaidErr } = await admin
    .from('commission_claims')
    .update({ status: 'paid' })
    .eq('id', claimId)
    .eq('status', 'charging');
  if (chargeSaveErr || claimPaidErr) {
    console.error('[charge-commission-claim] charged but could not record', {
      claimId, paymentIntent: paymentIntent.id, chargeSaveErr, claimPaidErr,
    });
    return json({
      charged: true,
      error: 'Payment succeeded but could not be recorded. The claim stays locked for manual review.',
      paymentIntentId: paymentIntent.id,
    }, 500);
  }

  // ── Distribute to referrer / upline via Connect ───────────────────────────
  const legs: Leg[] = [{ role: 'referrer', userId: claim.referrer_id, cents: claim.referrer_cents }];
  const uplineCents = claim.upline_cents_actual ?? claim.upline_cents;
  if (claim.upline_id && uplineCents > 0) {
    legs.push({ role: 'upline', userId: claim.upline_id, cents: uplineCents });
  }

  const sourceCharge =
    typeof paymentIntent.latest_charge === 'string'
      ? paymentIntent.latest_charge
      : paymentIntent.latest_charge?.id;

  const results: LegResult[] = [];
  for (const leg of legs) {
    if (leg.cents <= 0) continue;
    const result: LegResult = { role: leg.role, recipientId: leg.userId, amount: leg.cents };

    const { data: payee } = await admin
      .from('users')
      .select('stripe_connect_account_id')
      .eq('id', leg.userId)
      .maybeSingle();

    if (!payee?.stripe_connect_account_id) {
      result.pendingReason = 'no_connect_account';
    } else {
      try {
        const transfer = await stripe.transfers.create(
          {
            amount: leg.cents,
            currency: 'usd',
            destination: payee.stripe_connect_account_id,
            ...(sourceCharge ? { source_transaction: sourceCharge } : {}),
            metadata: { claim_id: claimId, project_id: claim.project_id, payee_role: leg.role },
          },
          { idempotencyKey: `claim-${claimId}-${leg.role}` },
        );
        result.transferId = transfer.id;
      } catch (err) {
        result.pendingReason = (err as Error).message ?? 'transfer_failed';
      }
    }

    await admin.from('commission_payouts').upsert(
      {
        claim_id: claimId,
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
    results.push(result);
  }

  const allDistributed = results.every((r) => !!r.transferId);
  if (allDistributed) {
    await admin.from('commission_claim_charges').update({ status: 'distributed' }).eq('claim_id', claimId);
  }

  return json({
    charged: true,
    paymentIntentId: paymentIntent.id,
    totalCents: claim.total_cents,
    platformFeeCents: claim.platform_cents,
    distributed: allDistributed,
    transfers: results,
  });
});
