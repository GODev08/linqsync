import { useState } from 'react';
import toast from 'react-hot-toast';
import { approveClaim, payClaim, rejectClaim, type ClaimStatus, type ProjectClaim } from '../../lib/claims';
import { formatUsdFromCents } from '../../lib/commission';
import { formatDate, getRoleLabel } from '../../lib/utils';
import { Modal } from '../ui/Modal';
import { ReasonModal } from '../commission/ReasonModal';

/** A response or bid that came through the claiming member's tracked link. */
export type ReferredActivity = {
  id: string;
  referrerId: string;
  name: string;
  email: string | null;
  kind: 'responded' | 'bid';
  at: string;
};

type Props = {
  claims: ProjectClaim[];
  activity: ReferredActivity[];
  onChanged: () => Promise<void> | void;
};

const STATUS: Record<ClaimStatus, { label: string; tone: string }> = {
  pending: { label: 'Needs your review', tone: 'badge-warning' },
  approved: { label: 'Approved, not paid yet', tone: 'badge-primary' },
  charging: { label: 'Payment in progress', tone: 'badge-primary' },
  paid: { label: 'Paid', tone: 'badge-success' },
  rejected: { label: 'Rejected', tone: 'badge-error' },
  disputed: { label: 'Disputed', tone: 'badge-warning' },
};

export function ClaimsReviewPanel({ claims, activity, onChanged }: Props) {
  const [rejecting, setRejecting] = useState<ProjectClaim | null>(null);
  const [paying, setPaying] = useState<ProjectClaim | null>(null);
  const [busy, setBusy] = useState(false);

  if (claims.length === 0) return null;

  const approve = async (claim: ProjectClaim) => {
    setBusy(true);
    const result = await approveClaim(claim.id);
    if (result.ok) toast.success('Claim approved. You can pay it now.');
    else toast.error(result.error, { duration: 7000 });
    await onChanged();
    setBusy(false);
  };

  const pay = async (claim: ProjectClaim) => {
    setBusy(true);
    const result = await payClaim(claim.id);
    if (!result.ok) {
      toast.error(result.error, { duration: 9000 });
    } else {
      toast.success(
        result.distributed
          ? 'Paid. The commission is on its way.'
          : 'Paid. The commission goes out as soon as the payout account is set up.',
        { duration: 7000 },
      );
      setPaying(null);
    }
    await onChanged();
    setBusy(false);
  };

  const upline = paying?.upline_cents_actual ?? 0;
  const payName = paying?.referrer?.full_name ?? 'the referring member';

  return (
    <section className="mb-5 bg-white border border-[#E0DBD0] rounded-xl p-4 md:p-5">
      <h2 className="font-bold text-gray-900">Referral commission claims</h2>
      <p className="text-xs text-gray-500 mt-1">
        Approve a claim only if this member really introduced the person you hired. Nothing is charged until you press Pay.
      </p>

      {claims.map((c) => {
        const mine = activity.filter((a) => a.referrerId === c.referrer_id);
        const open = c.status === 'pending' || c.status === 'disputed';
        return (
          <article key={c.id} className="mt-4 pt-4 border-t border-[#E0DBD0]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p className="text-sm text-gray-800">
                <strong>{c.referrer?.full_name ?? 'A member'}</strong> says they referred{' '}
                <strong>{c.referred_name}</strong>
                {c.referred_role ? `, ${getRoleLabel(c.referred_role)}` : ''} ({c.referred_email})
              </p>
              <span className={STATUS[c.status].tone}>{STATUS[c.status].label}</span>
            </div>
            {c.evidence_notes && (
              <p className="text-sm text-gray-600 mt-2 whitespace-pre-wrap">{c.evidence_notes}</p>
            )}

            {open && (
              <div className="mt-3 rounded-lg bg-[#F7F5F0] px-3 py-2.5 text-xs text-gray-700">
                <p className="font-semibold mb-1">What came through this member&apos;s tracked link</p>
                {mine.length === 0 ? (
                  <p>Nothing was recorded. Check with them before you approve.</p>
                ) : (
                  <ul className="space-y-0.5">
                    {mine.map((a) => (
                      <li key={a.id}>
                        {a.name} {a.kind === 'bid' ? 'sent a bid' : 'responded'} on {formatDate(a.at)}
                        {a.email && a.email.toLowerCase() === c.referred_email?.toLowerCase() && (
                          <strong className="text-[#1A6645]"> · same email as this claim</strong>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {open && (
                <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void approve(c)}>
                  {c.status === 'disputed' ? 'Approve after all' : 'Approve'}
                </button>
              )}
              {c.status === 'pending' && (
                <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => setRejecting(c)}>
                  Reject
                </button>
              )}
              {c.status === 'approved' && (
                <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => setPaying(c)}>
                  Pay {formatUsdFromCents(c.total_cents)}
                </button>
              )}
            </div>
          </article>
        );
      })}

      {rejecting && (
        <ReasonModal
          title="Reject this claim"
          label={`Why? ${rejecting.referrer?.full_name ?? 'The member'} will see your answer.`}
          submitLabel="Reject claim"
          onClose={() => setRejecting(null)}
          onSubmit={async (text) => {
            const result = await rejectClaim(rejecting.id, text);
            if (!result.ok) toast.error(result.error);
            else toast.success('Claim rejected');
            await onChanged();
            return result.ok;
          }}
        />
      )}

      {paying && (
        <Modal open onClose={() => { if (!busy) setPaying(null); }} title="Pay this commission" size="md">
          <p className="text-sm text-gray-700">
            Your saved card will be charged <strong>{formatUsdFromCents(paying.total_cents)}</strong> now.
          </p>
          <dl className="mt-4 text-sm divide-y divide-gray-100 border-y border-gray-100">
            {[
              [payName, paying.referrer_cents],
              ...(upline > 0 ? [[`The member who recruited ${payName}`, upline] as const] : []),
              ['LinqSync fee', paying.total_cents - paying.referrer_cents - upline],
            ].map(([label, cents]) => (
              <div key={String(label)} className="flex justify-between py-2">
                <dt className="text-gray-600">{label}</dt>
                <dd className="font-semibold tabular-nums">{formatUsdFromCents(Number(cents))}</dd>
              </div>
            ))}
          </dl>
          <div className="flex justify-end gap-2 mt-5">
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => setPaying(null)}>Cancel</button>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void pay(paying)}>
              {busy ? 'Paying…' : `Pay ${formatUsdFromCents(paying.total_cents)}`}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
