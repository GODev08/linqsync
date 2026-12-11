import { useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { deferAuthSideEffect } from '../lib/authUtils';
import { useAuthStore } from '../store/authStore';

function applyAuthSession(session: { user: { id: string } } | null) {
  if (session?.user) {
    const { initialized, user } = useAuthStore.getState();
    const alreadyReady = initialized && user;
    useAuthStore.setState({ hasSession: true, loading: !alreadyReady });
    deferAuthSideEffect(() => useAuthStore.getState().fetchProfile(session.user.id));
    return;
  }
  useAuthStore.setState({
    hasSession: false,
    user: null,
    loading: false,
    initialized: true,
  });
}

export function useAuthListener() {
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      applyAuthSession(session);
    });

    void supabase.auth.getSession().then(({ data: { session } }) => {
      applyAuthSession(session);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);
}
