// @ts-nocheck
import Stripe from 'https://esm.sh/stripe@14?target=deno';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { isValidConnectCountry } from '../_shared/international.ts';
import { createConnectOnboardingLink, ensureConnectAccount } from '../_shared/stripeConnect.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const APP_URL = Deno.env.get('APP_URL') ?? 'http://localhost:5173';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

  try {
    const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
    if (!stripeKey) return json({ error: 'STRIPE_SECRET_KEY not set' }, 500);

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Unauthorized' }, 401);

    let country = 'US';
    try {
      const body = await req.json();
      if (body?.country && typeof body.country === 'string') {
        country = body.country.trim().toUpperCase();
      }
    } catch {
      /* default country */
    }

    if (!isValidConnectCountry(country)) {
      return json({ error: 'Invalid country code. Use ISO 3166-1 alpha-2 (e.g. US, GB, CA).' }, 400);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const supabaseAuth = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: authUser }, error: authError } = await supabaseAuth.auth.getUser();
    if (authError || !authUser) return json({ error: 'Unauthorized' }, 401);

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: profile, error: profileError } = await admin
      .from('users')
      .select('id, email, stripe_connect_account_id')
      .eq('auth_id', authUser.id)
      .maybeSingle();

    if (profileError || !profile) {
      return json({ error: 'User profile not found' }, 404);
    }

    const stripe = new Stripe(stripeKey, { apiVersion: '2023-10-16' });
    const accountId = await ensureConnectAccount(stripe, admin, profile, country);
    const url = await createConnectOnboardingLink(stripe, accountId, APP_URL);

    return json({
      url,
      accountId,
      country,
    });
  } catch (err) {
    console.error('[create-connect-onboarding]', err);
    return json({ error: (err as Error).message }, 500);
  }
});
