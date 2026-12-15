// Stripe Checkout session creation shared by activate-tier-2 and create-setup-session.
//
// Stripe accounts can have Managed Payments (Stripe as merchant of record) turned on
// by default for Checkout. It rejects setup-mode sessions (card on file), requires a
// product tax code on every line item and adds Stripe-collected tax on top of the
// price. LinqSync sells Tier 2 and saves cards as an ordinary merchant, so every
// session opts out explicitly. Accounts whose API doesn't know the parameter get the
// plain request instead.

type CheckoutParams = Record<string, unknown>;

interface CheckoutClient<T> {
  checkout: { sessions: { create: (params: CheckoutParams) => Promise<T> } };
}

export const MANAGED_PAYMENTS_OPT_OUT = { managed_payments: { enabled: false } } as const;

function isUnknownManagedPaymentsParam(err: unknown): boolean {
  const e = err as { code?: unknown; param?: unknown } | null;
  return e?.code === 'parameter_unknown'
    && typeof e.param === 'string'
    && e.param.startsWith('managed_payments');
}

export async function createCheckoutSession<T>(stripe: CheckoutClient<T>, params: CheckoutParams): Promise<T> {
  try {
    return await stripe.checkout.sessions.create({ ...params, ...MANAGED_PAYMENTS_OPT_OUT });
  } catch (err) {
    if (!isUnknownManagedPaymentsParam(err)) throw err;
    return await stripe.checkout.sessions.create(params);
  }
}
