import { supabase } from './supabase';
import { clearReferrerCode, readReferrerCode } from './referralStorage';
import { PROFILE_SETUP_FAILED, setupError } from './setupError';

/** Create public.users row from auth session if missing (service role via ensure-profile). */
export async function ensureProfileIfMissing(): Promise<{ ok: boolean; error?: string }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) {
    return { ok: false, error: 'Not signed in' };
  }

  const { data: existing } = await supabase
    .from('users')
    .select('id')
    .eq('auth_id', session.user.id)
    .maybeSingle();

  if (existing?.id) {
    clearReferrerCode();
    return { ok: true };
  }

  const meta = session.user.user_metadata as Record<string, string | undefined> | undefined;
  // Referral attribution: the code saved at signup (account metadata survives
  // email confirmation on another device), else the ?ref= kept in this tab.
  const referrerCode = meta?.referrer_code?.trim() || meta?.referral_code?.trim() || readReferrerCode();
  const { data, error } = await supabase.functions.invoke('ensure-profile', {
    body: {
      email: session.user.email,
      full_name: meta?.full_name,
      role: meta?.role,
      specialty: meta?.specialty ?? null,
      referrer_code: referrerCode ?? null,
    },
  });

  if (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: /not found|failed to send/i.test(msg)
        ? setupError(PROFILE_SETUP_FAILED, 'ensure-profile edge function is not reachable — deploy it')
        : msg,
    };
  }

  const payload = data as { error?: string; userId?: string } | null;
  if (payload?.error) {
    return { ok: false, error: payload.error };
  }
  if (payload?.userId) {
    clearReferrerCode();
    return { ok: true };
  }

  return { ok: false, error: 'Could not create profile' };
}
