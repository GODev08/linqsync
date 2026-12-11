import type { BidStatus } from '../../types/database';
import { BID_STATUS_LABELS } from '../../lib/constants';
import { getBidStatusColor } from '../../lib/utils';

type Props = {
  status: BidStatus;
  className?: string;
};

export function BidStatusBadge({ status, className = '' }: Props) {
  return (
    <span className={`badge ${getBidStatusColor(status)} ${className}`.trim()}>
      {BID_STATUS_LABELS[status] ?? status}
    </span>
  );
}
