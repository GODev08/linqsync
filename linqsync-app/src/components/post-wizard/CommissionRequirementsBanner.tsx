import { useEffect, useRef, useState } from 'react';
import { CreditCard, Zap } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuthStore } from '../../store/authStore';
import { useCommissionAccess } from '../../hooks/useCommissionAccess';
import { useHasCardOnFile } from '../../hooks/useHasCardOnFile';
import { startCardSetup, syncCardOnFile, refreshCardOnFileFromDb } from '../../lib/cardSetup';
import { userHasCardOnFile } from '../../lib/billing';
import { startTier2Activation } from '../../lib/payments';
import { TIER_2_ANNUAL_LABEL } from '../../lib/tier';

export function CommissionRequirementsBanner() {
  const { user } = useAuthStore();
  const hasTier2 = useCommissionAccess();
  const hasCard = useHasCardOnFile();
  const [activatingTier2, setActivatingTier2] = useState(false);
  const [addingCard, setAddingCard] = useState(false);
  const [syncingCard, setSyncingCard] = useState(false);
  const syncAttempted = useRef(false);

  useEffect(() => {
    if (!user || !hasTier2 || hasCard || syncAttempted.current) return;
    syncAttempted.current = true;
    setSyncingCard(true);
    void (async () => {
      await refreshCardOnFileFromDb(user.auth_id);
      if (!userHasCardOnFile(useAuthStore.getState().user)) {
        await syncCardOnFile(user.id, user.email);
      }
    })().finally(() => setSyncingCard(false));
  }, [user, hasTier2, hasCard]);

  if (hasTier2 && hasCard) return null;

  const handleActivateTier2 = async () => {
    if (!user) return;
    setActivatingTier2(true);
    try {
      const url = await startTier2Activation(user.id, user.email, '/projects/new');
      if (!url) {
        toast.error('Could not start Tier 2 checkout. Deploy activate-tier-2 on Supabase.');
        return;
      }
      window.location.href = url;
      return;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start checkout');
    } finally {
      setActivatingTier2(false);
    }
  };

  const handleAddCard = async () => {
    if (!user) return;
    setAddingCard(true);
    try {
      const synced = await syncCardOnFile(user.id, user.email);
      if (synced || userHasCardOnFile(useAuthStore.getState().user)) {
        toast.success('Card is already on file.');
        return;
      }

      const url = await startCardSetup(user.id, user.email);
      if (!url) {
        toast.success('Card is already on file.');
        return;
      }
      window.location.href = url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start card setup');
    } finally {
      setAddingCard(false);
    }
  };

  if (!hasTier2) {
    return (
      <div
        className="rounded-xl border-2 border-amber-300 bg-amber-50 px-5 py-4 space-y-3"
        role="alert"
      >
        <div className="flex items-start gap-3">
          <Zap className="text-amber-700 shrink-0 mt-0.5" size={20} />
          <div className="min-w-0">
            <p className="font-semibold text-amber-950">Commission access required</p>
            <p className="text-sm text-amber-900 mt-1 leading-relaxed">
              Activate Tier 2 ({TIER_2_ANNUAL_LABEL} annual service agreement) to attach a referral
              commission. You&apos;ll return here after checkout — your post draft is saved
              automatically.
            </p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 sm:pl-8">
          <button
            type="button"
            onClick={() => void handleActivateTier2()}
            disabled={activatingTier2}
            className="btn-primary w-full sm:w-auto"
          >
            {activatingTier2 ? 'Redirecting to Stripe…' : 'Activate commission access'}
          </button>
          <p className="text-xs text-amber-800 self-center">
            Or uncheck &quot;Attach a referral commission&quot; above to publish for free.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="rounded-xl border-2 border-brand-orange/40 bg-orange-50 px-5 py-4 space-y-3"
      role="alert"
    >
      <div className="flex items-start gap-3">
        <CreditCard className="text-brand-orange shrink-0 mt-0.5" size={20} />
        <div className="min-w-0">
          <p className="font-semibold text-gray-900">Card on file required</p>
          <p className="text-sm text-gray-700 mt-1 leading-relaxed">
            {syncingCard
              ? 'Checking your saved payment method…'
              : 'You need a payment card on file to activate your commission. Add your card here — you won\'t leave the post flow and your draft is saved automatically.'}
          </p>
        </div>
      </div>
      <div className="sm:pl-8">
        <button
          type="button"
          onClick={() => void handleAddCard()}
          disabled={addingCard || syncingCard}
          className="btn-primary w-full sm:w-auto"
        >
          {addingCard ? 'Redirecting to Stripe…' : syncingCard ? 'Checking card…' : 'Add payment card'}
        </button>
      </div>
    </div>
  );
}
