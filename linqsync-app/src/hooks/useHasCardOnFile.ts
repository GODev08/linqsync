import { useAuthStore } from '../store/authStore';
import { userHasCardOnFile } from '../lib/billing';

/** True when subscriptions row has a saved payment method. */
export function useHasCardOnFile(): boolean {
  const user = useAuthStore((s) => s.user);
  return userHasCardOnFile(user);
}
