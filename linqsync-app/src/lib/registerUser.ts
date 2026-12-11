import { supabase } from './supabase';
import { afterAuthLock } from './authUtils';
import { ensureUserProfile } from './completeProfile';

export type RegisterProfileInput = {
  email: string;
  fullName: string;
  role: string;
  specialty?: string | null;
  /** Inviter's share code (optional) — saved to referred_by */
  referrerCode?: string | null;
  referredById?: string | null;
};

async function findUserByAuthId(authId: string) {
  return afterAuthLock(async () =>
    supabase
      .from('users')
      .select('id, referral_code')
      .eq('auth_id', authId)
      .maybeSingle(),
  );
}

/**
 * Creates row in public.users via register_user() (bypasses RLS).
 * Requires fix_users_rls_and_register.sql in Supabase.
 */
export async function registerUserInDatabase(
  authId: string,
  profile: RegisterProfileInput,
): Promise<
  | { ok: true; userId: string; referralCode: string }
  | { ok: false; message: string }
> {
  const existing = await findUserByAuthId(authId);
  if (existing.error) {
    return { ok: false, message: existing.error.message };
  }
  if (existing.data) {
    return {
      ok: true,
      userId: existing.data.id,
      referralCode: existing.data.referral_code,
    };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    return {
      ok: false,
      message:
        'Account saved in Authentication only. In Supabase: Authentication → Email → turn OFF "Confirm email", then sign up again.',
    };
  }

  const ensured = await ensureUserProfile(authId, profile);
  if (ensured.ok === false) {
    return { ok: false, message: ensured.message };
  }

  const final = await findUserByAuthId(authId);
  if (final.data) {
    return {
      ok: true,
      userId: final.data.id,
      referralCode: final.data.referral_code,
    };
  }

  return {
    ok: false,
    message: 'Profile was created but could not be loaded. Try signing in again.',
  };
}
