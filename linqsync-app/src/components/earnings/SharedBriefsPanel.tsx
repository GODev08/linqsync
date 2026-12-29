import { useState } from 'react';
import type { SharedBrief } from '../../lib/earnings';
import { ClaimCommissionModal } from '../commission/ClaimCommissionModal';

export function SharedBriefsPanel({ briefs, onClaimed }: { briefs: SharedBrief[]; onClaimed: () => void }) {
  const [claiming, setClaiming] = useState<SharedBrief | null>(null);

  if (briefs.length === 0) {
    return (
      <p className="text-sm text-gray-500">
        None yet. With Tier 2, use Share under Discover → Open commissions to copy your own tracked link.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-gray-500 uppercase tracking-wide border-b border-gray-200">
            <th className="py-2 pr-4 font-semibold">Brief</th>
            <th className="py-2 px-4 font-semibold text-right">Opens</th>
            <th className="py-2 px-4 font-semibold text-right">Responses</th>
            <th className="py-2 px-4 font-semibold text-right">Bids</th>
            <th className="py-2 pl-4"><span className="sr-only">Claim</span></th>
          </tr>
        </thead>
        <tbody>
          {briefs.map((b) => (
            <tr key={b.tag} className="border-b border-gray-100 last:border-0">
              <td className="py-2.5 pr-4 text-gray-900">{b.project_title}</td>
              <td className="py-2.5 px-4 text-right tabular-nums">{b.click_count}</td>
              <td className="py-2.5 px-4 text-right tabular-nums">{b.response_count}</td>
              <td className="py-2.5 px-4 text-right tabular-nums">{b.bid_count}</td>
              <td className="py-2.5 pl-4 text-right">
                {b.can_claim && (
                  <button type="button" className="btn-secondary btn-sm whitespace-nowrap" onClick={() => setClaiming(b)}>
                    Claim commission
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {claiming && (
        <ClaimCommissionModal
          projectId={claiming.project_id}
          projectTitle={claiming.project_title}
          commissionCents={claiming.commission_cents ?? 0}
          onClose={() => setClaiming(null)}
          onSubmitted={() => {
            setClaiming(null);
            onClaimed();
          }}
        />
      )}
    </div>
  );
}
