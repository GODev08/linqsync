import type { User } from '../types/database';

export type MembershipTier = 'tier_1' | 'tier_2';

export const TIER_2_ANNUAL_LABEL = '$250';
export const TIER_2_ANNUAL_CENTS = 25_000;

export function isTier2(user: User | null | undefined): boolean {
  if (!user || user.membership_tier !== 'tier_2') return false;
  if (!user.tier_2_expires_at) return true;
  return new Date(user.tier_2_expires_at).getTime() > Date.now();
}

export function tierLabel(user: User | null | undefined): string {
  return isTier2(user) ? 'Tier 2 — Commission access' : 'Tier 1 — Free';
}
