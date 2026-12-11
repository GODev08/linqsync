export type CommissionSplit = {
  totalCents: number;
  referrerPct: number;
  uplinePct: number;
  platformPct: number;
};

export function calcCommission(split: CommissionSplit) {
  const total = Math.max(0, split.totalCents);
  const referrer = Math.floor((total * split.referrerPct) / 100);
  const upline = Math.floor((total * split.uplinePct) / 100);
  const platform = Math.max(0, total - referrer - upline);

  return {
    total,
    referrer,
    upline,
    platform,
    referrerPct: split.referrerPct,
    uplinePct: split.uplinePct,
    platformPct: split.platformPct,
  };
}

export function formatUsdFromCents(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export const DEFAULT_COMMISSION: CommissionSplit = {
  totalCents: 250_000,
  referrerPct: 80,
  uplinePct: 15,
  platformPct: 5,
};
