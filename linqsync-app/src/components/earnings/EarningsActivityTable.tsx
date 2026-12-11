import type { ReferralEarning } from '../../types/database';
import { formatCurrency, formatDate } from '../../lib/utils';
import { centsToUsd } from '../../lib/earnings';

function statusBadge(status: ReferralEarning['status']) {
  if (status === 'paid') return <span className="badge-success font-semibold">Paid</span>;
  if (status === 'pending') return <span className="badge-warning font-semibold">Pending</span>;
  return <span className="badge-gray">{status}</span>;
}

type Props = {
  earnings: ReferralEarning[];
};

export function EarningsActivityTable({ earnings }: Props) {
  if (earnings.length === 0) {
    return (
      <p className="text-sm text-gray-500 py-8 text-center">
        Earnings appear when your referral network generates qualifying activity.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-slate-900 text-white text-left">
            <th className="px-4 py-3 font-semibold">From</th>
            <th className="px-4 py-3 font-semibold">Level</th>
            <th className="px-4 py-3 font-semibold">Rate</th>
            <th className="px-4 py-3 font-semibold">Earned</th>
            <th className="px-4 py-3 font-semibold">Status</th>
            <th className="px-4 py-3 font-semibold text-right">Date</th>
          </tr>
        </thead>
        <tbody>
          {earnings.map((e, idx) => (
            <tr key={e.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
              <td className="px-4 py-3 font-medium text-gray-800">
                {e.subscriber?.full_name ?? 'Member'}
              </td>
              <td className="px-4 py-3 text-blue-600 font-semibold text-xs">L{e.level}</td>
              <td className="px-4 py-3 text-gray-600">{e.rate_pct}%</td>
              <td className="px-4 py-3 font-bold">{formatCurrency(centsToUsd(e.earned_cents))}</td>
              <td className="px-4 py-3">{statusBadge(e.status)}</td>
              <td className="px-4 py-3 text-right text-xs text-gray-500">
                {formatDate(e.earned_at, { month: 'short', day: 'numeric' })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
