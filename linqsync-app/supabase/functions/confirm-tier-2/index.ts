/// <reference path="../deno.d.ts" />
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import Stripe from 'https://esm.sh/stripe@14?target=deno';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { activateTier2Member } from '../_shared/tier2Activation.ts';
import { isActivatableCheckout } from '../_shared/tier2Stripe.ts';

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

    const { sessionId } = (await req.json().catch(() => ({}))) as { sessionId?: string };
    if (!sessionId?.trim()) {
      return json({ error: 'sessionId is required' }, 400);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) {
      return json({ error: 'Not authenticated' }, 401);
    }

    const admin = createClient(supabaseUrl, serviceKey);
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

    const session = await stripe.checkout.sessions.retrieve(sessionId.trim());

    if (session.metadata?.supabase_user_id && session.metadata.supabase_user_id !== profile.id) {
      return json({ error: 'Checkout session does not belong to this account' }, 403);
    }
    if (session.payment_status !== 'paid') {
      return json({ error: 'Payment not completed yet', paymentStatus: session.payment_status }, 402);
    }
    if (!isActivatableCheckout(session, profile.id)) {
      return json({ error: 'Not a Tier 2 commission-access checkout session' }, 400);
    }

    const result = await activateTier2Member(admin, stripe, profile.id, session);

    if (result.ok) {
      return json({ activated: true, alreadyApplied: !result.applied, expiresAt: result.expiresAt });
    }
    if (result.code === 'expired') {
      return json({ error: result.error, expired: true, expiresAt: result.expiresAt }, 410);
    }
    if (result.code === 'other_user') {
      return json({ error: result.error }, 403);
    }
    return json({ error: result.error }, result.code === 'not_tier2_checkout' ? 400 : 500);
  } catch (err) {
    console.error('[confirm-tier-2]', err);
    return json({ error: (err as Error).message }, 500);
  }
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
