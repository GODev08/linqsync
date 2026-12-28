import { Link } from 'react-router-dom';
import { MessageSquare, ExternalLink } from 'lucide-react';
import type { BidStatus } from '../../types/database';
import type { BidWithBidderProfile } from '../../lib/bids';
import { OWNER_BID_STATUSES, updateBidStatus } from '../../lib/bids';
import { formatCurrency, formatDate, getRoleLabel } from '../../lib/utils';
import { Avatar } from '../ui/Avatar';
import { BidStatusBadge } from './BidStatusBadge';
import toast from 'react-hot-toast';

type Props = {
  bid: BidWithBidderProfile;
  projectTitle?: string;
  showProjectLink?: boolean;
  isOwner: boolean;
  onUpdated?: (bidId: string, status: BidStatus) => void;
};

export function BidReviewCard({
  bid,
  projectTitle,
  showProjectLink = true,
  isOwner,
  onUpdated,
}: Props) {
  const handleStatus = async (status: BidStatus) => {
    const result = await updateBidStatus(bid.id, status);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(`Marked as ${status.replace('_', ' ')}`);
    onUpdated?.(bid.id, status);
  };

  return (
    <article className="card card-body shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <Avatar src={bid.bidder?.avatar_url} name={bid.bidder?.full_name ?? 'Bidder'} size="md" />
          <div className="min-w-0">
            <p className="font-semibold text-gray-900">{bid.bidder?.full_name ?? 'Member'}</p>
            <p className="text-xs text-gray-500">
              {bid.bidder?.role ? getRoleLabel(bid.bidder.role as never) : '—'}
              {bid.bidder?.firm_name ? ` · ${bid.bidder.firm_name}` : ''}
            </p>
            {projectTitle && showProjectLink && (
              <Link
                to={`/projects/${bid.project_id}`}
                className="text-xs text-primary-600 font-medium hover:underline mt-1 inline-block"
              >
                {projectTitle}
              </Link>
            )}
            <p className="text-xs text-gray-400 mt-1">Submitted {formatDate(bid.created_at)}</p>
            {bid.referrer && (
              <p className="text-xs text-gray-500 mt-0.5">Referred by {bid.referrer.full_name}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {bid.amount != null && (
            <span className="text-lg font-bold text-gray-900">{formatCurrency(Number(bid.amount))}</span>
          )}
          <BidStatusBadge status={bid.status} />
        </div>
      </div>

      {bid.proposal && (
        <p className="mt-4 text-sm text-gray-600 leading-relaxed whitespace-pre-wrap border-t border-gray-100 pt-4">
          {bid.proposal}
        </p>
      )}

      {isOwner && bid.status !== 'withdrawn' && (
        <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap gap-2">
          {OWNER_BID_STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => handleStatus(s)}
              className={`btn-secondary btn-sm text-xs capitalize ${
                bid.status === s ? 'ring-2 ring-primary-400 text-primary-700' : ''
              }`}
            >
              {s.replace('_', ' ')}
            </button>
          ))}
          <Link
            to={`/messages?to=${bid.bidder_id}&project=${bid.project_id}&tab=project`}
            className="btn-secondary btn-sm text-xs ml-auto"
          >
            <MessageSquare size={13} /> Message
          </Link>
          {showProjectLink && (
            <Link to={`/projects/${bid.project_id}`} className="btn-secondary btn-sm text-xs">
              <ExternalLink size={13} /> Collaboration room
            </Link>
          )}
        </div>
      )}
    </article>
  );
}
