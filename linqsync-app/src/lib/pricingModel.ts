import { TIER_2_ANNUAL_LABEL } from './tier';

/** Two-tier platform pricing — Tier 1 free forever, Tier 2 annual commission access. */
export const PRICING = {
  tier1Label: 'Tier 1 — Free forever',
  tier1Description: 'Join, post projects, share your card, respond to invites, and browse Discover at no cost.',
  tier2Label: 'Tier 2 — Commission access',
  tier2PriceLabel: TIER_2_ANNUAL_LABEL,
  tier2Description: `One-time ${TIER_2_ANNUAL_LABEL} annual service agreement to participate in the commission economy — promote projects, earn referral fees, and attach commissions to your briefs.`,
  successFeeNote: 'Variable LinqSync success fee negotiated when you post (see commission builder).',
} as const;

export const TIER_1_INCLUDED = [
  'Join and create your professional card',
  'Post project briefs for free',
  'Share card and brief links',
  'Respond to invites',
  'Browse the Discover feed',
  'Project messaging and collaboration',
] as const;

export const TIER_2_INCLUDED = [
  'Everything in Tier 1',
  'Attach referral commissions to briefs',
  'Promote other members\' projects',
  'Earn commissions on platform-introduced hires',
  'Commission claims and Stripe Connect payouts',
] as const;
