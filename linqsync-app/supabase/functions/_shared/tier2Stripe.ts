import type Stripe from 'https://esm.sh/stripe@14?target=deno';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

const TIER_2_MIN_CENTS = Number(Deno.env.get('TIER_2_PRICE_CENTS') ?? '25000');

export function isActivatableCheckout(
  session: Stripe.Checkout.Session,
  userId: string,
): boolean {
  const paid =
    session.payment_status === 'paid'
    || session.status === 'complete';

  if (!paid) return false;

  if (session.metadata?.product === 'tier_2_annual') return true;
  if (session.metadata?.supabase_user_id === userId) return true;

  // Tier 2 one-time payment (even if metadata missing)
  if (session.mode === 'payment' && (session.amount_total ?? 0) >= TIER_2_MIN_CENTS) {
    return true;
  }

  // Legacy subscription checkout before Tier 2 migration
  if (session.mode === 'subscription' && session.status === 'complete') {
    return true;
  }

  return false;
}

export async function findActivatableCheckoutSession(
  stripe: Stripe,
  admin: SupabaseClient,
  profile: { id: string; email: string },
): Promise<Stripe.Checkout.Session | null> {
  let best: Stripe.Checkout.Session | null = null;

  const consider = (session: Stripe.Checkout.Session) => {
    if (!isActivatableCheckout(session, profile.id)) return;
    if (!best || (session.created ?? 0) > (best.created ?? 0)) {
      best = session;
    }
  };

  // 1) Checkout sessions recorded in tier_2_payments
  const { data: paymentRows } = await admin
    .from('tier_2_payments')
    .select('stripe_checkout_session_id')
    .eq('user_id', profile.id)
    .order('created_at', { ascending: false })
    .limit(10);

  for (const row of paymentRows ?? []) {
    const sessionId = row.stripe_checkout_session_id as string | null;
    if (!sessionId) continue;
    try {
      consider(await stripe.checkout.sessions.retrieve(sessionId));
    } catch {
      /* session missing in Stripe (wrong API key mode) */
    }
  }

  // 2) Stripe search by user metadata
  try {
    const byUser = await stripe.checkout.sessions.search({
      query: `metadata['supabase_user_id']:'${profile.id}' status:'complete'`,
      limit: 10,
    });
    for (const session of byUser.data) consider(session);
  } catch (err) {
    console.warn('[Tier2] session search by user id failed:', err);
  }

  try {
    const byProduct = await stripe.checkout.sessions.search({
      query: `metadata['product']:'tier_2_annual' status:'complete'`,
      limit: 20,
    });
    for (const session of byProduct.data) {
      if (session.metadata?.supabase_user_id === profile.id) consider(session);
    }
  } catch (err) {
    console.warn('[Tier2] session search by product failed:', err);
  }

  // 3) All Stripe customers for this email + subscriptions row
  const customerIds = new Set<string>();

  const { data: billingRow } = await admin
    .from('subscriptions')
    .select('stripe_customer_id')
    .eq('user_id', profile.id)
    .maybeSingle();

  if (billingRow?.stripe_customer_id) {
    customerIds.add(billingRow.stripe_customer_id as string);
  }

  if (profile.email) {
    const customers = await stripe.customers.list({ email: profile.email, limit: 10 });
    for (const customer of customers.data) {
      customerIds.add(customer.id);
    }
  }

  for (const customerId of customerIds) {
    const sessions = await stripe.checkout.sessions.list({ customer: customerId, limit: 30 });
    for (const session of sessions.data) consider(session);
  }

  return best;
}
