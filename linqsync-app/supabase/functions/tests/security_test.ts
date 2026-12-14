// Unit tests for the security-critical edge-function logic (no network, no Stripe).
//   deno test --allow-env supabase/functions/tests/
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { decideTier2Activation, isActivatableCheckout, TIER_2_PRODUCT } from '../_shared/tier2Stripe.ts';
import { resolveAppOrigin, safeReturnPath } from '../_shared/appOrigin.ts';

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
