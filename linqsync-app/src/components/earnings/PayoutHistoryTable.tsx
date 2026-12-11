import type { ReferralPayout } from '../../types/database';
import { formatCurrency, formatDate } from '../../lib/utils';
import { centsToUsd } from '../../lib/earnings';
import { Wallet } from 'lucide-react';

function statusBadge(status: ReferralPayout['status']) {
  switch (status) {
    case 'paid':
      return <span className="badge-success font-semibold">Paid</span>;
    case 'pending':
    case 'approved':
      return <span className="badge-warning font-semibold">{status === 'approved' ? 'Approved' : 'Pending'}</span>;
    case 'failed':
      return <span className="badge bg-red-50 text-red-700 font-semibold">Failed</span>;
    default:
      return <span className="badge-gray">{status}</span>;
  }
}

type Props = {
  payouts: ReferralPayout[];
};

export function PayoutHistoryTable({ payouts }: Props) {
  if (payouts.length === 0) {
    return (
      <div className="py-10 text-center text-gray-500">
        <Wallet size={28} className="mx-auto text-gray-300 mb-2" />
        <p className="font-medium text-gray-700">No payouts yet</p>
        <p className="text-sm mt-1">
          Monthly batches pay out pending earnings when you reach the minimum threshold and Connect is set up.
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-slate-900 text-white text-left">
            <th className="px-4 py-3 font-semibold">Period</th>
            <th className="px-4 py-3 font-semibold">Amount</th>
            <th className="px-4 py-3 font-semibold">Status</th>
            <th className="px-4 py-3 font-semibold">Paid</th>
            <th className="px-4 py-3 font-semibold hidden md:table-cell">Transfer</th>
          </tr>
        </thead>
        <tbody>
          {payouts.map((p, idx) => (
            <tr key={p.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
              <td className="px-4 py-3 text-gray-800">
                {formatDate(p.period_start, { month: 'short', day: 'numeric' })}
                {' – '}
                {formatDate(p.period_end, { month: 'short', day: 'numeric', year: 'numeric' })}
              </td>
              <td className="px-4 py-3 font-bold text-brand-orange">
                {formatCurrency(centsToUsd(p.total_cents))}
              </td>
              <td className="px-4 py-3">{statusBadge(p.status)}</td>
              <td className="px-4 py-3 text-gray-500 text-xs">
                {p.paid_at
                  ? formatDate(p.paid_at, { month: 'short', day: 'numeric', year: 'numeric' })
                  : p.approved_at
                    ? `Approved ${formatDate(p.approved_at, { month: 'short', day: 'numeric' })}`
                    : '—'}
              </td>
              <td className="px-4 py-3 text-xs text-gray-400 font-mono hidden md:table-cell truncate max-w-[140px]">
                {p.stripe_transfer_id ?? (p.failure_message ? `Error: ${p.failure_message}` : '—')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
