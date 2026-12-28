import { useState } from 'react';
import toast from 'react-hot-toast';
import { useAuthStore } from '../../store/authStore';
import { copyBriefLink } from '../../lib/shareLinks';

type Props = {
  projectId: string;
  shareToken: string;
  className: string;
  children: React.ReactNode;
};

/** Copies the member's own link to a brief (tracked for Tier 2, plain otherwise). */
export function ShareBriefButton({ projectId, shareToken, className, children }: Props) {
  const { user } = useAuthStore();
  const [busy, setBusy] = useState(false);

  const share = async () => {
    setBusy(true);
    const result = await copyBriefLink({ user, projectId, shareToken });
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error);
    } else if (result.tracked) {
      toast.success('Your tracked link is copied. Responses and bids through it are credited to you.');
    } else {
      toast('Link copied, but it is not tracked. Activate Tier 2 in Billing to be credited for referrals.', {
        duration: 7000,
      });
    }
  };

  return (
    <button type="button" onClick={() => void share()} disabled={busy} className={className}>
      {children}
    </button>
  );
}
