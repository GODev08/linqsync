import { create } from 'zustand';
import { supabase } from '../lib/supabase';
import type { User } from '../types/database';
import { ensureProfileIfMissing } from '../lib/ensureProfileIfMissing';
import { isTier2 } from '../lib/tier';
import { devSkipTier2Gate } from '../lib/devFlags';
import type { SubscriptionStatus } from '../types/database';
import { clearCardOnFileLocal } from '../lib/cardOnFile';
import { clearCardSetupPending } from '../lib/cardSetup';
import { clearTier2CheckoutPending } from '../lib/payments';
import { clearReferrerCode } from '../lib/referralStorage';

interface AuthState {
  user: User | null;
  hasSession: boolean;
  loading: boolean;
  initialized: boolean;
  tierSyncing: boolean;

  setUser: (user: User | null) => void;
  setTierSyncing: (syncing: boolean) => void;
  fetchProfile: (authId: string) => Promise<void>;
  signOut: () => Promise<void>;
  hasCommissionAccess: () => boolean;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  hasSession: false,
  loading: true,
  initialized: false,
  tierSyncing: false,

  setUser: (user) => set({ user }),

  setTierSyncing: (tierSyncing) => set({ tierSyncing }),

  fetchProfile: async (authId: string) => {
    const alreadyReady = get().initialized && get().user;
    set({ hasSession: true, loading: !alreadyReady });

    let { data: userData } = await supabase
      .from('users')
      .select('*')
      .eq('auth_id', authId)
      .maybeSingle() as { data: User | null };

    if (!userData) {
      await ensureProfileIfMissing();
      ({ data: userData } = await supabase
        .from('users')
        .select('*')
        .eq('auth_id', authId)
        .maybeSingle() as { data: User | null });
    }

    if (userData) {
      const { data: sub } = await supabase
        .from('subscriptions')
        .select('has_payment_method, payment_method_added_at, stripe_customer_id, status')
        .eq('user_id', userData.id)
        .maybeSingle();

      set({
        user: {
          ...userData,
          has_payment_method: !!sub?.has_payment_method,
          payment_method_added_at: sub?.payment_method_added_at ?? null,
          stripe_customer_id: sub?.stripe_customer_id ?? userData.stripe_customer_id ?? null,
          subscription_status: (sub?.status as SubscriptionStatus | undefined) ?? null,
        },
      });
    } else {
      set({ user: null, hasSession: false });
    }

    set({ loading: false, initialized: true });
  },

  signOut: async () => {
    await supabase.auth.signOut();
    // Per-tab billing/referral hints must not carry over to the next person on this browser.
    clearCardOnFileLocal();
    clearCardSetupPending();
    clearTier2CheckoutPending();
    clearReferrerCode();
    set({ user: null, hasSession: false, loading: false, initialized: true });
  },

  hasCommissionAccess: () => {
    if (devSkipTier2Gate()) return true;
    return isTier2(get().user);
  },
}));
