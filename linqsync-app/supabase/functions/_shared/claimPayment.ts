// Decides whether a commission claim still needs charging, from what Stripe
// already has. Pure logic, unit-tested in tests/security_test.ts.

export interface ClaimIntent {
  id: string;
  status: string;
  metadata?: Record<string, string> | null;
}

export type ClaimPaymentPlan<T extends ClaimIntent> =
  | { action: 'already_paid'; intent: T }
  | { action: 'wait' }
  | { action: 'charge'; attempt: number };

/**
 * Stripe is the source of truth: an earlier run may have charged the owner and
 * died, or lost Stripe's reply, before anything was recorded here. `attempt`
 * numbers the tries that Stripe definitely ended without taking money, so a
 * retry after a decline is a fresh request while a retry after a lost reply
 * repeats the same idempotency key.
 */
export function planClaimPayment<T extends ClaimIntent>(intents: T[], claimId: string): ClaimPaymentPlan<T> {
  const mine = intents.filter((i) => i.metadata?.claim_id === claimId);
  const paid = mine.find((i) => i.status === 'succeeded');
  if (paid) return { action: 'already_paid', intent: paid };
  if (mine.some((i) => i.status === 'processing' || i.status === 'requires_capture')) return { action: 'wait' };
  return { action: 'charge', attempt: mine.length + 1 };
}

/** True only when Stripe answered that it did not take the money. */
export function isDefiniteDecline(err: unknown): boolean {
  const type = (err as { type?: unknown } | null)?.type;
  return type === 'StripeCardError' || type === 'StripeInvalidRequestError';
}
