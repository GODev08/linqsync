export type CollaborationStage =
  | 'brief'
  | 'expressions'
  | 'qualify'
  | 'shortlist'
  | 'award';

export const COLLABORATION_STAGES: {
  id: CollaborationStage;
  name: string;
  order: number;
}[] = [
  { id: 'brief', name: 'Brief', order: 1 },
  { id: 'expressions', name: 'Expressions', order: 2 },
  { id: 'qualify', name: 'Qualification', order: 3 },
  { id: 'shortlist', name: 'Shortlist', order: 4 },
  { id: 'award', name: 'Award', order: 5 },
];

export function stageLabel(id: CollaborationStage): string {
  return COLLABORATION_STAGES.find((s) => s.id === id)?.name ?? id;
}

export function bidStageBadge(status: string): { label: string; className: string } {
  switch (status) {
    case 'submitted':
      return { label: 'Initial review', className: 'bg-amber-50 text-amber-700' };
    case 'under_review':
      return { label: 'Reviewing specs', className: 'bg-blue-50 text-[#1A3A5C]' };
    case 'shortlisted':
      return { label: 'Ready for shortlist', className: 'bg-orange-50 text-brand-orange' };
    case 'accepted':
      return { label: 'Awarded', className: 'bg-green-50 text-[#1A6645]' };
    case 'rejected':
      return { label: 'Declined', className: 'bg-red-50 text-red-600' };
    default:
      return { label: status, className: 'bg-gray-100 text-gray-600' };
  }
}

export function pipelineStepForBid(status: string): number {
  switch (status) {
    case 'submitted':
      return 2;
    case 'under_review':
      return 3;
    case 'shortlisted':
      return 4;
    case 'accepted':
      return 5;
    default:
      return 1;
  }
}
