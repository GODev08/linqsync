// Unit tests for the security-critical edge-function logic (no network, no Stripe).
//   deno test --allow-env supabase/functions/tests/
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { decideTier2Activation, isActivatableCheckout, TIER_2_PRODUCT } from '../_shared/tier2Stripe.ts';
import { resolveAppOrigin, safeReturnPath } from '../_shared/appOrigin.ts';
import { createCheckoutSession } from '../_shared/stripeCheckout.ts';
import { parseShareTag } from '../_shared/shareTag.ts';
import { isDefiniteDecline, planClaimPayment } from '../_shared/claimPayment.ts';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const DAY = 24 * 60 * 60 * 1000;

const paidTier2 = {
  mode: 'payment',
  payment_status: 'paid',
  metadata: { product: TIER_2_PRODUCT, supabase_user_id: USER },
};

Deno.test('F2: a paid Tier 2 checkout for this user activates', () => {
  assert(isActivatableCheckout(paidTier2, USER));
});

Deno.test('F2: a free card-setup checkout never activates Tier 2', () => {
  const setup = {
    mode: 'setup',
    payment_status: 'no_payment_required',
    metadata: { product: 'card_on_file', supabase_user_id: USER },
  };
  assertEquals(isActivatableCheckout(setup, USER), false);
  // even if someone tagged it as Tier 2
  assertEquals(isActivatableCheckout({ ...setup, metadata: { ...paidTier2.metadata } }, USER), false);
});

Deno.test('F2: unpaid, discounted-to-zero, subscription or other-user sessions never activate', () => {
  assertEquals(isActivatableCheckout({ ...paidTier2, payment_status: 'unpaid' }, USER), false);
  assertEquals(isActivatableCheckout({ ...paidTier2, payment_status: 'no_payment_required' }, USER), false);
  assertEquals(isActivatableCheckout({ ...paidTier2, mode: 'subscription' }, USER), false);
  assertEquals(isActivatableCheckout(paidTier2, OTHER), false);
  assertEquals(isActivatableCheckout({ ...paidTier2, metadata: { supabase_user_id: USER } }, USER), false);
  assertEquals(isActivatableCheckout({ ...paidTier2, metadata: null }, USER), false);
});

Deno.test('F3: access runs one year from the paid time, not from now', () => {
  const paidAt = Date.UTC(2026, 0, 10);
  const d = decideTier2Activation({ userId: USER, paidAtMs: paidAt, nowMs: paidAt + 30 * DAY, recorded: null });
  assertEquals(d.action, 'activate');
  if (d.action === 'activate') {
    assertEquals(d.activatedAt.getTime(), paidAt);
    assertEquals(d.expiresAt.getTime(), paidAt + 365 * DAY);
  }
});

Deno.test('F3: re-syncing an old payment after it expired does not renew', () => {
  const paidAt = Date.UTC(2025, 0, 10);
  const now = paidAt + 400 * DAY;
  assertEquals(decideTier2Activation({ userId: USER, paidAtMs: paidAt, nowMs: now, recorded: null }).action, 'skip');
  const used = decideTier2Activation({ userId: USER, paidAtMs: paidAt, nowMs: now, recorded: { userId: USER, status: 'paid' } });
  assertEquals(used.action === 'skip' && used.reason, 'expired');
});

Deno.test('F3: a session already applied is never applied twice', () => {
  const paidAt = Date.now() - 10 * DAY;
  const d = decideTier2Activation({ userId: USER, paidAtMs: paidAt, nowMs: Date.now(), recorded: { userId: USER, status: 'paid' } });
  assertEquals(d.action === 'skip' && d.reason, 'already_applied');
});

Deno.test('F3: a session recorded for another user is refused', () => {
  const d = decideTier2Activation({ userId: USER, paidAtMs: Date.now(), nowMs: Date.now(), recorded: { userId: OTHER, status: 'pending' } });
  assertEquals(d.action === 'skip' && d.reason, 'other_user');
});

Deno.test('Redirects: only APP_URL or ALLOWED_ORIGINS are used as checkout return origins', () => {
  Deno.env.set('APP_URL', 'https://linqsync-app.vercel.app/');
  Deno.env.set('ALLOWED_ORIGINS', 'https://linqsync-app.vercel.app, http://localhost:5173');
  assertEquals(resolveAppOrigin('http://localhost:5173'), 'http://localhost:5173');
  assertEquals(resolveAppOrigin('https://linqsync-app.vercel.app/some/path'), 'https://linqsync-app.vercel.app');
  assertEquals(resolveAppOrigin('https://evil.example'), 'https://linqsync-app.vercel.app');
  assertEquals(resolveAppOrigin('https://linqsync-app.vercel.app.evil.example'), 'https://linqsync-app.vercel.app');
  assertEquals(resolveAppOrigin('javascript:alert(1)'), 'https://linqsync-app.vercel.app');
  assertEquals(resolveAppOrigin(undefined), 'https://linqsync-app.vercel.app');
});

