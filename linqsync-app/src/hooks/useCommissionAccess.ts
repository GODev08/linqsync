import { useAuthStore } from '../store/authStore';
import { isTier2 } from '../lib/tier';
import { devSkipTier2Gate } from '../lib/devFlags';

/** True when the member has Tier 2 commission participation (or dev bypass). */
export function useCommissionAccess(): boolean {
  const user = useAuthStore((s) => s.user);
  if (devSkipTier2Gate()) return true;
  return isTier2(user);
}
