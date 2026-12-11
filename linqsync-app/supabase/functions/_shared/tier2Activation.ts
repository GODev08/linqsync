import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export async function activateTier2Member(
  supabase: SupabaseClient,
  params: {
    userId: string;
    sessionId: string;
    paymentIntentId: string | null;
  },
): Promise<{ ok: boolean; error?: string }> {
  const { userId, sessionId, paymentIntentId } = params;
  const now = new Date();
  const expires = new Date(now);
  expires.setFullYear(expires.getFullYear() + 1);

  const { error: userErr } = await supabase
    .from('users')
    .update({
      membership_tier: 'tier_2',
      tier_2_activated_at: now.toISOString(),
      tier_2_expires_at: expires.toISOString(),
    })
    .eq('id', userId);

  if (userErr) {
    console.error('[Tier2] users update failed:', userErr);
    return { ok: false, error: userErr.message };
  }

  const { error: paymentErr } = await supabase
    .from('tier_2_payments')
    .update({
      status: 'paid',
      paid_at: now.toISOString(),
      expires_at: expires.toISOString(),
      stripe_payment_intent_id: paymentIntentId,
    })
    .eq('stripe_checkout_session_id', sessionId);

  if (paymentErr) {
    console.warn('[Tier2] tier_2_payments update failed:', paymentErr.message);
  }

  const { error: notifyErr } = await supabase.from('notifications').insert({
    user_id: userId,
    type: 'billing',
    title: 'Commission access activated',
    body:
      'Your Tier 2 annual service agreement is active. You can now attach commissions and earn referral fees.',
    link: '/billing',
  });

  if (notifyErr) {
    console.warn('[Tier2] notification insert failed:', notifyErr.message);
  }

  console.log(`[Tier2] Activated user ${userId} until ${expires.toISOString()}`);
  return { ok: true };
}
