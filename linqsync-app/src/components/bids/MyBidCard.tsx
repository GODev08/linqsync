import { Link } from 'react-router-dom';
import type { BidStatus } from '../../types/database';
import type { BidWithProject } from '../../lib/bids';
import { withdrawBid } from '../../lib/bids';
import { formatCurrency, formatDate } from '../../lib/utils';
import { BidStatusBadge } from './BidStatusBadge';
import toast from 'react-hot-toast';

type Props = {
  bid: BidWithProject;
  onUpdated?: (bidId: string, status: BidStatus) => void;
};

export function MyBidCard({ bid, onUpdated }: Props) {
  const canWithdraw = !['withdrawn', 'accepted', 'rejected'].includes(bid.status);

  const handleWithdraw = async () => {
    if (!confirm('Withdraw this bid? The project owner will no longer see it as active.')) return;
    const result = await withdrawBid(bid.id);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success('Bid withdrawn');
    onUpdated?.(bid.id, 'withdrawn');
  };

  return (
    <article className="card card-body shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
        <div>
          <Link
            to={`/projects/${bid.project_id}`}
            className="font-semibold text-gray-900 hover:text-primary-600"
          >
            {bid.project?.title ?? 'Project'}
          </Link>
          {bid.project?.location && (
            <p className="text-xs text-gray-500 mt-0.5">{bid.project.location}</p>
          )}
          <p className="text-xs text-gray-400 mt-1">Submitted {formatDate(bid.created_at)}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {bid.amount != null && (
            <span className="font-bold text-gray-900">{formatCurrency(Number(bid.amount))}</span>
          )}
          <BidStatusBadge status={bid.status} />
        </div>
      </div>
      {bid.proposal && (
        <p className="mt-3 text-sm text-gray-600 line-clamp-3">{bid.proposal}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Link to={`/projects/${bid.project_id}`} className="btn-secondary btn-sm text-xs">
          View project
        </Link>
        {canWithdraw && (
          <button type="button" onClick={handleWithdraw} className="btn-secondary btn-sm text-xs text-red-600">
            Withdraw bid
          </button>
        )}
      </div>
    </article>
  );
}
