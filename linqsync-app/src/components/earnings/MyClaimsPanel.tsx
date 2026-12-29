import { useState } from 'react';
import toast from 'react-hot-toast';
import { disputeClaim, type MyClaim } from '../../lib/claims';
import { formatUsdFromCents } from '../../lib/commission';
import { formatDate } from '../../lib/utils';
import { ReasonModal } from '../commission/ReasonModal';

function statusText(c: MyClaim): { label: string; tone: string } {
  switch (c.status) {
    case 'pending':
      return { label: 'Waiting for the owner', tone: 'badge-warning' };
    case 'approved':
      return { label: 'Approved, not paid yet', tone: 'badge-primary' };
    case 'charging':
      return { label: 'Payment in progress', tone: 'badge-primary' };
    case 'paid':
      return c.payout_status === 'paid'
        ? { label: 'Paid to you', tone: 'badge-success' }
        : { label: 'Ready to receive', tone: 'badge-success' };
    case 'rejected':
      return { label: 'Rejected', tone: 'badge-error' };
    case 'disputed':
      return { label: 'Disputed, waiting for the owner', tone: 'badge-warning' };
  }
}

export function MyClaimsPanel({ claims, onChanged }: { claims: MyClaim[]; onChanged: () => void }) {
  const [disputing, setDisputing] = useState<string | null>(null);

  return (
    <>
      <ul className="divide-y divide-gray-100">
        {claims.map((c) => {
          const status = statusText(c);
          return (
            <li key={`${c.claim_id}-${c.my_role}`} className="py-3 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900">{c.project_title}</p>
                <p className="text-xs text-gray-500">
                  {c.my_role === 'referrer'
                    ? `You referred ${c.referred_name ?? 'a professional'}`
                    : 'Your share of a referral by someone you recruited'}
                  {' · '}
                  {formatDate(c.claimed_at)}
                </p>
                {c.rejection_reason && (
                  <p className="text-xs text-gray-600 mt-1">Owner&apos;s reason: {c.rejection_reason}</p>
                )}
                {c.status === 'rejected' && (
                  <button
                    type="button"
                    onClick={() => setDisputing(c.claim_id)}
                    className="text-xs font-semibold text-primary-600 hover:underline mt-1"
                  >
                    Dispute this decision
                  </button>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className={status.tone}>{status.label}</span>
                <span className="text-sm font-bold text-gray-900 tabular-nums">{formatUsdFromCents(c.amount_cents)}</span>
              </div>
            </li>
          );
        })}
      </ul>

      {disputing && (
        <ReasonModal
          title="Dispute the owner's decision"
          label="Why should this claim be approved?"
          submitLabel="Send to the owner"
          onClose={() => setDisputing(null)}
          onSubmit={async (text) => {
            const result = await disputeClaim(disputing, text);
            if (!result.ok) {
              toast.error(result.error);
              return false;
            }
            toast.success('Sent to the owner');
            onChanged();
            return true;
          }}
        />
      )}
    </>
  );
}
