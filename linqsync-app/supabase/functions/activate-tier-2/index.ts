/// <reference path="../deno.d.ts" />
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import Stripe from 'https://esm.sh/stripe@14?target=deno';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ensureStripeCustomer, createCheckoutSessionWithCustomerRetry } from '../_shared/stripeBilling.ts';
import { resolveAppOrigin, safeReturnPath } from '../_shared/appOrigin.ts';
import { TIER_2_PRODUCT } from '../_shared/tier2Stripe.ts';
import { createCheckoutSession } from '../_shared/stripeCheckout.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, { apiVersion: '2023-10-16' });

const TIER_2_CENTS = Number(Deno.env.get('TIER_2_PRICE_CENTS') ?? '25000');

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

    // email in the body is ignored: the Stripe customer always uses the
    // signed-in account's email. userId is optional and must be the caller.
    const payload = (await req.json().catch(() => ({}))) as {
      userId?: string;
      returnOrigin?: string;
      returnPath?: string;
    };

    const appUrl = resolveAppOrigin(payload.returnOrigin);
    const returnBase = safeReturnPath(payload.returnPath, '/billing');

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) {
      return json({ error: 'Not authenticated' }, 401);
    }
    const email = authData.user.email?.trim();
    if (!email) {
      return json({ error: 'Your account has no email address' }, 400);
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
    if (payload.userId && payload.userId !== profile.id) {
      return json({ error: 'You can only start checkout for your own account' }, 403);
    }
    const userId = profile.id as string;

    if (
      profile.membership_tier === 'tier_2'
      && (!profile.tier_2_expires_at || new Date(profile.tier_2_expires_at) > new Date())
    ) {
      return json({ error: 'You already have active commission access.' }, 400);
    }

    const { data: billingRow } = await admin
      .from('subscriptions')
      .select('stripe_customer_id')
      .eq('user_id', userId)
      .maybeSingle();

    const customerId = await ensureStripeCustomer(
      stripe,
      admin,
      userId,
      email,
      billingRow?.stripe_customer_id,
    );

    const { session } = await createCheckoutSessionWithCustomerRetry(
      stripe,
      admin,
      userId,
      email,
      customerId,
      (resolvedCustomerId) =>
        createCheckoutSession(stripe, {
          mode: 'payment',
          customer: resolvedCustomerId,
          line_items: [
            {
              price_data: {
                currency: 'usd',
                unit_amount: TIER_2_CENTS,
                product_data: {
                  name: 'LinqSync Tier 2 — Annual Commission Access',
                  description: 'One-time annual service agreement for commission participation',
                },
              },
              quantity: 1,
            },
          ],
          success_url: `${appUrl}${returnBase}?tier2=success&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${appUrl}${returnBase}?tier2=canceled`,
          metadata: {
            supabase_user_id: userId,
            product: TIER_2_PRODUCT,
          },
        }),
    );

    await admin.from('tier_2_payments').insert({
      user_id: userId,
      stripe_checkout_session_id: session.id,
      amount_cents: TIER_2_CENTS,
      status: 'pending',
    });

    return json({ url: session.url, sessionId: session.id });
  } catch (err) {
    console.error('[activate-tier-2]', err);
    return json({ error: (err as Error).message }, 500);
  }
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
