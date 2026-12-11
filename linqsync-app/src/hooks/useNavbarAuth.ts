import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';

export type NavbarAuthState = 'loading' | 'signed-in' | 'signed-out';

/**
 * Navbar CTA must match real sign-in state on every viewport.
 * Uses Supabase session + loaded profile (not hasSession alone).
 */
export function useNavbarAuth(): NavbarAuthState {
  const user = useAuthStore((s) => s.user);
  const initialized = useAuthStore((s) => s.initialized);
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);

  useEffect(() => {
    let mounted = true;

    const syncSession = (session: { user: { id: string } } | null) => {
      if (!mounted) return;
      setSessionUserId(session?.user?.id ?? null);
      setSessionChecked(true);
    };

    void supabase.auth.getSession().then(({ data: { session } }) => syncSession(session));

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      syncSession(session);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  if (!sessionChecked) return 'loading';
  if (!sessionUserId) return 'signed-out';
  if (!initialized) return 'loading';
  return user ? 'signed-in' : 'signed-out';
}
