// ============================================================
//  LINQSYNC — STRIPE WEBHOOK HANDLER
//  Deploy as: Supabase Edge Function  (supabase/functions/stripe-webhook/index.ts)
//  or as a standalone Express route
//
//  Environment variables required:
//    STRIPE_SECRET_KEY
//    STRIPE_WEBHOOK_SECRET
//    SUPABASE_URL
//    SUPABASE_SERVICE_ROLE_KEY
// ============================================================

import Stripe from 'stripe';
import { createClient } from '@supabase/supabase-js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2024-04-10',
});

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!   // service role — bypasses RLS for server ops
);

// ─── Subscription price config ───────────────────────────────────────────────
const MONTHLY_PRICE_CENTS = 1000; // $10.00

// ─── Main handler ─────────────────────────────────────────────────────────────
export async function handleStripeWebhook(req: Request): Promise<Response> {
  const signature = req.headers.get('stripe-signature');
  if (!signature) return new Response('Missing signature', { status: 400 });

  let event: Stripe.Event;
  const body = await req.text();

  try {
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!
    );
  } catch (err) {
    console.error('Webhook signature verification failed:', err);
    return new Response('Invalid signature', { status: 400 });
  }

  console.log(`[Stripe] Event received: ${event.type}`);

  try {
    switch (event.type) {

      // ── New subscription created ─────────────────────────────────────────
      case 'customer.subscription.created': {
        const sub = event.data.object as Stripe.Subscription;
        await upsertSubscription(sub, 'trialing');
        break;
      }

      // ── Payment succeeded → activate + trigger referral payouts ──────────
      case 'invoice.payment_succeeded': {
        const invoice = event.data.object as Stripe.Invoice;
        if (!invoice.subscription) break;

        const sub = await stripe.subscriptions.retrieve(
          invoice.subscription as string
        );
        await upsertSubscription(sub, 'active');

        // Trigger referral earnings for this payment
        const { data: dbSub, error } = await supabase
          .from('subscriptions')
          .select('id')
          .eq('stripe_subscription_id', sub.id)
          .single();

        if (dbSub && !error) {
          const { data: result, error: fnErr } = await supabase.rpc(
            'process_referral_earnings',
            {
              p_subscription_id:   dbSub.id,
              p_stripe_invoice_id: invoice.id,
              p_gross_cents:       invoice.amount_paid,
            }
          );
          if (fnErr) console.error('[Referral] Earnings error:', fnErr);
          else console.log(`[Referral] Created ${result} earning rows for invoice ${invoice.id}`);
        }
        break;
      }

      // ── Payment failed ───────────────────────────────────────────────────
      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        if (!invoice.subscription) break;
        const sub = await stripe.subscriptions.retrieve(
          invoice.subscription as string
        );
        await upsertSubscription(sub, 'past_due');
        const userId = await resolveUserId(sub);
        await sendNotification(userId ?? undefined, {
          type:  'billing',
          title: 'Payment failed',
          body:  'Your LinqSync subscription payment failed. Please update your billing info to keep your account active.',
          link:  '/billing',
        });
        break;
      }

      // ── Subscription updated (e.g. trial → active) ───────────────────────
      case 'customer.subscription.updated': {
        const sub = event.data.object as Stripe.Subscription;
        await upsertSubscription(sub);
        break;
      }

      // ── Subscription cancelled ───────────────────────────────────────────
      case 'customer.subscription.deleted': {
        const sub = event.data.object as Stripe.Subscription;
        await supabase
          .from('subscriptions')
          .update({ status: 'canceled', updated_at: new Date().toISOString() })
          .eq('stripe_subscription_id', sub.id);
        break;
      }

      // ── Payout completed (Stripe Connect transfer) ───────────────────────
      case 'transfer.paid': {
        const transfer = event.data.object as Stripe.Transfer;
        const payoutId = transfer.metadata?.linqsync_payout_id;
        if (payoutId) {
          await supabase
            .from('referral_payouts')
            .update({
              status:             'paid',
              stripe_transfer_id: transfer.id,
              paid_at:            new Date().toISOString(),
            })
            .eq('id', payoutId);

          // Mark all associated earnings as paid
          await supabase
            .from('referral_earnings')
            .update({ status: 'paid' })
            .eq('payout_id', payoutId);
        }
        break;
      }

      // ── Payout failed ────────────────────────────────────────────────────
      case 'transfer.failed': {
        const transfer = event.data.object as Stripe.Transfer;
        const payoutId = transfer.metadata?.linqsync_payout_id;
        if (payoutId) {
          await supabase
            .from('referral_payouts')
            .update({
              status:         'failed',
              failure_reason: (transfer as any).failure_message ?? 'Transfer failed',
            })
            .eq('id', payoutId);
        }
        break;
      }

      default:
        console.log(`[Stripe] Unhandled event: ${event.type}`);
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


// ─── Helper: resolve LinqSync user from Stripe metadata ─────────────────────
async function resolveUserId(sub: Stripe.Subscription): Promise<string | null> {
  const fromSub = sub.metadata?.supabase_user_id;
  if (fromSub) return fromSub;

  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id;
  if (!customerId) return null;

  const customer = await stripe.customers.retrieve(customerId);
  if (customer.deleted) return null;
  return customer.metadata?.supabase_user_id ?? null;
}

// ─── Helper: upsert subscription row ─────────────────────────────────────────
async function upsertSubscription(
  sub: Stripe.Subscription,
  forceStatus?: string
) {
  const userId = await resolveUserId(sub);
  if (!userId) {
    console.error('[DB] No supabase_user_id on subscription or customer:', sub.id);
    return;
  }

  const status = forceStatus ?? mapStripeStatus(sub.status);
  const price = sub.items.data[0]?.price;
  const interval = price?.recurring?.interval;
  const billingInterval = interval === 'year' ? 'annual' : 'monthly';
  const annualSavingsCents = billingInterval === 'annual' ? 2400 : null;

  const { error } = await supabase
    .from('subscriptions')
    .upsert(
      {
        user_id:                 userId,
        stripe_subscription_id:  sub.id,
        stripe_customer_id:      sub.customer as string,
        stripe_price_id:         price?.id ?? '',
        status,
        billing_interval:        billingInterval,
        annual_savings_cents:    annualSavingsCents,
        current_period_start:    new Date(sub.current_period_start * 1000).toISOString(),
        current_period_end:      new Date(sub.current_period_end   * 1000).toISOString(),
        trial_end:               sub.trial_end
          ? new Date(sub.trial_end * 1000).toISOString()
          : null,
        cancel_at_period_end:    sub.cancel_at_period_end,
        updated_at:              new Date().toISOString(),
      },
      { onConflict: 'stripe_subscription_id' }
    );

  if (error) console.error('[DB] upsertSubscription error:', error);
}

function mapStripeStatus(s: Stripe.Subscription.Status): string {
  const map: Record<string, string> = {
    trialing:   'trialing',
    active:     'active',
    past_due:   'past_due',
    canceled:   'canceled',
    unpaid:     'unpaid',
    incomplete: 'past_due',
  };
  return map[s] ?? 'past_due';
}


// ─── Helper: insert a notification row ───────────────────────────────────────
async function sendNotification(
  userId: string | undefined,
  payload: { type: string; title: string; body?: string; link?: string }
) {
  if (!userId) return;
  await supabase.from('notifications').insert({
    user_id: userId,
    ...payload,
  });
}


// ─────────────────────────────────────────────────────────────────────────────
//  MONTHLY PAYOUT EXECUTOR
//  Call this from an admin endpoint or pg_cron after run_monthly_payout_batch().
//  It reads approved payouts and fires Stripe Connect transfers.
// ─────────────────────────────────────────────────────────────────────────────
export async function executeApprovedPayouts(): Promise<void> {
  // Fetch all approved payouts that haven't been paid yet
  const { data: payouts, error } = await supabase
    .from('referral_payouts')
    .select(`
      id, earner_id, total_cents,
      users!inner ( stripe_connect_account_id )
    `)
    .eq('status', 'approved');

  if (error || !payouts) {
    console.error('[Payout] Fetch error:', error);
    return;
  }

  for (const payout of payouts) {
    const connectAccountId = (payout as any).users?.stripe_connect_account_id;

    if (!connectAccountId) {
      console.warn(`[Payout] User ${payout.earner_id} has no Stripe Connect account — skipping`);
      continue;
    }

    if (payout.total_cents < 100) {
      console.log(`[Payout] Skipping ${payout.id} — below $1.00 minimum`);
      continue;
    }

    try {
      const transfer = await stripe.transfers.create({
        amount:      payout.total_cents,
        currency:    'usd',
        destination: connectAccountId,
        metadata: {
          linqsync_payout_id: payout.id,
          earner_id:          payout.earner_id,
        },
      });

      await supabase
        .from('referral_payouts')
        .update({
          status:             'paid',
          stripe_transfer_id: transfer.id,
          paid_at:            new Date().toISOString(),
        })
        .eq('id', payout.id);

      await supabase
        .from('referral_earnings')
        .update({ status: 'paid' })
        .eq('payout_id', payout.id);

      // Notify the earner
      await sendNotification(payout.earner_id, {
        type:  'payout',
        title: `Payout of $${(payout.total_cents / 100).toFixed(2)} sent!`,
        body:  'Your referral commission has been transferred to your account.',
        link:  '/earnings',
      });

      console.log(`[Payout] Transferred $${(payout.total_cents / 100).toFixed(2)} to ${connectAccountId}`);
    } catch (err) {
      console.error(`[Payout] Transfer failed for payout ${payout.id}:`, err);
      await supabase
        .from('referral_payouts')
        .update({ status: 'failed', failure_reason: String(err) })
        .eq('id', payout.id);
    }
  }
}
