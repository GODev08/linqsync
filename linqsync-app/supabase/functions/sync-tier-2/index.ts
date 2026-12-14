/// <reference path="../deno.d.ts" />
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import Stripe from 'https://esm.sh/stripe@14?target=deno';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { activateTier2Member } from '../_shared/tier2Activation.ts';
import { findActivatableCheckoutSession, isActivatableCheckout } from '../_shared/tier2Stripe.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, { apiVersion: '2023-10-16' });

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return json({ error: 'Not authenticated' }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) {
      return json({ error: 'Not authenticated' }, 401);
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const body = (await req.json().catch(() => ({}))) as { sessionId?: string };

    const { data: profile } = await admin
      .from('users')
      .select('id, membership_tier, tier_2_expires_at')
      .eq('auth_id', authData.user.id)
      .maybeSingle();

    if (!profile) {
      return json({ error: 'User profile not found' }, 404);
    }

    if (
      profile.membership_tier === 'tier_2'
      && profile.tier_2_expires_at
      && new Date(profile.tier_2_expires_at) > new Date()
    ) {
      return json({ activated: true, alreadyActive: true });
    }

    // 1) Session id from the checkout return URL, if it is a valid Tier 2 checkout.
    let session: Stripe.Checkout.Session | null = null;
    const sessionIdHint = body.sessionId?.trim();
    if (sessionIdHint) {
      try {
        const hinted = await stripe.checkout.sessions.retrieve(sessionIdHint);
        if (isActivatableCheckout(hinted, profile.id)) session = hinted;
      } catch (err) {
        console.warn('[sync-tier-2] sessionId hint failed:', err);
      }
    }

    // 2) Otherwise the newest Tier 2 checkout our server created for this user.
    if (!session) {
      session = await findActivatableCheckoutSession(stripe, admin, profile.id);
    }

    if (!session) {
      const stripeMode = (Deno.env.get('STRIPE_SECRET_KEY') ?? '').includes('_test_') ? 'test' : 'live';
      return json(
        {
          error: 'No completed Tier 2 payment found in Stripe for this account.',
          hint:
            `No paid Tier 2 checkout matched (${stripeMode} mode). Use "Activate Commission Access" for the $250 Tier 2 checkout, `
            + 'or confirm Supabase STRIPE_SECRET_KEY matches the Stripe mode you paid in (test vs live).',
        },
        404,
      );
    }

    const result = await activateTier2Member(admin, stripe, profile.id, session);

    if (result.ok) {
      return json({ activated: true, sessionId: session.id, expiresAt: result.expiresAt });
    }
    if (result.code === 'expired') {
      // An old payment is never renewed by re-syncing it.
      return json(
        { error: 'Your Tier 2 access has expired. Renew to continue earning commissions.', expired: true, expiresAt: result.expiresAt },
        410,
      );
    }
    return json({ error: result.error }, result.code === 'other_user' ? 403 : 500);
  } catch (err) {
    console.error('[sync-tier-2]', err);
    return json({ error: (err as Error).message }, 500);
  }
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
