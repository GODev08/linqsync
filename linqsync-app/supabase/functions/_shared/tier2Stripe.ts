import type Stripe from 'https://esm.sh/stripe@14?target=deno';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

/** Metadata value set by activate-tier-2 on the $250 annual checkout. */
export const TIER_2_PRODUCT = 'tier_2_annual';

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

type CheckoutLike = {
  mode?: string | null;
  payment_status?: string | null;
  metadata?: Record<string, string> | null;
};

/**
 * The ONLY checkout that can activate Tier 2: a paid one-time payment that our
 * server created for this exact user. Card-setup sessions, subscriptions,
 * free/discounted sessions and other users' sessions never qualify.
 */
export function isActivatableCheckout(session: CheckoutLike, userId: string): boolean {
  return (
    session.mode === 'payment'
    && session.payment_status === 'paid'
    && session.metadata?.product === TIER_2_PRODUCT
    && !!userId
    && session.metadata?.supabase_user_id === userId
  );
}

export type Tier2Decision =
  | { action: 'activate'; activatedAt: Date; expiresAt: Date }
  | { action: 'skip'; reason: 'already_applied' | 'expired' | 'other_user'; expiresAt?: Date };

/**
 * Pure single-use rule for one checkout session (no I/O, unit-tested):
 *  - a session already recorded as paid is never applied again (no replay);
 *  - access runs one year from when the session was PAID, never from "now",
 *    so re-syncing an old payment cannot renew an expired membership;
 *  - a session recorded for a different user is refused.
 */
export function decideTier2Activation(input: {
  userId: string;
  paidAtMs: number;
  nowMs: number;
  recorded: { userId: string; status: string } | null;
}): Tier2Decision {
  const { userId, paidAtMs, nowMs, recorded } = input;
  if (recorded && recorded.userId !== userId) {
    return { action: 'skip', reason: 'other_user' };
  }
  const expiresAt = new Date(paidAtMs + ONE_YEAR_MS);
  if (expiresAt.getTime() <= nowMs) {
    return { action: 'skip', reason: 'expired', expiresAt };
  }
  if (recorded?.status === 'paid') {
    return { action: 'skip', reason: 'already_applied', expiresAt };
  }
  return { action: 'activate', activatedAt: new Date(paidAtMs), expiresAt };
}

/** When the checkout was actually paid (charge time), falling back to session creation. */
export async function resolvePaidAtMs(
  stripe: Stripe,
  session: Stripe.Checkout.Session,
): Promise<number> {
  const piId =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id ?? null;
  if (piId) {
    try {
      const pi = await stripe.paymentIntents.retrieve(piId, { expand: ['latest_charge'] });
      const charge = pi.latest_charge;
      if (charge && typeof charge !== 'string' && charge.created) {
        return charge.created * 1000;
      }
      if (pi.created) return pi.created * 1000;
    } catch (err) {
      console.warn('[Tier2] could not load payment intent for paid time:', err);
    }
  }
  return (session.created ?? 0) * 1000;
}

/**
 * Newest activatable Tier 2 checkout for this user, found only through
 * sessions our server created (tier_2_payments rows, then metadata search).
 * No amount-only, legacy-subscription or customer-email fallbacks.
 */
export async function findActivatableCheckoutSession(
  stripe: Stripe,
  admin: SupabaseClient,
  userId: string,
): Promise<Stripe.Checkout.Session | null> {
  let best: Stripe.Checkout.Session | null = null;

  const consider = (session: Stripe.Checkout.Session) => {
    if (!isActivatableCheckout(session, userId)) return;
    if (!best || (session.created ?? 0) > (best.created ?? 0)) best = session;
  };

  const { data: paymentRows } = await admin
    .from('tier_2_payments')
    .select('stripe_checkout_session_id')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(10);

  for (const row of paymentRows ?? []) {
    const sessionId = row.stripe_checkout_session_id as string | null;
    if (!sessionId) continue;
    try {
      consider(await stripe.checkout.sessions.retrieve(sessionId));
    } catch {
      /* session missing in Stripe (e.g. test vs live key mismatch) */
    }
  }

  if (!best && /^[0-9a-f-]{36}$/i.test(userId)) {
    try {
      const found = await stripe.checkout.sessions.search({
        query: `metadata['supabase_user_id']:'${userId}' metadata['product']:'${TIER_2_PRODUCT}' status:'complete'`,
        limit: 10,
      });
      for (const session of found.data) consider(session);
    } catch (err) {
      console.warn('[Tier2] checkout session search failed:', err);
    }
  }

  return best;
}
