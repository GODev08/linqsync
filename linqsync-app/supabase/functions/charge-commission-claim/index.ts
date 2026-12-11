// @ts-nocheck
/**
 * Charges project owner when a commission claim is approved:
 * total commission + platform fee (already in post_commissions split), then
 * distributes referrer/upline shares via Stripe Connect (when accounts are linked).
 */
import Stripe from 'https://esm.sh/stripe@14?target=deno';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

  try {
    const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
    if (!stripeKey) return json({ error: 'STRIPE_SECRET_KEY not set' }, 500);

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Unauthorized' }, 401);

    const { claimId } = await req.json();
    if (!claimId) return json({ error: 'Missing claimId' }, 400);

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const supabaseAuth = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: authUser } } = await supabaseAuth.auth.getUser();
    if (!authUser) return json({ error: 'Unauthorized' }, 401);

    const admin = createClient(supabaseUrl, serviceKey);

    const { data: claim } = await admin
      .from('commission_claims')
      .select('id, project_id, referrer_id, status')
      .eq('id', claimId)
      .maybeSingle();

    if (!claim) return json({ error: 'Claim not found' }, 404);
    if (claim.status !== 'approved') {
      return json({ error: 'Claim must be approved before charging success fee' }, 400);
    }

    const { data: comm } = await admin
      .from('post_commissions')
      .select('owner_id, total_cents, referrer_cents, upline_cents, platform_cents')
      .eq('project_id', claim.project_id)
      .maybeSingle();

    if (!comm) return json({ error: 'Commission not found for project' }, 404);

    const { loadOwnerBilling } = await import('../_shared/stripeBilling.ts');
    const billing = await loadOwnerBilling(admin, comm.owner_id);

    if (!billing?.stripe_customer_id || !billing.has_payment_method) {
      return json({ error: 'Project owner has no payment method on file' }, 402);
    }

    const totalCharged = comm.total_cents;
    const platformFee = comm.platform_cents;

    const { data: existing } = await admin
      .from('commission_claim_charges')
      .select('id, status')
      .eq('claim_id', claimId)
      .maybeSingle();

    if (existing?.status === 'succeeded' || existing?.status === 'distributed') {
      return json({ charged: true, alreadyPaid: true });
    }

    const stripe = new Stripe(stripeKey, { apiVersion: '2023-10-16' });
    const customer = await stripe.customers.retrieve(billing.stripe_customer_id);
    const defaultPm =
      !customer.deleted && typeof customer.invoice_settings?.default_payment_method === 'string'
        ? customer.invoice_settings.default_payment_method
        : null;

    let paymentMethodId = defaultPm;
    if (!paymentMethodId) {
      const pms = await stripe.paymentMethods.list({
        customer: billing.stripe_customer_id,
        type: 'card',
        limit: 1,
      });
      paymentMethodId = pms.data[0]?.id ?? null;
    }

    if (!paymentMethodId) {
      return json({ error: 'Owner has no default card' }, 402);
    }

    const paymentIntent = await stripe.paymentIntents.create({
      amount: totalCharged,
      currency: 'usd',
      customer: billing.stripe_customer_id,
      payment_method: paymentMethodId,
      confirm: true,
      off_session: true,
      description: `LinqSync commission success fee (claim ${claimId})`,
      metadata: {
        type: 'commission_success',
        claim_id: claimId,
        project_id: claim.project_id,
      },
    });

    if (paymentIntent.status !== 'succeeded') {
      return json({
        charged: false,
        error: paymentIntent.last_payment_error?.message ?? paymentIntent.status,
      }, 402);
    }

    const chargeRow = {
      claim_id: claimId,
      project_id: claim.project_id,
      owner_id: comm.owner_id,
      commission_cents: comm.referrer_cents + comm.upline_cents,
      platform_fee_cents: platformFee,
      total_charged_cents: totalCharged,
      stripe_payment_intent_id: paymentIntent.id,
      status: 'succeeded',
      paid_at: new Date().toISOString(),
    };

    if (existing?.id) {
      await admin.from('commission_claim_charges').update(chargeRow).eq('id', existing.id);
    } else {
      await admin.from('commission_claim_charges').insert(chargeRow);
    }

    const transfers: { recipientId: string; amount: number; transferId?: string; skipped?: string }[] = [];

    const payees = [
      { userId: claim.referrer_id, cents: comm.referrer_cents, label: 'referrer' },
    ];

    const { data: referrer } = await admin
      .from('users')
      .select('referred_by')
      .eq('id', claim.referrer_id)
      .maybeSingle();

    if (referrer?.referred_by && comm.upline_cents > 0) {
      payees.push({ userId: referrer.referred_by, cents: comm.upline_cents, label: 'upline' });
    }

    for (const payee of payees) {
      const { data: earner } = await admin
        .from('users')
        .select('stripe_connect_account_id')
        .eq('id', payee.userId)
        .maybeSingle();

      if (!earner?.stripe_connect_account_id) {
        transfers.push({ recipientId: payee.userId, amount: payee.cents, skipped: 'no_connect_account' });
        continue;
      }

      try {
        const transfer = await stripe.transfers.create({
          amount: payee.cents,
          currency: 'usd',
          destination: earner.stripe_connect_account_id,
          metadata: {
            claim_id: claimId,
            project_id: claim.project_id,
            payee_role: payee.label,
          },
        });
        transfers.push({ recipientId: payee.userId, amount: payee.cents, transferId: transfer.id });
      } catch (transferErr) {
        transfers.push({
          recipientId: payee.userId,
          amount: payee.cents,
          skipped: (transferErr as Error).message,
        });
      }
    }

    await admin
      .from('commission_claim_charges')
      .update({ status: 'distributed' })
      .eq('claim_id', claimId);

    await admin
      .from('commission_claims')
      .update({ status: 'paid', updated_at: new Date().toISOString() })
      .eq('id', claimId);

    return json({
      charged: true,
      totalCents: totalCharged,
      platformFeeCents: platformFee,
      transfers,
    });
  } catch (err) {
    console.error('[charge-commission-claim]', err);
    return json({ error: (err as Error).message }, 500);
  }
});
