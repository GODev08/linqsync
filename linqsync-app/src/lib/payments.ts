import { supabase } from './supabase';
import { readFunctionInvokeBody } from './edgeFunctionInvoke';
import { useAuthStore } from '../store/authStore';
import { isTier2 } from './tier';
import { getAppOrigin } from './utils';

const TIER2_PENDING_KEY = 'linqsync_tier2_checkout_pending';
const TIER2_SESSION_KEY = 'linqsync_tier2_checkout_session_id';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function markTier2CheckoutPending(): void {
  try {
    sessionStorage.setItem(TIER2_PENDING_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

export function clearTier2CheckoutPending(): void {
  try {
    sessionStorage.removeItem(TIER2_PENDING_KEY);
    sessionStorage.removeItem(TIER2_SESSION_KEY);
  } catch {
    /* ignore */
  }
}

export function storeTier2CheckoutSessionId(sessionId: string): void {
  try {
    sessionStorage.setItem(TIER2_SESSION_KEY, sessionId.trim());
  } catch {
    /* ignore */
  }
}

function getStoredTier2SessionId(): string | null {
  try {
    return sessionStorage.getItem(TIER2_SESSION_KEY);
  } catch {
    return null;
  }
}

export function hasTier2CheckoutPending(): boolean {
  try {
    return sessionStorage.getItem(TIER2_PENDING_KEY) != null;
  } catch {
    return false;
  }
}

/** Confirm Tier 2 with Stripe directly (fallback when webhook is delayed). */
export async function confirmTier2Checkout(
  sessionId: string,
): Promise<{ ok: boolean; error?: string; hint?: string }> {
  const { data, error } = await supabase.functions.invoke('confirm-tier-2', {
    body: { sessionId },
  });

  const { body, transportError } = await readFunctionInvokeBody<{
    activated?: boolean;
    alreadyActive?: boolean;
    error?: string;
    hint?: string;
  }>(data, error, 'confirm-tier-2');

  if (transportError) {
    return { ok: false, error: transportError };
  }
  if (body?.error) {
    return { ok: false, error: body.error, hint: body.hint };
  }
  return { ok: !!(body?.activated || body?.alreadyActive) };
}

/** Find a completed Tier 2 checkout in Stripe and activate (wrong return URL recovery). */
export async function syncTier2FromStripe(
  sessionId?: string | null,
): Promise<{ ok: boolean; error?: string; hint?: string }> {
  const resolvedSessionId = sessionId?.trim() || getStoredTier2SessionId();
  const { data, error } = await supabase.functions.invoke('sync-tier-2', {
    body: resolvedSessionId ? { sessionId: resolvedSessionId } : {},
  });

  const { body, transportError } = await readFunctionInvokeBody<{
    activated?: boolean;
    alreadyActive?: boolean;
    error?: string;
    hint?: string;
  }>(data, error, 'sync-tier-2');

  if (transportError) {
    return { ok: false, error: transportError };
  }
  if (body?.error) {
    const message = body.hint ? `${body.error} ${body.hint}` : body.error;
    return { ok: false, error: message, hint: body.hint };
  }
  return { ok: !!(body?.activated || body?.alreadyActive) };
}

async function reloadProfileUntilTier2(authId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 8; attempt++) {
    await useAuthStore.getState().fetchProfile(authId);
    if (isTier2(useAuthStore.getState().user)) {
      return true;
    }
    if (attempt < 7) {
      await sleep(1000);
    }
  }
  return isTier2(useAuthStore.getState().user);
}

/** Refresh profile after Tier 2 Stripe checkout — confirms session then polls DB. */
export async function refreshTierAfterCheckout(sessionId: string): Promise<boolean> {
  const { data: { session } } = await supabase.auth.getSession();
  const authId = session?.user?.id;
  if (!authId) return false;

  const confirm = await confirmTier2Checkout(sessionId);
  if (!confirm.ok && confirm.error) {
    console.warn('[Tier2] confirm-tier-2:', confirm.error, confirm.hint);
  }

  const activated = await reloadProfileUntilTier2(authId);
  if (activated) clearTier2CheckoutPending();
  return activated;
}

/** Sync paid checkout from Stripe when return URL did not include session_id. */
export async function refreshTierAfterPayment(): Promise<{ ok: boolean; error?: string }> {
  const { data: { session } } = await supabase.auth.getSession();
  const authId = session?.user?.id;
  if (!authId) return { ok: false, error: 'Not signed in' };

  const storedSessionId = getStoredTier2SessionId();
  if (storedSessionId) {
    const confirm = await confirmTier2Checkout(storedSessionId);
    if (confirm.ok) {
      const activated = await reloadProfileUntilTier2(authId);
      if (activated) clearTier2CheckoutPending();
      return { ok: activated };
    }
  }

  const sync = await syncTier2FromStripe(storedSessionId);
  if (!sync.ok) {
    return { ok: false, error: sync.error };
  }

  const activated = await reloadProfileUntilTier2(authId);
  if (activated) clearTier2CheckoutPending();
  return { ok: activated, error: activated ? undefined : 'Tier 2 still not active in database' };
}

export async function startTier2Activation(
  userId: string,
  email: string,
  returnPath = '/billing',
): Promise<string | null> {
  const { data: { session } } = await supabase.auth.getSession();
  const resolvedEmail = email?.trim() || session?.user?.email?.trim() || '';
  if (!userId?.trim() || !resolvedEmail) {
    throw new Error('Your profile is missing an email. Sign out, sign in again, then retry.');
  }

  markTier2CheckoutPending();

  const { data, error } = await supabase.functions.invoke('activate-tier-2', {
    body: {
      userId: userId.trim(),
      email: resolvedEmail,
      returnOrigin: getAppOrigin(),
      returnPath,
    },
  });

  const { body, transportError } = await readFunctionInvokeBody<{
    url?: string;
    sessionId?: string;
    error?: string;
  }>(data, error, 'activate-tier-2');

  if (transportError) throw new Error(transportError);
  if (body?.error) throw new Error(body.error);
  if (body?.sessionId) storeTier2CheckoutSessionId(body.sessionId);
  return body?.url ?? null;
}
