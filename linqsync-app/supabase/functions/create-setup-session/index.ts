/// <reference path="../deno.d.ts" />
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import Stripe from 'https://esm.sh/stripe@14?target=deno';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  createCheckoutSessionWithCustomerRetry,
  loadUserBillingRow,
  syncCardOnFileFromStripe,
} from '../_shared/stripeBilling.ts';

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

    const payload = (await req.json()) as {
      userId?: string;
      email?: string;
      returnOrigin?: string;
      syncOnly?: boolean;
    };
    const userId = payload.userId?.trim();
    const email = payload.email?.trim();
    if (!userId || !email) {
      return json({ error: 'userId and email are required' }, 400);
    }

    const clientOrigin = payload.returnOrigin?.trim();
    const appUrl = (clientOrigin || Deno.env.get('APP_URL') || 'http://localhost:5173').replace(
      /\/$/,
      '',
    );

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
      .select('id, email')
      .eq('id', userId)
      .eq('auth_id', authData.user.id)
      .maybeSingle();

    if (!profile) {
      return json({ error: 'User profile not found' }, 404);
    }

    const billing = await loadUserBillingRow(admin, authData.user.id);
    if (!billing) {
      return json({ error: 'User profile not found' }, 404);
    }

    const synced = await syncCardOnFileFromStripe(
      admin,
      stripe,
      userId,
      email,
      billing.stripe_customer_id,
    );

    if (synced.hasPaymentMethod || payload.syncOnly) {
      return json({
        alreadyHasCard: synced.hasPaymentMethod,
        hasPaymentMethod: synced.hasPaymentMethod,
      });
    }

    const { session } = await createCheckoutSessionWithCustomerRetry(
      stripe,
      admin,
      userId,
      email,
      synced.stripeCustomerId,
      (resolvedCustomerId) =>
        stripe.checkout.sessions.create({
          mode: 'setup',
          customer: resolvedCustomerId,
          payment_method_types: ['card'],
          success_url: `${appUrl}/projects/new?card=success&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${appUrl}/projects/new?card=canceled`,
          metadata: {
            supabase_user_id: userId,
            product: 'card_on_file',
          },
        }),
    );

    return json({ url: session.url, sessionId: session.id });
  } catch (err) {
    console.error('[create-setup-session]', err);
    return json({ error: (err as Error).message }, 500);
  }
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
