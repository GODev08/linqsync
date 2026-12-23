import { supabase } from './supabase';

export type SignupReferrerSource = 'referral_code' | 'project_invite' | null;

export type SignupReferrerResult = {
  referrerId: string | null;
  referralCodeForRegister: string | null;
  source: SignupReferrerSource;
  invalidCode?: boolean;
};

type RpcReferrerPayload = {
  referrer_id?: string | null;
  referral_code?: string | null;
  source?: string | null;
  invalid_code?: boolean;
};

/** Code entered at signup — must match another member's users.referral_code */
export async function resolveReferrerId(
  referrerCode: string | null | undefined,
): Promise<{ referrerId: string | null; invalid?: boolean }> {
  const code = referrerCode?.trim();
  if (!code) return { referrerId: null };

  const { data, error } = await supabase.rpc('resolve_signup_referrer', {
    p_referrer_code: code,
    p_signup_email: null,
  });
  const referrerId = (data as RpcReferrerPayload | null)?.referrer_id ?? null;

  if (error || !referrerId) {
    return { referrerId: null, invalid: true };
  }

  return { referrerId };
}

/**
 * Resolves who referred this signup:
 * 1) Optional share code (?ref= or profile field)
 * 2) Else pending project invite to the same email
 */
function looksLikeEmail(value: string): boolean {
  return value.includes('@');
}

function mapRpcRow(row: RpcReferrerPayload, code: string | null): SignupReferrerResult {
  return {
    referrerId: row.referrer_id ?? null,
    referralCodeForRegister: row.referral_code ?? code,
    source: (row.source as SignupReferrerSource) ?? null,
    invalidCode: row.invalid_code === true,
  };
}

export async function resolveSignupReferrer(params: {
  referrerCode?: string | null;
  signupEmail?: string | null;
}): Promise<SignupReferrerResult> {
  let code = params.referrerCode?.trim() || null;
  const email = params.signupEmail?.trim().toLowerCase() || null;

  if (code && looksLikeEmail(code)) {
    code = null;
  }

  const callRpc = async (referrerCode: string | null) => {
    return supabase.rpc('resolve_signup_referrer', {
      p_referrer_code: referrerCode,
      p_signup_email: email,
    });
  };

  const { data, error } = await callRpc(code);

  if (!error && data) {
    const row = data as RpcReferrerPayload;
    const mapped = mapRpcRow(row, code);
    if (mapped.invalidCode && email) {
      const retry = await callRpc(null);
      if (!retry.error && retry.data) {
        const retryRow = retry.data as RpcReferrerPayload;
        if (!retryRow.invalid_code) {
          return mapRpcRow(retryRow, null);
        }
      }
    }
    return mapped;
  }

  // Lookup failed (network/server): never block signup; the signup trigger resolves the code itself.
  if (code) {
    return { referrerId: null, referralCodeForRegister: code, source: null };
  }

  return {
    referrerId: null,
    referralCodeForRegister: null,
    source: null,
  };
}

export async function linkPendingInvitesForEmail(
  userId: string,
  email: string,
): Promise<void> {
  await supabase.rpc('link_pending_invites_for_email', {
    p_user_id: userId,
    p_email: email.trim(),
  });
}
