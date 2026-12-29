/// <reference path="../deno.d.ts" />
/**
 * Charges the project owner for an APPROVED commission claim, then pays the
 * referrer (and upline) through Stripe Connect.
 *
 * Called from the claim panel in the project room: POST { claimId } with the
 * owner's JWT.
 *
 * Safety (see docs/SECURITY_AUDIT.md, F5):
 *  - only the project owner who posted the commission can trigger it;
 *  - an atomic DB lock (approved → charging) lets exactly one request charge,
 *    so parallel or repeated calls cannot double-charge;
 *  - before charging, Stripe is asked for earlier payments of this claim, so a
 *    lost reply or a crash can't lead to a second charge, whatever card is used;
 *  - Stripe idempotency keys per claim and attempt, and per payout leg;
 *  - a claim left in "charging" by a crash can be picked up after 10 minutes;
 *  - amounts come from the claim snapshot taken at submission/approval;
 *  - a failed charge returns the claim to approved with the error recorded;
 *  - skipped/failed transfers stay "pending" on commission_payouts, never "paid";
 *    release-commission-payouts sends them once the member has a payout account.
 */
import Stripe from 'https://esm.sh/stripe@14?target=deno';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { loadOwnerBilling, resolveDefaultPaymentMethod } from '../_shared/stripeBilling.ts';
import { isDefiniteDecline, planClaimPayment } from '../_shared/claimPayment.ts';
import { markDistributedWhenComplete, payCommissionLeg, type LegResult, type PayoutLeg } from '../_shared/commissionPayouts.ts';

/** Longer than an edge function can run, so a fresh lock is never taken over. */
const STALE_LOCK_MS = 10 * 60 * 1000;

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
    .select('id, commission_id, project_id, owner_id, referrer_id, upline_id, status, total_cents, referrer_cents, upline_cents, upline_cents_actual, platform_cents, claimed_at, updated_at')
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
  const staleBefore = new Date(Date.now() - STALE_LOCK_MS).toISOString();
  const takeOver = claim.status === 'charging' && claim.updated_at < staleBefore;
  if (claim.status === 'charging' && !takeOver) {
    return json({ error: 'This payment is already in progress' }, 409);
  }
  if (claim.status !== 'approved' && !takeOver) {
    return json({ error: 'Approve the claim before paying it' }, 400);
  }

  // ── Card on file (read-only checks before taking the lock) ────────────────
  const billing = await loadOwnerBilling(admin, caller.id);
  if (!billing?.stripe_customer_id || !billing.has_payment_method) {
    return json({ error: 'You have no payment method on file' }, 402);
  }
  const paymentMethodId = await resolveDefaultPaymentMethod(stripe, billing.stripe_customer_id);
  if (!paymentMethodId) return json({ error: 'You have no default card' }, 402);

  // ── Atomic lock: exactly one request moves approved → charging ────────────
  // (or takes over a lock left behind by a run that died)
  const lock = admin
    .from('commission_claims')
    .update({ status: 'charging', updated_at: new Date().toISOString() })
    .eq('id', claimId)
    .eq('status', claim.status);
  const { data: locked, error: lockErr } = await (takeOver ? lock.lt('updated_at', staleBefore) : lock).select('id');
  if (lockErr) {
    console.error('[charge-commission-claim] lock', lockErr);
    return json({ error: 'Could not start the payment. Please try again.' }, 500);
  }
  if (!locked || locked.length === 0) {
    return json({ error: 'This payment is already in progress' }, 409);
  }

  const releaseLock = () =>
    admin.from('commission_claims').update({ status: 'approved' }).eq('id', claimId).eq('status', 'charging');

  const { data: existingCharge } = await admin
    .from('commission_claim_charges')
    .select('id, status, stripe_payment_intent_id')
    .eq('claim_id', claimId)
    .maybeSingle();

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
    const earlier: Stripe.PaymentIntent[] = [];
    for await (const intent of stripe.paymentIntents.list({
      customer: billing.stripe_customer_id,
      created: { gte: Math.floor(new Date(claim.claimed_at).getTime() / 1000) },
      limit: 100,
    })) earlier.push(intent);
    if (existingCharge?.stripe_payment_intent_id && !earlier.some((i) => i.id === existingCharge.stripe_payment_intent_id)) {
      earlier.push(await stripe.paymentIntents.retrieve(existingCharge.stripe_payment_intent_id));
    }

    const plan = planClaimPayment(earlier, claimId);
    if (plan.action === 'wait') {
      await releaseLock();
      return json({ error: 'Your bank is still processing this payment. Check back in a few minutes.' }, 409);
    }
    paymentIntent = plan.action === 'already_paid' ? plan.intent : await stripe.paymentIntents.create(
      {
        amount: claim.total_cents,
        currency: 'usd',
        customer: billing.stripe_customer_id,
        payment_method: paymentMethodId,
        confirm: true,
        off_session: true,
        description: `LinqSync commission success fee (claim ${claimId})`,
        metadata: { type: 'commission_success', claim_id: claimId, project_id: claim.project_id },
        transfer_group: `claim-${claimId}`,
      },
      { idempotencyKey: `claim-${claimId}-attempt-${plan.attempt}` },
    );
  } catch (err) {
    if (!isDefiniteDecline(err)) {
      // No clear answer from Stripe. The next try looks for this payment first.
      console.error('[charge-commission-claim] unclear outcome', { claimId, err });
      await releaseLock();
      return json({
        charged: false,
        error: 'We could not confirm the payment with Stripe. Try again in a minute; you will not be charged twice.',
      }, 502);
    }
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
  const legs: PayoutLeg[] = [{ role: 'referrer', userId: claim.referrer_id, cents: claim.referrer_cents }];
  const uplineCents = claim.upline_cents_actual ?? claim.upline_cents;
  if (claim.upline_id && uplineCents > 0) {
    legs.push({ role: 'upline', userId: claim.upline_id, cents: uplineCents });
  }

  const sourceCharge =
    typeof paymentIntent.latest_charge === 'string'
      ? paymentIntent.latest_charge
      : paymentIntent.latest_charge?.id ?? null;

  const results: LegResult[] = [];
  for (const leg of legs) {
    if (leg.cents <= 0) continue;
    const result = await payCommissionLeg(stripe, admin, claim, leg, sourceCharge);
    results.push(result);
    const amount = `$${(leg.cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
    await admin.from('notifications').insert({
      user_id: leg.userId,
      type: 'commission_paid',
      title: result.transferId ? `You were paid ${amount}` : `${amount} is waiting for you`,
      body: result.transferId
        ? 'Your referral commission is on its way to your payout account.'
        : 'The project owner paid your referral commission. Set up payouts in Earnings to receive it.',
      link: '/earnings',
    });
  }

  const allDistributed = await markDistributedWhenComplete(admin, claimId);

  return json({
    charged: true,
    paymentIntentId: paymentIntent.id,
    totalCents: claim.total_cents,
    platformFeeCents: claim.platform_cents,
    distributed: allDistributed,
    transfers: results,
  });
});
