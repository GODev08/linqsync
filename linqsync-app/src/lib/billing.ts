import type { User } from '../types/database';
import { hasCardOnFileLocal } from './cardOnFile';

/** True when the member has a billable card (DB flag, subscription row, or recent setup). */
export function userHasCardOnFile(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.has_payment_method) return true;
  if (user.payment_method_added_at) return true;
  if (hasCardOnFileLocal()) return true;
  const status = user.subscription_status;
  if (
    user.stripe_customer_id
    && (status === 'active' || status === 'trialing')
  ) {
    return true;
  }
  return false;
}
