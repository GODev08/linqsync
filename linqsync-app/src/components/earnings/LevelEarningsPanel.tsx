import type { CommissionRate, DownlineSummaryRow, ReferralDashboardRow } from '../../types/database';
import { formatCurrency } from '../../lib/utils';
import { centsToUsd } from '../../lib/earnings';

type Props = {
  rates: CommissionRate[];
  downline: DownlineSummaryRow[];
  levelStats: ReferralDashboardRow[];
};

export function LevelEarningsPanel({ rates, downline, levelStats }: Props) {
  const levels = [1, 2, 3, 4, 5];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
      {levels.map((level) => {
        const rate = rates.find((r) => r.level === level);
        const summary = downline.find((d) => d.level === level);
        const stats = levelStats.find((s) => s.level === level);

        return (
          <div key={level} className="card card-body shadow-sm border border-gray-100">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">
                Level {level}
              </span>
              {rate && (
                <span className="text-xs font-semibold text-primary-600">{rate.rate_pct}%</span>
              )}
            </div>
            <p className="text-2xl font-black text-gray-900 mb-1">
              {formatCurrency(centsToUsd(stats?.total_earned_cents ?? summary?.lifetime_earned_cents ?? 0))}
            </p>
            <p className="text-[10px] text-gray-400 uppercase tracking-wide mb-3">Lifetime earned</p>
            <dl className="space-y-1 text-xs">
              <div className="flex justify-between">
                <dt className="text-gray-500">Recruits</dt>
                <dd className="font-semibold text-gray-800">{summary?.total_recruits ?? 0}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-gray-500">Active subs</dt>
                <dd className="font-semibold text-emerald-700">{summary?.active_subscribers ?? 0}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-gray-500">Pending</dt>
                <dd className="font-semibold text-amber-600">
                  {formatCurrency(centsToUsd(stats?.pending_cents ?? 0))}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-gray-500">Paid</dt>
                <dd className="font-semibold text-gray-800">
                  {formatCurrency(centsToUsd(stats?.paid_cents ?? 0))}
                </dd>
              </div>
              {stats && stats.payment_count > 0 && (
                <div className="flex justify-between pt-1 border-t border-gray-100">
                  <dt className="text-gray-500">Payments</dt>
                  <dd className="font-medium text-gray-600">{stats.payment_count}</dd>
                </div>
              )}
            </dl>
            {rate?.description && (
              <p className="text-[10px] text-gray-400 mt-2 leading-snug line-clamp-2">{rate.description}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
