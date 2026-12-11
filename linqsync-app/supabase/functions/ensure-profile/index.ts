/// <reference path="../deno.d.ts" />
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type ProfileBody = {
  full_name?: string;
  role?: string;
  specialty?: string | null;
  /** Inviter's share code (maps to referred_by) */
  referrer_code?: string | null;
  /** @deprecated use referrer_code */
  referral_code?: string | null;
  email?: string;
};

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return json({ error: 'Not authenticated' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    const user = authData.user;
    if (authError || !user) {
      return json({ error: 'Not authenticated' }, 401);
    }

    const profile = (await req.json().catch(() => ({}))) as ProfileBody;
    const admin = createClient(supabaseUrl, serviceKey);

    const { data: existing } = await admin
      .from('users')
      .select('id, referral_code')
      .eq('auth_id', user.id)
      .maybeSingle();

    if (existing) {
      return json({ userId: existing.id, referralCode: existing.referral_code });
    }

    let referredBy: string | null = null;
    const referral = (profile.referrer_code ?? profile.referral_code)?.trim();
    if (referral) {
      const { data: referrer } = await admin
        .from('users')
        .select('id')
        .eq('referral_code', referral)
        .maybeSingle();
      referredBy = referrer?.id ?? null;
    }

    const email = user.email ?? profile.email;
    if (!email) {
      return json({ error: 'Auth user has no email' }, 400);
    }

    const meta = user.user_metadata as Record<string, string | undefined> | undefined;
    const fullName =
      profile.full_name?.trim()
      || meta?.full_name?.trim()
      || email.split('@')[0]
      || 'User';
    const role = profile.role?.trim() || meta?.role?.trim() || 'other';

    const { data: inserted, error: insertError } = await admin
      .from('users')
      .insert({
        auth_id: user.id,
        email,
        full_name: fullName,
        role,
        specialty: profile.specialty ?? null,
        referred_by: referredBy,
      })
      .select('id, referral_code')
      .single();

    if (insertError) {
      if (insertError.code === '23505') {
        const { data: row } = await admin
          .from('users')
          .select('id, referral_code')
          .eq('auth_id', user.id)
          .maybeSingle();
        if (row) {
          return json({ userId: row.id, referralCode: row.referral_code });
        }
      }
      return json({ error: insertError.message }, 400);
    }

    return json({ userId: inserted.id, referralCode: inserted.referral_code });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Profile setup failed';
    return json({ error: message }, 500);
  }
});

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
