import { useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useAuthStore } from '../../store/authStore';
import { acceptInvite, declineInvite, type ReceivedInvite } from '../../lib/invites';
import { formatDate, formatInvitedRole } from '../../lib/utils';
import { SubmitBidModal } from '../bids/SubmitBidModal';

const STATE_BADGE: Record<ReceivedInvite['state'], { label: string; tone: string }> = {
  open: { label: 'Waiting for your answer', tone: 'badge-warning' },
  joined: { label: 'Accepted', tone: 'badge-success' },
  declined: { label: 'Declined', tone: 'badge-gray' },
  expired: { label: 'Expired', tone: 'badge-gray' },
};

type Props = { invites: ReceivedInvite[]; onChanged: () => Promise<void> | void };

/** Invites sent to the signed-in member: accept, decline, then bid. */
export function ReceivedInvites({ invites, onChanged }: Props) {
  const { user } = useAuthStore();
  const [busy, setBusy] = useState(false);
  const [bidding, setBidding] = useState<ReceivedInvite | null>(null);

  if (!user || invites.length === 0) return null;

  const answer = async (invite: ReceivedInvite, accept: boolean) => {
    setBusy(true);
    const result = accept ? await acceptInvite(invite.token) : await declineInvite(invite.token);
    if (!result.ok) toast.error(result.error, { duration: 7000 });
    else if (accept) toast.success(`You joined ${invite.project_title}. You can bid on it now.`);
    else toast.success('Invite declined');
    await onChanged();
    setBusy(false);
  };

  return (
    <section className="card card-body shadow-sm mb-6">
      <h2 className="text-sm font-semibold text-gray-900">Invites you received</h2>
      <ul className="divide-y divide-gray-100 mt-1">
        {invites.map((inv) => (
          <li key={inv.token} className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-gray-900">{inv.project_title}</p>
              <p className="text-sm text-gray-500 mt-0.5">
                {inv.sender_name} invited you as {formatInvitedRole(inv.role)}
                {inv.project_location ? ` · ${inv.project_location}` : ''}
              </p>
              {inv.message && <p className="text-sm text-gray-600 mt-1 whitespace-pre-wrap">{inv.message}</p>}
              <p className="text-xs text-gray-400 mt-1">
                Sent {formatDate(inv.created_at)}
                {inv.state === 'expired' && ` · Ask ${inv.sender_name} for a new invite`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className={STATE_BADGE[inv.state].tone}>{STATE_BADGE[inv.state].label}</span>
              {inv.share_token && inv.state !== 'declined' && (
                <Link to={`/brief/${inv.share_token}`} className="btn-secondary btn-sm">View brief</Link>
              )}
              {inv.state === 'open' && (
                <>
                  <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => void answer(inv, false)}>
                    Decline
                  </button>
                  <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void answer(inv, true)}>
                    Accept
                  </button>
                </>
              )}
              {inv.can_bid && (
                <button type="button" className="btn-primary btn-sm" onClick={() => setBidding(inv)}>Submit bid</button>
              )}
              {inv.has_bid && inv.state === 'joined' && (
                <Link to="/bids" className="text-xs font-semibold text-primary-600 hover:underline">See your bid</Link>
              )}
            </div>
          </li>
        ))}
      </ul>

      {bidding && (
        <SubmitBidModal
          open
          projectId={bidding.project_id}
          projectTitle={bidding.project_title}
          shareToken={bidding.share_token}
          bidderId={user.id}
          onClose={() => setBidding(null)}
          onSubmitted={() => {
            setBidding(null);
            void onChanged();
          }}
        />
      )}
    </section>
  );
}