Deno.test('Redirects: return paths stay inside the app', () => {
  assertEquals(safeReturnPath('/billing', '/billing'), '/billing');
  assertEquals(safeReturnPath('/projects/new/', '/billing'), '/projects/new');
  assertEquals(safeReturnPath('//evil.example', '/billing'), '/billing');
  assertEquals(safeReturnPath('https://evil.example', '/billing'), '/billing');
  assertEquals(safeReturnPath('/billing?next=https://evil.example', '/billing'), '/billing');
  assertEquals(safeReturnPath(undefined, '/billing'), '/billing');
});

Deno.test('Share links: only a well-formed tag is accepted from the URL', () => {
  assertEquals(parseShareTag('0a1b2c3d4e'), '0a1b2c3d4e');
  for (const bad of ['', '0a1b2c3d4', '0A1B2C3D4E', "0a1b2c3d4e' or 1=1", ' 0a1b2c3d4e', null, undefined, 5, ['0a1b2c3d4e']]) {
    assertEquals(parseShareTag(bad), null);
  }
});

const intent = (id: string, status: string, claim = 'c1') => ({ id, status, metadata: { claim_id: claim } });

Deno.test('F5: a claim Stripe already collected is never charged again', () => {
  const plan = planClaimPayment([intent('pi_1', 'requires_payment_method'), intent('pi_2', 'succeeded')], 'c1');
  assertEquals(plan, { action: 'already_paid', intent: intent('pi_2', 'succeeded') });
});

Deno.test('F5: a payment still processing blocks a new charge', () => {
  assertEquals(planClaimPayment([intent('pi_1', 'processing')], 'c1'), { action: 'wait' });
});

Deno.test('F5: only this claim counts, and a decline starts a new attempt', () => {
  assertEquals(planClaimPayment([intent('pi_1', 'succeeded', 'other')], 'c1'), { action: 'charge', attempt: 1 });
  assertEquals(planClaimPayment([intent('pi_1', 'requires_payment_method')], 'c1'), { action: 'charge', attempt: 2 });
});

Deno.test('F5: a lost reply from Stripe is not treated as a decline', () => {
  assertEquals(isDefiniteDecline({ type: 'StripeCardError' }), true);
  assertEquals(isDefiniteDecline({ type: 'StripeConnectionError' }), false);
  assertEquals(isDefiniteDecline(new Error('network')), false);
});

// Fake Stripe client that records every checkout.sessions.create call.
function fakeStripe(failWith?: (params: Record<string, unknown>) => unknown) {
  const calls: Record<string, unknown>[] = [];
  const stripe = {
    checkout: {
      sessions: {
        create: (params: Record<string, unknown>) => {
          calls.push(params);
          const err = failWith?.(params);
          return err ? Promise.reject(err) : Promise.resolve({ id: 'cs_test_1', url: 'https://checkout.stripe.com/x' });
        },
      },
    },
  };
  return { stripe, calls };
}

Deno.test('Checkout: every session opts out of Managed Payments (setup mode needs it)', async () => {
  const { stripe, calls } = fakeStripe();
  const session = await createCheckoutSession(stripe, { mode: 'setup', payment_method_types: ['card'] });
  assertEquals(session.id, 'cs_test_1');
  assertEquals(calls.length, 1);
  assertEquals(calls[0], { mode: 'setup', payment_method_types: ['card'], managed_payments: { enabled: false } });
});

Deno.test('Checkout: accounts without Managed Payments get the plain request', async () => {
  const { stripe, calls } = fakeStripe((p) =>
    'managed_payments' in p ? { code: 'parameter_unknown', param: 'managed_payments' } : undefined);
  const session = await createCheckoutSession(stripe, { mode: 'payment' });
  assertEquals(session.id, 'cs_test_1');
  assertEquals(calls.length, 2);
  assertEquals(calls[1], { mode: 'payment' });
});

Deno.test('Checkout: other Stripe errors are not retried', async () => {
  const { stripe, calls } = fakeStripe(() => ({ code: 'resource_missing', param: 'customer' }));
  let threw = false;
  try {
    await createCheckoutSession(stripe, { mode: 'payment', customer: 'cus_gone' });
  } catch (err) {
    threw = (err as { code?: string }).code === 'resource_missing';
  }
  assert(threw);
  assertEquals(calls.length, 1);
});
