const CARD_KEY = 'linqsync_card_on_file';
const CUSTOMER_KEY = 'linqsync_stripe_customer_id';

export function markCardOnFileLocal(stripeCustomerId?: string): void {
  try {
    sessionStorage.setItem(CARD_KEY, '1');
    if (stripeCustomerId) sessionStorage.setItem(CUSTOMER_KEY, stripeCustomerId);
  } catch {
    /* private mode */
  }
}

export function clearCardOnFileLocal(): void {
  try {
    sessionStorage.removeItem(CARD_KEY);
    sessionStorage.removeItem(CUSTOMER_KEY);
  } catch {
    /* ignore */
  }
}

export function hasCardOnFileLocal(): boolean {
  try {
    return sessionStorage.getItem(CARD_KEY) === '1';
  } catch {
    return false;
  }
}

export function localStripeCustomerId(): string | null {
  try {
    return sessionStorage.getItem(CUSTOMER_KEY);
  } catch {
    return null;
  }
}
