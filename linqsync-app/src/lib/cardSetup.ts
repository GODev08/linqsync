import { supabase } from './supabase';
import { readFunctionInvokeBody } from './edgeFunctionInvoke';
import { useAuthStore } from '../store/authStore';
import { getAppOrigin } from './utils';
import { markCardOnFileLocal } from './cardOnFile';
import { userHasCardOnFile } from './billing';

const CARD_SETUP_PENDING_KEY = 'linqsync_card_setup_pending';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function markCardSetupPending(): void {
  try {
    sessionStorage.setItem(CARD_SETUP_PENDING_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

export function clearCardSetupPending(): void {
  try {
    sessionStorage.removeItem(CARD_SETUP_PENDING_KEY);
  } catch {
    /* ignore */
  }
}

export function hasCardSetupPending(): boolean {
  try {
    return sessionStorage.getItem(CARD_SETUP_PENDING_KEY) != null;
  } catch {
    return false;
  }
}

export async function refreshCardOnFileFromDb(authId: string): Promise<boolean> {
  await useAuthStore.getState().fetchProfile(authId);
  const user = useAuthStore.getState().user;
  if (userHasCardOnFile(user)) {
    markCardOnFileLocal(user?.stripe_customer_id ?? undefined);
    return true;
  }
  return false;
}

export async function syncCardOnFile(userId: string, email: string): Promise<boolean> {
  const { data: { session } } = await supabase.auth.getSession();
  const resolvedEmail = email?.trim() || session?.user?.email?.trim() || '';
  if (!userId?.trim() || !resolvedEmail) return false;

  const authId = session?.user?.id;
  if (authId && await refreshCardOnFileFromDb(authId)) {
    return true;
  }

  const { data, error } = await supabase.functions.invoke('create-setup-session', {
    body: {
      userId: userId.trim(),
      email: resolvedEmail,
      returnOrigin: getAppOrigin(),
      syncOnly: true,
    },
  });

  const { body, transportError } = await readFunctionInvokeBody<{
    hasPaymentMethod?: boolean;
    alreadyHasCard?: boolean;
    error?: string;
  }>(data, error, 'create-setup-session');

  if (transportError || body?.error) {
    if (authId) return refreshCardOnFileFromDb(authId);
    return false;
  }
  if (body?.hasPaymentMethod || body?.alreadyHasCard) {
    if (authId) {
      await useAuthStore.getState().fetchProfile(authId);
      markCardOnFileLocal();
    }
    return true;
  }
  return false;
}

export async function startCardSetup(userId: string, email: string): Promise<string | null> {
  const { data: { session } } = await supabase.auth.getSession();
  const resolvedEmail = email?.trim() || session?.user?.email?.trim() || '';
  if (!userId?.trim() || !resolvedEmail) {
    throw new Error('Your profile is missing an email. Sign out, sign in again, then retry.');
  }

  markCardSetupPending();

  const { data, error } = await supabase.functions.invoke('create-setup-session', {
    body: {
      userId: userId.trim(),
      email: resolvedEmail,
      returnOrigin: getAppOrigin(),
    },
  });

  const { body, transportError } = await readFunctionInvokeBody<{
    url?: string;
    sessionId?: string;
    alreadyHasCard?: boolean;
    hasPaymentMethod?: boolean;
    error?: string;
  }>(data, error, 'create-setup-session');

  if (transportError) throw new Error(transportError);
  if (body?.error) throw new Error(body.error);
  if (body?.alreadyHasCard || body?.hasPaymentMethod) {
    const authId = session?.user?.id;
    if (authId) await useAuthStore.getState().fetchProfile(authId);
    return null;
  }
  return body?.url ?? null;
}

export async function confirmCardSetup(sessionId: string): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await supabase.functions.invoke('confirm-setup-session', {
    body: { sessionId },
  });

  const { body, transportError } = await readFunctionInvokeBody<{
    hasPaymentMethod?: boolean;
    alreadyHasCard?: boolean;
    error?: string;
  }>(data, error, 'confirm-setup-session');

  if (transportError) {
    return { ok: false, error: transportError };
  }
  if (body?.error) {
    return { ok: false, error: body.error };
  }
  return { ok: !!(body?.hasPaymentMethod || body?.alreadyHasCard) };
}

async function reloadProfileUntilCardOnFile(authId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 8; attempt++) {
    await useAuthStore.getState().fetchProfile(authId);
    if (useAuthStore.getState().user?.has_payment_method) {
      return true;
    }
    if (attempt < 7) {
      await sleep(1000);
    }
  }
  return !!useAuthStore.getState().user?.has_payment_method;
}

export async function refreshCardAfterCheckout(sessionId: string): Promise<boolean> {
  const { data: { session } } = await supabase.auth.getSession();
  const authId = session?.user?.id;
  if (!authId) return false;

  const confirm = await confirmCardSetup(sessionId);
  if (!confirm.ok && confirm.error) {
    console.warn('[CardSetup] confirm-setup-session:', confirm.error);
  }

  const hasCard = await reloadProfileUntilCardOnFile(authId);
  if (hasCard) {
    markCardOnFileLocal();
    clearCardSetupPending();
  }
  return hasCard;
}

export async function refreshCardAfterSetup(): Promise<{ ok: boolean; error?: string }> {
  const { data: { session } } = await supabase.auth.getSession();
  const authId = session?.user?.id;
  if (!authId) return { ok: false, error: 'Not signed in' };

  await useAuthStore.getState().fetchProfile(authId);
  const hasCard = !!useAuthStore.getState().user?.has_payment_method;
  if (hasCard) {
    markCardOnFileLocal();
    clearCardSetupPending();
    return { ok: true };
  }

  return { ok: false, error: 'Card not on file yet. Try adding your card again.' };
}
