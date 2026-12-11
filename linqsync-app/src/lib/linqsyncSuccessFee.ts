/** Suggested LinqSync success fee % bands by total referral commission (USD). */
export type SuccessFeeBand = {
  id: string;
  commissionRangeLabel: string;
  feeRangeLabel: string;
  minCents: number;
  maxCents: number | null;
  suggestedMinPct: number;
  suggestedMaxPct: number;
  contactRequired?: boolean;
};

export const SUCCESS_FEE_BANDS: SuccessFeeBand[] = [
  {
    id: 'under_1k',
    commissionRangeLabel: 'Under $1,000',
    feeRangeLabel: '8–10%',
    minCents: 0,
    maxCents: 99_999,
    suggestedMinPct: 8,
    suggestedMaxPct: 10,
  },
  {
    id: '1k_5k',
    commissionRangeLabel: '$1,000 – $5,000',
    feeRangeLabel: '5–8%',
    minCents: 100_000,
    maxCents: 499_999,
    suggestedMinPct: 5,
    suggestedMaxPct: 8,
  },
  {
    id: '5k_20k',
    commissionRangeLabel: '$5,000 – $20,000',
    feeRangeLabel: '3–5%',
    minCents: 500_000,
    maxCents: 1_999_999,
    suggestedMinPct: 3,
    suggestedMaxPct: 5,
  },
  {
    id: '20k_100k',
    commissionRangeLabel: '$20,000 – $100,000',
    feeRangeLabel: '2–3%',
    minCents: 2_000_000,
    maxCents: 10_000_000,
    suggestedMinPct: 2,
    suggestedMaxPct: 3,
  },
  {
    id: 'over_100k',
    commissionRangeLabel: 'Over $100,000',
    feeRangeLabel: 'Contact LinqSync',
    minCents: 10_000_001,
    maxCents: null,
    suggestedMinPct: 0,
    suggestedMaxPct: 0,
    contactRequired: true,
  },
];

export function successFeeBandForCommission(totalCents: number): SuccessFeeBand {
  const cents = Math.max(0, Math.round(totalCents));
  if (cents >= 10_000_001) return SUCCESS_FEE_BANDS[4];
  if (cents >= 2_000_000) return SUCCESS_FEE_BANDS[3];
  if (cents >= 500_000) return SUCCESS_FEE_BANDS[2];
  if (cents >= 100_000) return SUCCESS_FEE_BANDS[1];
  return SUCCESS_FEE_BANDS[0];
}

export function defaultSuggestedFeePct(totalCents: number): number | null {
  const band = successFeeBandForCommission(totalCents);
  if (band.contactRequired) return null;
  return Math.round((band.suggestedMinPct + band.suggestedMaxPct) / 2);
}

export function suggestedFeeRangeLabel(band: SuccessFeeBand): string {
  if (band.contactRequired) return 'Contact LinqSync to negotiate';
  return band.feeRangeLabel;
}

export const FEE_AGREEMENT_TEXT =
  'By publishing this project brief I agree that if a professional hired for this project was introduced through the LinqSync platform, LinqSync is entitled to a variable success fee negotiated at the time of posting. This agreement is binding upon acceptance.';
