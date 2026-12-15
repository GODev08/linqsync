import { supabase } from './supabase';
import { afterAuthLock } from './authUtils';
import { resolveReferrerId } from './referral';
import { PROFILE_SETUP_FAILED, setupError } from './setupError';

export type ProfileInput = {
  email: string;
  fullName: string;
  role: string;
  specialty?: string | null;
  /** Inviter's share code — saved to referred_by via lookup */
  referrerCode?: string | null;
  /** Set when referrer resolved from project invite (bypasses code lookup) */
  referredById?: string | null;
};

async function insertProfileDirect(
  authId: string,
  profile: ProfileInput,
): Promise<{ ok: true } | { ok: false; message: string }> {
  let referredBy = profile.referredById ?? null;
  if (!referredBy) {
    const resolved = await resolveReferrerId(profile.referrerCode);
    referredBy = resolved.referrerId;
  }

  const { error } = await supabase.from('users').insert({
    auth_id: authId,
    email: profile.email,
    full_name: profile.fullName,
    role: profile.role,
    specialty: profile.specialty || null,
    referred_by: referredBy,
  });

  if (error) {
    if (error.code === '23505') {
      return { ok: true };
    }
    if (error.code === '42501') {
      return {
        ok: false,
        message: setupError(
          PROFILE_SETUP_FAILED,
          `Profile insert blocked by RLS on ${supabaseProjectRef()} — apply fix_users_rls_and_register.sql and 08_security_hardening.sql`,
        ),
      };
    }
    return { ok: false, message: error.message };
  }

  return { ok: true };
}

function isMissingRpc(code: string | undefined, message: string, fn: string): boolean {
  return (
    code === 'PGRST202'
    || message.includes('schema cache')
    || new RegExp(`Could not find the function.*${fn}`, 'i').test(message)
  );
}

/** RPC payload — use referrer_code so we never overwrite the member's own referral_code column */
const profilePayload = (profile: ProfileInput) => ({
  full_name: profile.fullName,
  role: profile.role,
  specialty: profile.specialty ?? null,
  referrer_code: profile.referrerCode?.trim() || null,
  referred_by_id: profile.referredById ?? null,
});

async function insertProfileEdge(
  profile: ProfileInput,
): Promise<{ ok: true } | { ok: false; message: string; notDeployed?: boolean }> {
  const { data, error } = await supabase.functions.invoke('ensure-profile', {
    body: { ...profilePayload(profile), email: profile.email },
  });

  if (error) {
    const msg = error.message ?? 'Edge function failed';
    const ctx = String((error as { context?: unknown }).context ?? '');
    const notDeployed =
      /not found|failed to send|function.*does not exist|404|cors|preflight|network/i.test(
        `${msg} ${ctx}`,
      );
    return {
      ok: false,
      notDeployed,
      message: notDeployed
        ? setupError(PROFILE_SETUP_FAILED, 'ensure-profile edge function is not reachable (404/CORS) — deploy it')
        : msg,
    };
  }

  const payload = data as { error?: string; userId?: string } | null;
  if (payload?.error) {
    return { ok: false, message: payload.error };
  }
  if (payload?.userId) {
    return { ok: true };
  }

  return { ok: false, message: 'Profile setup failed' };
}

async function insertProfileRpc(
  profile: ProfileInput,
): Promise<{ ok: true } | { ok: false; message: string; missing?: boolean }> {
  const { data: userId, error: rpcError } = await supabase.rpc('register_user', {
    profile: profilePayload(profile),
  });

  if (!rpcError && userId != null) {
    return { ok: true };
  }

  if (rpcError && !isMissingRpc(rpcError.code, rpcError.message, 'register_user')) {
    return { ok: false, message: rpcError.message };
  }

  const { data: legacyId, error: legacyError } = await supabase.rpc('complete_my_profile', {
    profile: profilePayload(profile),
  });

  if (!legacyError && legacyId != null) {
    return { ok: true };
  }

  if (legacyError && !isMissingRpc(legacyError.code, legacyError.message, 'complete_my_profile')) {
    return { ok: false, message: legacyError.message };
  }

  return {
    ok: false,
    message: 'register_user',
    missing: true,
  };
}

export async function ensureUserProfile(
  authId: string,
  profile: ProfileInput,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const loadProfile = async () =>
    supabase.from('users').select('id').eq('auth_id', authId).maybeSingle();

  let { data: row, error } = await afterAuthLock(loadProfile);

  if (error) {
    return { ok: false, message: error.message };
  }

  if (row) {
    return { ok: true };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    return {
      ok: false,
      message:
        'Account created. Confirm your email, then sign in.',
    };
  }

  await new Promise((r) => setTimeout(r, 300));

  const rpc = await insertProfileRpc(profile);
  if (rpc.ok) {
    ({ data: row, error } = await loadProfile());
    if (!error && row) return { ok: true };
  }

  const edge = await insertProfileEdge(profile);
  if (edge.ok) {
    ({ data: row, error } = await loadProfile());
    if (!error && row) return { ok: true };
  }

  const direct = await insertProfileDirect(authId, profile);
  if (direct.ok) {
    ({ data: row, error } = await loadProfile());
    if (!error && row) return { ok: true };
  }

  if (!direct.ok) {
    if (!edge.ok && edge.notDeployed && !rpc.ok && rpc.missing) {
      return {
        ok: false,
        message: setupError(
          PROFILE_SETUP_FAILED,
          `No profile path works on ${supabaseProjectRef()}: register_user is missing and ensure-profile is not deployed`,
        ),
      };
    }
    return { ok: false, message: direct.message };
  }

  if (!rpc.ok) {
    if (rpc.missing) {
      return {
        ok: false,
        message: setupError(
          PROFILE_SETUP_FAILED,
          `register_user is missing on ${supabaseProjectRef()} — run fix_users_rls_and_register.sql`,
        ),
      };
    }
    return { ok: false, message: rpc.message };
  }

  return {
    ok: false,
    message: 'Profile was created but could not be loaded. Try signing in again.',
  };
}

function supabaseProjectRef(): string {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!url) return 'the Supabase project';
  try {
    return new URL(url).hostname.split('.')[0] ?? url;
  } catch {
    return url;
  }
}
