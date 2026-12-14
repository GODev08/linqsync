// @ts-nocheck — Deno edge runtime
/// <reference path="../deno.d.ts" />
import Stripe from 'https://esm.sh/stripe@14?target=deno';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { activateTier2Member } from '../_shared/tier2Activation.ts';
import { isActivatableCheckout, TIER_2_PRODUCT } from '../_shared/tier2Stripe.ts';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, { apiVersion: '2023-10-16' });
// Deno has no Node crypto: signature checks must use Web Crypto (async).
const cryptoProvider = Stripe.createSubtleCryptoProvider();
const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 200 });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  return handleStripeWebhook(req);
});

async function handleStripeWebhook(req: Request): Promise<Response> {
  const signature = req.headers.get('stripe-signature');
  if (!signature) return new Response('Missing signature', { status: 400 });

  let event: Stripe.Event;
  const body = await req.text();
  try {
    event = await stripe.webhooks.constructEventAsync(
      body,
      signature,
      Deno.env.get('STRIPE_WEBHOOK_SECRET')!,
      undefined,
      cryptoProvider,
    );
  } catch (err) {
    console.error('Webhook signature verification failed:', err);
    return new Response('Invalid signature', { status: 400 });
  }

  console.log(`[Stripe] Event: ${event.type}`);

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.metadata?.product === TIER_2_PRODUCT) {
          await activateTier2FromCheckout(session);
        }
        break;
      }

      case 'transfer.paid': {
        const transfer = event.data.object as Stripe.Transfer;
        const payoutId = transfer.metadata?.linqsync_payout_id;
        if (payoutId) {
          await supabase
            .from('referral_payouts')
            .update({
              status: 'paid',
              stripe_transfer_id: transfer.id,
              paid_at: new Date().toISOString(),
            })
            .eq('id', payoutId);
          await supabase
            .from('referral_earnings')
            .update({ status: 'paid' })
            .eq('payout_id', payoutId);
        }
        break;
      }

      case 'transfer.failed': {
        const transfer = event.data.object as Stripe.Transfer;
        const payoutId = transfer.metadata?.linqsync_payout_id;
        if (payoutId) {
          const failureMessage =
            (transfer as Stripe.Transfer & { failure_message?: string }).failure_message
            ?? 'Transfer failed';
          await supabase
            .from('referral_payouts')
            .update({ status: 'failed', failure_reason: failureMessage })
            .eq('id', payoutId);
        }
        break;
      }

      default:
        console.log(`[Stripe] Unhandled: ${event.type}`);
    }
  } catch (err) {
    console.error('[Stripe] Handler error:', err);
    return new Response('Internal error', { status: 500 });
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function activateTier2FromCheckout(session: Stripe.Checkout.Session) {
  const userId = session.metadata?.supabase_user_id;
  if (!userId) {
    console.error('[Tier2] Missing supabase_user_id on checkout session', session.id);
    return;
  }
  if (!isActivatableCheckout(session, userId)) {
    // e.g. async payment still processing — a later event will retry.
    console.log(`[Tier2] Session ${session.id} not activatable yet (payment_status=${session.payment_status})`);
    return;
  }

  const result = await activateTier2Member(supabase, stripe, userId, session);
  if (!result.ok && result.code === 'db_error') {
    // Let Stripe retry the webhook on transient database errors only.
    throw new Error(result.error);
  }
  if (!result.ok) {
    console.warn(`[Tier2] Session ${session.id} not applied: ${result.code} — ${result.error}`);
  }
}
