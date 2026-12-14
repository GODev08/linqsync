// Billing on public.subscriptions (stripe_customer_id, has_payment_method).
// stripe_connect_account_id on users = Connect payouts only.

export type UserBillingRow = {
  id: string;
  email: string;
  stripe_customer_id?: string | null;
  has_payment_method?: boolean | null;
};

const CARD_SUB_PREFIX = 'card_on_file_';

export function cardOnFileSubscriptionId(userId: string): string {
  return CARD_SUB_PREFIX + userId.replace(/-/g, '');
}

export function mapStripeSubscriptionStatus(
  status: string,
  forceStatus?: string,
): string {
  if (forceStatus) return forceStatus;
  const map: Record<string, string> = {
    trialing: 'trialing',
    active: 'active',
    past_due: 'past_due',
    canceled: 'canceled',
    unpaid: 'unpaid',
    incomplete: 'past_due',
    incomplete_expired: 'canceled',
    paused: 'past_due',
  };
  return map[status] ?? 'past_due';
}

type StripeSubLike = {
  id: string;
  customer: string | { id: string };
  status: string;
  items: { data: { price?: { id?: string; product?: string | { id?: string }; recurring?: { interval?: string } } }[] };
  current_period_start: number;
  current_period_end: number;
  trial_end: number | null;
  cancel_at_period_end: boolean;
};

