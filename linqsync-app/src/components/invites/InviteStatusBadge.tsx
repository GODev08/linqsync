import { INVITE_STATUS_LABELS } from '../../lib/constants';
import { getInviteStatusColor } from '../../lib/utils';

type DisplayStatus = keyof typeof INVITE_STATUS_LABELS;

export function InviteStatusBadge({ status }: { status: string }) {
  const key = status as DisplayStatus;
  const label = INVITE_STATUS_LABELS[key] ?? status;
  return <span className={`badge ${getInviteStatusColor(status)}`}>{label}</span>;
}
