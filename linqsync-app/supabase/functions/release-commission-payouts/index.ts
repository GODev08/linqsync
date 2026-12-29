/// <reference path="../deno.d.ts" />
/**
 * Pays the signed-in member their waiting commission shares: claims the owner
 * has already paid while the member had no payout account (or the transfer
 * failed). POST {} with the member's JWT. Safe to call repeatedly.
 */
import Stripe from 'https://esm.sh/stripe@14?target=deno';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { markDistributedWhenComplete, payCommissionLeg, type LegResult } from '../_shared/commissionPayouts.ts';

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

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const userClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: authData } = await userClient.auth.getUser();
  if (!authData?.user) return json({ error: 'Unauthorized' }, 401);

  const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: me } = await admin
    .from('users')
    .select('id')
    .eq('auth_id', authData.user.id)
    .maybeSingle();
  if (!me) return json({ error: 'User profile not found' }, 404);

  const { data: waiting, error } = await admin
    .from('commission_payouts')
    .select('claim_id, leg, amount_cents, claim:commission_claims!inner(id, project_id, status)')
    .eq('recipient_id', me.id)
    .in('leg', ['referrer', 'upline'])
    .neq('status', 'paid')
    .eq('claim.status', 'paid');
  if (error) {
    console.error('[release-commission-payouts]', error);
    return json({ error: 'Could not load your payouts. Please try again.' }, 500);
  }

  const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, { apiVersion: '2023-10-16' });
  const results: LegResult[] = [];
  for (const row of waiting ?? []) {
    const { data: charge } = await admin
      .from('commission_claim_charges')
      .select('stripe_payment_intent_id, status')
      .eq('claim_id', row.claim_id)
      .maybeSingle();
    // Only money that was really collected is passed on.
    if (!charge?.stripe_payment_intent_id || !['succeeded', 'distributed'].includes(charge.status)) continue;

    let sourceCharge: string | null = null;
    try {
      const intent = await stripe.paymentIntents.retrieve(charge.stripe_payment_intent_id);
      if (intent.status !== 'succeeded') continue;
      sourceCharge = typeof intent.latest_charge === 'string' ? intent.latest_charge : intent.latest_charge?.id ?? null;
    } catch (err) {
      console.error('[release-commission-payouts] intent', err);
      continue;
    }

    const claim = Array.isArray(row.claim) ? row.claim[0] : row.claim;
    results.push(await payCommissionLeg(
      stripe, admin, claim,
      { role: row.leg, userId: me.id, cents: row.amount_cents },
      sourceCharge,
    ));
    await markDistributedWhenComplete(admin, row.claim_id);
  }

  const paid = results.filter((r) => r.transferId);
  const pending = results.filter((r) => !r.transferId);
  return json({
    paidCents: paid.reduce((sum, r) => sum + r.amount, 0),
    pendingCents: pending.reduce((sum, r) => sum + r.amount, 0),
    pendingReason: pending[0]?.pendingReason ?? null,
  });
});