/** Full Stripe subscription row (price, periods, status) — one row per user_id. */
export async function upsertStripeSubscriptionFromStripe(
  admin: ReturnType<typeof import('https://esm.sh/@supabase/supabase-js@2').createClient>,
  stripe: import('https://esm.sh/stripe@14?target=deno').default,
  userId: string,
  stripeSub: StripeSubLike,
  forceStatus?: string,
): Promise<{ ok: boolean; error?: string }> {
  const customerId =
    typeof stripeSub.customer === 'string' ? stripeSub.customer : stripeSub.customer?.id ?? '';
  const price = stripeSub.items.data[0]?.price;
  const interval = price?.recurring?.interval;
  const billingInterval = interval === 'year' ? 'annual' : interval === 'month' ? 'monthly' : null;
  const dbStatus = mapStripeSubscriptionStatus(stripeSub.status, forceStatus);
  const hasCard = customerId ? await customerHasCard(stripe, customerId) : false;
  const isPaidSub = ['active', 'trialing'].includes(dbStatus);

  const now = new Date().toISOString();
  const payload: Record<string, unknown> = {
    user_id: userId,
    stripe_subscription_id: stripeSub.id,
    stripe_customer_id: customerId,
    stripe_price_id: price?.id ?? '',
    status: dbStatus,
    has_payment_method: isPaidSub || hasCard,
    current_period_start: new Date(stripeSub.current_period_start * 1000).toISOString(),
    current_period_end: new Date(stripeSub.current_period_end * 1000).toISOString(),
    trial_end: stripeSub.trial_end ? new Date(stripeSub.trial_end * 1000).toISOString() : null,
    cancel_at_period_end: stripeSub.cancel_at_period_end,
    updated_at: now,
  };

  if (isPaidSub && hasCard) {
    payload.payment_method_added_at = now;
  }

  const extended = {
    ...payload,
    billing_interval: billingInterval,
    annual_savings_cents: billingInterval === 'annual' ? 2400 : null,
  };

  const { data: existing } = await admin
    .from('subscriptions')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();

  if (existing?.id) {
    let { error } = await admin.from('subscriptions').update(extended).eq('user_id', userId);
    if (error && /billing_interval|annual_savings|has_payment_method|payment_method_added_at/i.test(error.message ?? '')) {
      ({ error } = await admin.from('subscriptions').update(payload).eq('user_id', userId));
    }
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }

  let { error } = await admin.from('subscriptions').insert(extended);
  if (error && /billing_interval|annual_savings/i.test(error.message ?? '')) {
    ({ error } = await admin.from('subscriptions').insert(payload));
  }
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function loadUserBillingRow(
  admin: ReturnType<typeof import('https://esm.sh/@supabase/supabase-js@2').createClient>,
  authId: string,
): Promise<UserBillingRow | null> {
  const { data: user, error } = await admin
    .from('users')
    .select('id, email')
    .eq('auth_id', authId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!user) return null;

  const { data: sub, error: subErr } = await admin
    .from('subscriptions')
    .select('stripe_customer_id, has_payment_method')
    .eq('user_id', user.id)
    .maybeSingle();

  if (!subErr && sub) {
    return {
      id: user.id,
      email: user.email,
      stripe_customer_id: sub.stripe_customer_id,
      has_payment_method: sub.has_payment_method,
    };
  }

  return user as UserBillingRow;
}

export async function findStripeCustomerId(
  stripe: import('https://esm.sh/stripe@14?target=deno').default,
  profile: UserBillingRow,
  userId: string,
): Promise<string | null> {
  if (profile.stripe_customer_id && await stripeCustomerExists(stripe, profile.stripe_customer_id)) {
    return profile.stripe_customer_id;
  }
  if (profile.email) {
    const listed = await stripe.customers.list({ email: profile.email, limit: 10 });
    if (listed.data[0]?.id) return listed.data[0].id;
  }
  const search = await stripe.customers.search({
    query: `metadata['supabase_user_id']:'${userId}'`,
    limit: 1,
  });
  return search.data[0]?.id ?? null;
}

function isRealStripeCustomerId(id: string | null | undefined): id is string {
  return !!id && id.startsWith('cus_') && !id.startsWith('cus_dev_');
}

function isStaleStripeCustomerError(err: unknown): boolean {
  const stripeErr = err as { code?: string; message?: string };
  return (
    stripeErr.code === 'resource_missing'
    || stripeErr.message?.includes('No such customer') === true
  );
}

/** True when customer exists in the current Stripe account (not deleted). */
export async function stripeCustomerExists(
  stripe: import('https://esm.sh/stripe@14?target=deno').default,
  customerId: string,
): Promise<boolean> {
  try {
    const customer = await stripe.customers.retrieve(customerId);
    return !customer.deleted;
  } catch (err) {
    if (isStaleStripeCustomerError(err)) return false;
    throw err;
  }
}

async function persistStripeCustomerId(
  admin: ReturnType<typeof import('https://esm.sh/@supabase/supabase-js@2').createClient>,
  userId: string,
  customerId: string,
): Promise<void> {
  const now = new Date().toISOString();
  const { data: existing } = await admin
    .from('subscriptions')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();

  if (existing?.id) {
    await admin
      .from('subscriptions')
      .update({ stripe_customer_id: customerId, updated_at: now })
      .eq('user_id', userId);
    return;
  }

  await admin.from('subscriptions').insert({
    user_id: userId,
    stripe_customer_id: customerId,
    stripe_subscription_id: cardOnFileSubscriptionId(userId),
    stripe_price_id: 'pay_per_use',
    status: 'canceled',
    current_period_start: now,
    current_period_end: new Date(Date.now() + 10 * 365 * 24 * 60 * 60 * 1000).toISOString(),
    updated_at: now,
  });
}

async function clearStoredStripeCustomerId(
  admin: ReturnType<typeof import('https://esm.sh/@supabase/supabase-js@2').createClient>,
  userId: string,
): Promise<void> {
  await admin
    .from('subscriptions')
    .update({ stripe_customer_id: null, updated_at: new Date().toISOString() })
    .eq('user_id', userId);
}

/**
 * Resolve a Stripe customer for the current API keys.
 * Recreates when the DB holds a stale ID (wrong Stripe account, dev placeholder, deleted).
 */
export async function ensureStripeCustomer(
  stripe: import('https://esm.sh/stripe@14?target=deno').default,
  admin: ReturnType<typeof import('https://esm.sh/@supabase/supabase-js@2').createClient>,
  userId: string,
  email: string,
  storedCustomerId?: string | null,
): Promise<string> {
  if (isRealStripeCustomerId(storedCustomerId) && await stripeCustomerExists(stripe, storedCustomerId)) {
    return storedCustomerId;
  }

  if (isRealStripeCustomerId(storedCustomerId)) {
    console.warn(`[stripe] stale customer ${storedCustomerId} for user ${userId}, recreating`);
    await clearStoredStripeCustomerId(admin, userId);
  }

  const found = await findStripeCustomerId(
    stripe,
    { id: userId, email, stripe_customer_id: null },
    userId,
  );
  if (found) {
    await stripe.customers.update(found, {
      metadata: { supabase_user_id: userId },
    });
    if (found !== storedCustomerId) {
      await persistStripeCustomerId(admin, userId, found);
    }
    return found;
  }

  const customer = await stripe.customers.create({
    email,
    metadata: { supabase_user_id: userId },
  });
  await persistStripeCustomerId(admin, userId, customer.id);
  return customer.id;
}

/** Create a Checkout session; if Stripe rejects the customer id, recreate and retry once. */
export async function createCheckoutSessionWithCustomerRetry(
  stripe: import('https://esm.sh/stripe@14?target=deno').default,
  admin: ReturnType<typeof import('https://esm.sh/@supabase/supabase-js@2').createClient>,
  userId: string,
  email: string,
  customerId: string,
  createSession: (resolvedCustomerId: string) => Promise<{ id: string; url: string | null }>,
): Promise<{ session: { id: string; url: string | null }; customerId: string }> {
  try {
    const session = await createSession(customerId);
    return { session, customerId };
  } catch (err) {
    if (!isStaleStripeCustomerError(err)) throw err;
    console.warn(`[stripe] checkout rejected customer ${customerId}, recreating for user ${userId}`);
    await clearStoredStripeCustomerId(admin, userId);
    const freshCustomerId = await ensureStripeCustomer(stripe, admin, userId, email, null);
    const session = await createSession(freshCustomerId);
    return { session, customerId: freshCustomerId };
  }
}

/** Read card-on-file from Stripe and mirror into subscriptions.has_payment_method. */
export async function syncCardOnFileFromStripe(
  admin: ReturnType<typeof import('https://esm.sh/@supabase/supabase-js@2').createClient>,
  stripe: import('https://esm.sh/stripe@14?target=deno').default,
  userId: string,
  email: string,
  storedCustomerId?: string | null,
): Promise<{ hasPaymentMethod: boolean; stripeCustomerId: string }> {
  const customerId = await ensureStripeCustomer(stripe, admin, userId, email, storedCustomerId);
  const hasCard = await customerHasCard(stripe, customerId);
  await saveSubscriptionBillingState(admin, userId, customerId, hasCard);
  return { hasPaymentMethod: hasCard, stripeCustomerId: customerId };
}

export async function customerHasCard(
  stripe: import('https://esm.sh/stripe@14?target=deno').default,
  customerId: string,
): Promise<boolean> {
  try {
    const customer = await stripe.customers.retrieve(customerId);
    if (customer.deleted) return false;
    if (customer.invoice_settings?.default_payment_method) return true;
    const pms = await stripe.paymentMethods.list({ customer: customerId, type: 'card', limit: 1 });
    return pms.data.length > 0;
  } catch (err) {
    if (isStaleStripeCustomerError(err)) return false;
    throw err;
  }
}

function isRecurringStripeSubscription(stripeSubscriptionId: string | null | undefined): boolean {
  return !!stripeSubscriptionId && stripeSubscriptionId.startsWith('sub_');
}

export async function saveSubscriptionBillingState(
  admin: ReturnType<typeof import('https://esm.sh/@supabase/supabase-js@2').createClient>,
  userId: string,
  customerId: string,
  hasCard: boolean,
): Promise<{ ok: boolean; needsMigration: boolean; error?: string }> {
  const now = new Date().toISOString();
  const subId = cardOnFileSubscriptionId(userId);
  const status = hasCard ? 'active' : 'canceled';

  const { data: existingRow, error: selectErr } = await admin
    .from('subscriptions')
    .select('id, stripe_subscription_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (selectErr) return { ok: false, needsMigration: false, error: selectErr.message };

  if (existingRow?.id && isRecurringStripeSubscription(existingRow.stripe_subscription_id)) {
    const recurringPatch: Record<string, unknown> = {
      stripe_customer_id: customerId,
      has_payment_method: hasCard,
      updated_at: now,
    };
    if (hasCard) recurringPatch.payment_method_added_at = now;
    const { error: recurringErr } = await admin
      .from('subscriptions')
      .update(recurringPatch)
      .eq('user_id', userId);
    if (recurringErr) return { ok: false, needsMigration: false, error: recurringErr.message };
    return { ok: true, needsMigration: false };
  }

  const billingPatch: Record<string, unknown> = {
    stripe_customer_id: customerId,
    has_payment_method: hasCard,
    status,
    payment_method_added_at: hasCard ? now : null,
    updated_at: now,
  };

  const existingRows = existingRow ? [existingRow] : [];

  if (existingRows.length) {
    const { error: updateErr } = await admin
      .from('subscriptions')
      .update(billingPatch)
      .eq('user_id', userId);

    if (!updateErr) return { ok: true, needsMigration: false };

    if (/has_payment_method|payment_method_added_at/i.test(updateErr.message ?? '')) {
      const { error: coreErr } = await admin
        .from('subscriptions')
        .update({
          stripe_customer_id: customerId,
          status,
          updated_at: now,
        })
        .eq('user_id', userId);
      if (!coreErr) {
        return {
          ok: false,
          needsMigration: true,
          error: 'Run sql/subscriptions_card_on_file.sql in Supabase SQL Editor.',
        };
      }
    }
    if (updateErr) return { ok: false, needsMigration: false, error: updateErr.message };
  }

  const extended: Record<string, unknown> = {
    user_id: userId,
    stripe_customer_id: customerId,
    stripe_subscription_id: subId,
    stripe_price_id: 'pay_per_use',
    status,
    has_payment_method: hasCard,
    payment_method_added_at: hasCard ? now : null,
    current_period_start: now,
    current_period_end: new Date(Date.now() + 10 * 365 * 24 * 60 * 60 * 1000).toISOString(),
    updated_at: now,
  };

  let { error } = await admin.from('subscriptions').upsert(extended, {
    onConflict: 'user_id',
  });

  if (error && /user_id|on conflict/i.test(error.message ?? '')) {
    const { data: existing } = await admin
      .from('subscriptions')
      .select('id')
      .eq('user_id', userId)
      .maybeSingle();

    if (existing?.id) {
      ({ error } = await admin.from('subscriptions').update(billingPatch).eq('id', existing.id));
    } else {
      ({ error } = await admin.from('subscriptions').insert(extended));
    }
  }

  if (error && /has_payment_method|payment_method_added_at/i.test(error.message ?? '')) {
    const core = {
      user_id: userId,
      stripe_customer_id: customerId,
      stripe_subscription_id: subId,
      stripe_price_id: 'pay_per_use',
      status,
      current_period_start: now,
      current_period_end: extended.current_period_end,
      updated_at: now,
    };
    ({ error } = await admin.from('subscriptions').upsert(core, { onConflict: 'stripe_subscription_id' }));
    if (!error) {
      return {
        ok: false,
        needsMigration: true,
        error: 'Run sql/subscriptions_card_on_file.sql in Supabase SQL Editor.',
      };
    }
  }

  if (error && /stripe_subscription_id|stripe_price_id|subscriptions/i.test(error.message ?? '')) {
    return {
      ok: false,
      needsMigration: true,
      error: 'Run sql/subscriptions_card_on_file.sql in Supabase SQL Editor.',
    };
  }

  if (error) return { ok: false, needsMigration: false, error: error.message };
  return { ok: true, needsMigration: false };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** After Checkout redirect: subscription or setup → upsert subscriptions row. */
export async function syncFromCheckoutSession(
  admin: ReturnType<typeof import('https://esm.sh/@supabase/supabase-js@2').createClient>,
  stripe: import('https://esm.sh/stripe@14?target=deno').default,
  userId: string,
  checkoutSessionId: string,
): Promise<{
  handled: boolean;
  mode?: 'subscription' | 'setup';
  hasPaymentMethod: boolean;
  stripeCustomerId?: string;
  error?: string;
  forbidden?: boolean;
}> {
  const session = await stripe.checkout.sessions.retrieve(checkoutSessionId, {
    expand: ['subscription', 'setup_intent'],
  });

  // Only sessions our server created for this user (create-setup-session sets
  // this metadata). Without the check, a leaked session id would attach
  // someone else's Stripe customer and card to the caller's account.
  if (session.metadata?.supabase_user_id !== userId) {
    return {
      handled: true,
      hasPaymentMethod: false,
      forbidden: true,
      error: 'Checkout session does not belong to this account',
    };
  }

  const customerId =
    typeof session.customer === 'string' ? session.customer : session.customer?.id ?? '';

  if (session.mode === 'subscription') {
    let subId =
      typeof session.subscription === 'string'
        ? session.subscription
        : (session.subscription as { id?: string } | null)?.id;

    if (!subId) {
      return { handled: true, mode: 'subscription', hasPaymentMethod: false, error: 'checkout_missing_subscription' };
    }

    for (let attempt = 0; attempt < 6; attempt++) {
      const stripeSub = await stripe.subscriptions.retrieve(subId);
      if (customerId) {
        await stripe.customers.update(customerId, {
          metadata: { supabase_user_id: userId },
        });
        if (!stripeSub.metadata?.supabase_user_id) {
          await stripe.subscriptions.update(stripeSub.id, {
            metadata: { ...stripeSub.metadata, supabase_user_id: userId },
          });
        }
      }
      if (['active', 'trialing'].includes(stripeSub.status)) {
        const forceStatus = stripeSub.status === 'trialing' ? 'trialing' : 'active';
        const result = await upsertStripeSubscriptionFromStripe(
          admin,
          stripe,
          userId,
          stripeSub,
          forceStatus,
        );
        if (!result.ok) {
          return { handled: true, mode: 'subscription', hasPaymentMethod: false, error: result.error };
        }
        return {
          handled: true,
          mode: 'subscription',
          hasPaymentMethod: true,
          stripeCustomerId: customerId,
        };
      }
      await sleep(800);
    }

    return {
      handled: true,
      mode: 'subscription',
      hasPaymentMethod: false,
      error: 'subscription_not_active_yet',
    };
  }

  if (session.mode === 'setup' && customerId) {
    if (session.setup_intent) {
      const setupId =
        typeof session.setup_intent === 'string'
          ? session.setup_intent
          : (session.setup_intent as { id: string }).id;
      const setupIntent = await stripe.setupIntents.retrieve(setupId);
      if (setupIntent.payment_method) {
        const pmId =
          typeof setupIntent.payment_method === 'string'
            ? setupIntent.payment_method
            : setupIntent.payment_method.id;
        await stripe.customers.update(customerId, {
          invoice_settings: { default_payment_method: pmId },
          metadata: { supabase_user_id: userId },
        });
      }
    }
    const hasCard = await customerHasCard(stripe, customerId);
    const saved = await saveSubscriptionBillingState(admin, userId, customerId, hasCard);
    if (!saved.ok && !saved.needsMigration) {
      return { handled: true, mode: 'setup', hasPaymentMethod: hasCard, error: saved.error };
    }
    return {
      handled: true,
      mode: 'setup',
      hasPaymentMethod: hasCard,
      stripeCustomerId: customerId,
      error: saved.needsMigration ? saved.error : undefined,
    };
  }

  return { handled: false, hasPaymentMethod: false };
}

/** Re-read card on file from Stripe and update subscriptions (portal cancel / webhook). */
export async function syncBillingFromStripeCustomer(
  admin: ReturnType<typeof import('https://esm.sh/@supabase/supabase-js@2').createClient>,
  stripe: import('https://esm.sh/stripe@14?target=deno').default,
  customerId: string,
): Promise<{ userId: string | null; hasCard: boolean }> {
  const customer = await stripe.customers.retrieve(customerId);
  if (customer.deleted) return { userId: null, hasCard: false };

  let userId = customer.metadata?.supabase_user_id ?? null;
  if (!userId) {
    const { data: row } = await admin
      .from('subscriptions')
      .select('user_id')
      .eq('stripe_customer_id', customerId)
      .maybeSingle();
    userId = row?.user_id ?? null;
  }
  if (!userId) return { userId: null, hasCard: false };

  const hasCard = await customerHasCard(stripe, customerId);
  await saveSubscriptionBillingState(admin, userId, customerId, hasCard);
  return { userId, hasCard };
}

/** @deprecated alias */
export const saveUserBillingState = saveSubscriptionBillingState;

export async function loadOwnerBilling(
  admin: ReturnType<typeof import('https://esm.sh/@supabase/supabase-js@2').createClient>,
  ownerId: string,
): Promise<{ stripe_customer_id: string | null; has_payment_method: boolean } | null> {
  const { data, error } = await admin
    .from('subscriptions')
    .select('stripe_customer_id, has_payment_method')
    .eq('user_id', ownerId)
    .maybeSingle();

  if (error) return null;
  if (!data) return { stripe_customer_id: null, has_payment_method: false };
  return {
    stripe_customer_id: data.stripe_customer_id,
    has_payment_method: !!data.has_payment_method,
  };
}

export async function resolveDefaultPaymentMethod(
  stripe: import('https://esm.sh/stripe@14?target=deno').default,
  customerId: string,
): Promise<string | null> {
  const customer = await stripe.customers.retrieve(customerId);
  if (customer.deleted) return null;
  const defaultPm =
    typeof customer.invoice_settings?.default_payment_method === 'string'
      ? customer.invoice_settings.default_payment_method
      : null;
  if (defaultPm) return defaultPm;
  const pms = await stripe.paymentMethods.list({ customer: customerId, type: 'card', limit: 1 });
  return pms.data[0]?.id ?? null;
}
