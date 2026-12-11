import { supabase } from './supabase';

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
    return { ok: true };
  }

  const meta = session.user.user_metadata as Record<string, string | undefined> | undefined;
  const { data, error } = await supabase.functions.invoke('ensure-profile', {
    body: {
      email: session.user.email,
      full_name: meta?.full_name,
      role: meta?.role,
      specialty: meta?.specialty ?? null,
    },
  });

  if (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: /not found|failed to send/i.test(msg)
        ? 'Profile missing — deploy ensure-profile on Supabase or run fix_users_rls_and_register.sql'
        : msg,
    };
  }

  const payload = data as { error?: string; userId?: string } | null;
  if (payload?.error) {
    return { ok: false, error: payload.error };
  }
  if (payload?.userId) {
    return { ok: true };
  }

  return { ok: false, error: 'Could not create profile' };
}
