/// <reference path="../deno.d.ts" />
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import Stripe from 'https://esm.sh/stripe@14?target=deno';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { syncFromCheckoutSession } from '../_shared/stripeBilling.ts';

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

    const { sessionId } = (await req.json()) as { sessionId?: string };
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
      .select('id')
      .eq('auth_id', authData.user.id)
      .maybeSingle();

    if (!profile) {
      return json({ error: 'User profile not found' }, 404);
    }

    const result = await syncFromCheckoutSession(
      admin,
      stripe,
      profile.id,
      sessionId.trim(),
    );

    if (!result.handled) {
      return json({ error: 'Not a card setup checkout session' }, 400);
    }

    if (result.forbidden) {
      return json({ error: result.error, hasPaymentMethod: false }, 403);
    }

    if (result.error && !result.hasPaymentMethod) {
      return json({ error: result.error, hasPaymentMethod: false }, 500);
    }

    return json({
      hasPaymentMethod: result.hasPaymentMethod,
      alreadyHasCard: result.hasPaymentMethod,
    });
  } catch (err) {
    console.error('[confirm-setup-session]', err);
    return json({ error: (err as Error).message }, 500);
  }
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
