// Stripe Connect Express — international recipient onboarding (transfers capability).

import type Stripe from 'https://esm.sh/stripe@14?target=deno';
import type { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

export async function ensureConnectAccount(
  stripe: Stripe,
  admin: ReturnType<typeof createClient>,
  profile: { id: string; email: string; stripe_connect_account_id?: string | null },
  country: string,
): Promise<string> {
  const countryCode = country.toUpperCase();

  if (profile.stripe_connect_account_id) {
    try {
      const existing = await stripe.accounts.retrieve(profile.stripe_connect_account_id);
      if (!existing.deleted) {
        if (existing.country && existing.country !== countryCode) {
          console.warn(
            `[Connect] Account ${existing.id} country ${existing.country} differs from requested ${countryCode}`,
          );
        }
        return existing.id;
      }
    } catch {
      /* create new below */
    }
  }

  const account = await stripe.accounts.create({
    type: 'express',
    country: countryCode,
    email: profile.email,
    business_type: 'individual',
    capabilities: {
      transfers: { requested: true },
    },
    settings: {
      payouts: {
        schedule: { interval: 'manual' },
      },
    },
    metadata: {
      supabase_user_id: profile.id,
    },
  });

  const { error } = await admin
    .from('users')
    .update({
      stripe_connect_account_id: account.id,
      updated_at: new Date().toISOString(),
    })
    .eq('id', profile.id);

  if (error) {
    console.error('[Connect] Failed to save stripe_connect_account_id:', error.message);
  }

  return account.id;
}

export async function createConnectOnboardingLink(
  stripe: Stripe,
  accountId: string,
  appUrl: string,
): Promise<string> {
  const link = await stripe.accountLinks.create({
    account: accountId,
    refresh_url: `${appUrl}/earnings?connect=refresh`,
    return_url: `${appUrl}/earnings?connect=return`,
    type: 'account_onboarding',
  });
  return link.url;
}
