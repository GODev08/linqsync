import type Stripe from 'https://esm.sh/stripe@14?target=deno';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { decideTier2Activation, isActivatableCheckout, resolvePaidAtMs } from './tier2Stripe.ts';

export type Tier2ActivationResult =
  | { ok: true; applied: boolean; expiresAt?: string; reason?: 'already_applied' }
  | { ok: false; code: 'not_tier2_checkout' | 'expired' | 'other_user' | 'db_error'; error: string; expiresAt?: string };

/**
 * Apply ONE paid Tier 2 checkout session to ONE user, at most once.
 * Shared by confirm-tier-2, sync-tier-2 and stripe-webhook (service-role client).
 */
export async function activateTier2Member(
  admin: SupabaseClient,
  stripe: Stripe,
  userId: string,
  session: Stripe.Checkout.Session,
): Promise<Tier2ActivationResult> {
  if (!isActivatableCheckout(session, userId)) {
    return { ok: false, code: 'not_tier2_checkout', error: 'Not a paid Tier 2 checkout for this account.' };
  }

  const { data: recordedRow, error: readErr } = await admin
    .from('tier_2_payments')
    .select('user_id, status')
    .eq('stripe_checkout_session_id', session.id)
    .maybeSingle();
  if (readErr) {
    return { ok: false, code: 'db_error', error: readErr.message };
  }

  const decision = decideTier2Activation({
    userId,
    paidAtMs: await resolvePaidAtMs(stripe, session),
    nowMs: Date.now(),
    recorded: recordedRow ? { userId: recordedRow.user_id as string, status: recordedRow.status as string } : null,
  });

  if (decision.action === 'skip') {
    const expiresAt = decision.expiresAt?.toISOString();
    if (decision.reason === 'already_applied') {
      return { ok: true, applied: false, reason: 'already_applied', expiresAt };
    }
    if (decision.reason === 'expired') {
      return { ok: false, code: 'expired', error: `This Tier 2 payment expired on ${expiresAt}.`, expiresAt };
    }
    return { ok: false, code: 'other_user', error: 'Checkout session belongs to another account.' };
  }

  // Never shorten an existing, later expiry (e.g. a delayed webhook for an older payment).
  const { data: current } = await admin
    .from('users')
    .select('membership_tier, tier_2_expires_at')
    .eq('id', userId)
    .maybeSingle();
  const currentExpiry =
    current?.membership_tier === 'tier_2' && current.tier_2_expires_at
      ? new Date(current.tier_2_expires_at as string)
      : null;
  const expiresAt =
    currentExpiry && currentExpiry > decision.expiresAt ? currentExpiry : decision.expiresAt;

  const { error: userErr } = await admin
    .from('users')
    .update({
      membership_tier: 'tier_2',
      tier_2_activated_at: decision.activatedAt.toISOString(),
      tier_2_expires_at: expiresAt.toISOString(),
    })
    .eq('id', userId);
  if (userErr) {
    console.error('[Tier2] users update failed:', userErr);
    return { ok: false, code: 'db_error', error: userErr.message };
  }

  const paymentIntentId =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id ?? null;

  // Mark the session as used. Upsert so a webhook that arrives before the
  // pending row (or without one) still records it.
  const { error: paymentErr } = await admin
    .from('tier_2_payments')
    .upsert(
      {
        user_id: userId,
        stripe_checkout_session_id: session.id,
        stripe_payment_intent_id: paymentIntentId,
        amount_cents: session.amount_total ?? 0,
        currency: session.currency ?? 'usd',
        status: 'paid',
        paid_at: decision.activatedAt.toISOString(),
        expires_at: decision.expiresAt.toISOString(),
      },
      { onConflict: 'stripe_checkout_session_id' },
    );
  if (paymentErr) {
    console.error('[Tier2] tier_2_payments upsert failed:', paymentErr);
    return { ok: false, code: 'db_error', error: paymentErr.message };
  }

  const { error: notifyErr } = await admin.from('notifications').insert({
    user_id: userId,
    type: 'billing',
    title: 'Commission access activated',
    body:
      'Your Tier 2 annual service agreement is active. You can now attach commissions and earn referral fees.',
    link: '/billing',
  });
  if (notifyErr) console.warn('[Tier2] notification insert failed:', notifyErr.message);

  console.log(`[Tier2] Activated user ${userId} until ${expiresAt.toISOString()} (session ${session.id})`);
  return { ok: true, applied: true, expiresAt: expiresAt.toISOString() };
}
