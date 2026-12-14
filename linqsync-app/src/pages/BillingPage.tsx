import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { Check, RefreshCw, Zap } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  clearTier2CheckoutPending,
  hasTier2CheckoutPending,
  refreshTierAfterCheckout,
  refreshTierAfterPayment,
  startTier2Activation,
} from '../lib/payments';
import { formatDate } from '../lib/utils';
import { PRICING, TIER_1_INCLUDED, TIER_2_INCLUDED } from '../lib/pricingModel';
import { isTier2, tierLabel, TIER_2_ANNUAL_LABEL } from '../lib/tier';

export function BillingPage() {
  const { user } = useAuthStore();
  const tierSyncing = useAuthStore((s) => s.tierSyncing);
  const [searchParams, setSearchParams] = useSearchParams();
  const [activating, setActivating] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const autoSyncAttempted = useRef(false);

  const tier2Active = isTier2(user);

  // One handler for every way back from Stripe Checkout, run at most once per
  // page load (the old pair of effects both fired on ?tier2=success and
  // confirmed the same payment twice):
  //  - ?tier2=canceled              → notice only
  //  - ?tier2=success&session_id=…  → confirm that exact session
  //  - checkout pending, no params  → wrong return URL: sync from Stripe
  useEffect(() => {
    if (autoSyncAttempted.current) return;
    const status = searchParams.get('tier2');
    const sessionId = searchParams.get('session_id');
    if (status !== 'canceled' && status !== 'success' && !hasTier2CheckoutPending()) return;

    autoSyncAttempted.current = true;
    const clearReturnParams = () => {
      const next = new URLSearchParams(searchParams);
      next.delete('tier2');
      next.delete('session_id');
      setSearchParams(next, { replace: true });
    };

    if (status === 'canceled') {
      clearTier2CheckoutPending();
      toast('Commission activation canceled.', { id: 'tier2-canceled' });
      clearReturnParams();
      return;
    }
    if (tier2Active) {
      clearTier2CheckoutPending();
      clearReturnParams();
      return;
    }

    useAuthStore.getState().setTierSyncing(true);
    const confirm: Promise<{ ok: boolean; error?: string }> =
      status === 'success' && sessionId
        ? refreshTierAfterCheckout(sessionId).then((ok) => ({
            ok,
            error: ok ? undefined : 'Payment received but Tier 2 is not active yet. Click "Sync my payment" below.',
          }))
        : refreshTierAfterPayment();

    void confirm.then(({ ok, error }) => {
      useAuthStore.getState().setTierSyncing(false);
      if (ok) {
        toast.success('Commission access activated!', { id: 'tier2-activated' });
      } else if (error && !error.includes('not deployed')) {
        toast.error(error, { id: 'tier2-error', duration: 10000 });
      }
      clearReturnParams();
    });
  }, [searchParams, setSearchParams, tier2Active]);

  const handleSync = async () => {
    setSyncing(true);
    useAuthStore.getState().setTierSyncing(true);
    const { ok, error } = await refreshTierAfterPayment();
    useAuthStore.getState().setTierSyncing(false);
    setSyncing(false);
    if (ok) {
      toast.success('Tier 2 is now active on your account.');
    } else {
      toast.error(
        error ?? 'Could not sync payment. Deploy sync-tier-2 and confirm-tier-2 on Supabase.',
        { duration: 10000 },
      );
    }
  };

  const handleActivate = async () => {
    if (!user) {
      toast.error('Sign in to activate commission access.');
      return;
    }
    setActivating(true);
    try {
      const url = await startTier2Activation(user.id, user.email);
      if (!url) {
        toast.error('Could not start checkout. Deploy activate-tier-2 on Supabase.');
        return;
      }
      window.location.href = url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong');
    }
    setActivating(false);
  };

  return (
    <div className="animate-fade-in max-w-4xl">
      <div className="page-header">
        <h1 className="page-title">Membership</h1>
        <p className="page-subtitle">
          Tier 1 is free forever. Tier 2 unlocks the commission economy.
        </p>
      </div>

      {tierSyncing && (
        <div className="mb-6 rounded-xl border border-slate-200 bg-slate-50 px-5 py-3 text-sm text-slate-700">
          Confirming your Tier 2 payment…
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-8">
        <div className="card card-body border-2 border-gray-200">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Current tier</p>
          <p className="text-xl font-bold text-gray-900 mt-1">{tierLabel(user)}</p>
          {tier2Active && user?.tier_2_expires_at && (
            <p className="text-sm text-gray-500 mt-2">
              Commission access through {formatDate(user.tier_2_expires_at)}
            </p>
          )}
        </div>

        <div className="card card-body bg-orange-50 border border-orange-200">
          <p className="text-xs font-semibold uppercase tracking-wide text-orange-800">Tier 2</p>
          <p className="text-2xl font-black text-brand-orange mt-1">{TIER_2_ANNUAL_LABEL}</p>
          <p className="text-sm text-gray-600 mt-2">One-time annual service agreement (not a subscription)</p>
          {!tier2Active && (
            <>
              <button
                type="button"
                onClick={() => void handleActivate()}
                disabled={activating || tierSyncing}
                className="btn-primary mt-4 w-full flex items-center justify-center gap-2"
              >
                <Zap size={16} />
                {activating ? 'Redirecting to Stripe…' : 'Activate Commission Access'}
              </button>
              <button
                type="button"
                onClick={() => void handleSync()}
                disabled={syncing || tierSyncing}
                className="btn-secondary mt-2 w-full flex items-center justify-center gap-2 text-sm"
              >
                <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
                {syncing ? 'Syncing…' : 'I already paid — sync my payment'}
              </button>
            </>
          )}
          {tier2Active && (
            <p className="text-sm font-semibold text-emerald-700 mt-4 flex items-center gap-2">
              <Check size={16} /> Active — you can attach commissions and earn referral fees
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="card card-body">
          <h3 className="font-semibold text-gray-900 mb-3">{PRICING.tier1Label}</h3>
          <ul className="space-y-2">
            {TIER_1_INCLUDED.map((f) => (
              <li key={f} className="flex items-start gap-2 text-sm text-gray-600">
                <Check size={14} className="text-success-500 shrink-0 mt-0.5" />
                {f}
              </li>
            ))}
          </ul>
        </div>
        <div className="card card-body">
          <h3 className="font-semibold text-gray-900 mb-3">{PRICING.tier2Label}</h3>
          <p className="text-sm text-gray-600 mb-3">{PRICING.tier2Description}</p>
          <ul className="space-y-2">
            {TIER_2_INCLUDED.map((f) => (
              <li key={f} className="flex items-start gap-2 text-sm text-gray-600">
                <Check size={14} className="text-success-500 shrink-0 mt-0.5" />
                {f}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
