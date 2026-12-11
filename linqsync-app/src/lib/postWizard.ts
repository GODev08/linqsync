import type { CommissionSplit } from './commission';

export type WizardStep = 1 | 2 | 3 | 4;

export type AuthorityType =
  | 'property_owner'
  | 'authorized_representative'
  | 'developer_gc'
  | 'investor_sponsor';

export const AUTHORITY_OPTIONS: {
  type: AuthorityType;
  icon: string;
  label: string;
  sub: string;
}[] = [
  {
    type: 'property_owner',
    icon: '🏠',
    label: 'Property owner',
    sub: 'I own the property or asset this project relates to',
  },
  {
    type: 'authorized_representative',
    icon: '📋',
    label: 'Authorized representative',
    sub: 'I am acting on behalf of the owner under a signed agreement',
  },
  {
    type: 'developer_gc',
    icon: '🏗️',
    label: 'Primary developer / GC',
    sub: 'I hold a development agreement or primary contract for this project',
  },
  {
    type: 'investor_sponsor',
    icon: '💼',
    label: 'Investor / sponsor',
    sub: 'I have financial authority to commission work on this project',
  },
];

export type BriefChunkDraft = {
  chunk_type: string;
  title: string;
  body: string;
  sort_order: number;
  visible_to_guests: boolean;
};

export const DEFAULT_BRIEF_CHUNKS: BriefChunkDraft[] = [
  { chunk_type: 'overview', title: 'Project overview', sort_order: 0, body: '', visible_to_guests: true },
  { chunk_type: 'budget', title: 'Budget & financing', sort_order: 1, body: '', visible_to_guests: true },
  { chunk_type: 'timeline', title: 'Timeline', sort_order: 2, body: '', visible_to_guests: true },
  { chunk_type: 'documents', title: 'Documents & drawings', sort_order: 3, body: '', visible_to_guests: true },
  { chunk_type: 'roles', title: 'Roles we are inviting', sort_order: 4, body: '', visible_to_guests: true },
  { chunk_type: 'how_to_respond', title: 'How to respond', sort_order: 5, body: '', visible_to_guests: true },
];

export type ProjectDetailsForm = {
  title: string;
  project_type: string;
  location: string;
  budget_estimate: string;
  description: string;
  roles_needed: string[];
  visibility: 'invite_only' | 'open_bids' | 'connections_only';
  bid_deadline: string;
  open_to_linqsync_partnership: boolean;
  commission_trigger: string;
  commission_audience: string;
};

export const DEFAULT_PROJECT_DETAILS: ProjectDetailsForm = {
  title: '',
  project_type: '',
  location: '',
  budget_estimate: '',
  description: '',
  roles_needed: [],
  visibility: 'invite_only',
  bid_deadline: '',
  open_to_linqsync_partnership: false,
  commission_trigger: 'contract_signing',
  commission_audience: 'member',
};

export function mergeOverviewFromDetails(
  chunks: BriefChunkDraft[],
  description: string,
): BriefChunkDraft[] {
  if (!description.trim()) return chunks;
  return chunks.map((c) =>
    c.chunk_type === 'overview' && !c.body.trim() ? { ...c, body: description.trim() } : c,
  );
}

export function syncRolesChunk(chunks: BriefChunkDraft[], roles: string[]): BriefChunkDraft[] {
  if (!roles.length) return chunks;
  const label = roles.map((r) => r.replace(/_/g, ' ')).join(', ');
  return chunks.map((c) =>
    c.chunk_type === 'roles' && !c.body.trim()
      ? { ...c, body: `Roles sought: ${label}` }
      : c,
  );
}

export function validateStep1(form: ProjectDetailsForm): string | null {
  if (!form.title.trim()) return 'Project title is required.';
  if (!form.project_type) return 'Select a project type.';
  return null;
}

export function validateStep2(chunks: BriefChunkDraft[]): string | null {
  const overview = chunks.find((c) => c.chunk_type === 'overview');
  if (!overview?.body.trim()) {
    return 'Add at least a project overview in the brief sections.';
  }
  return null;
}

export function validateStep3(
  includeCommission: boolean,
  commission: CommissionSplit,
  linqsyncFeePct: number | null,
  hasTier2: boolean,
  hasCardOnFile: boolean,
): string | null {
  if (!includeCommission) return null;
  if (!hasTier2) {
    return 'Activate Tier 2 commission access to attach a referral commission.';
  }
  if (!hasCardOnFile) {
    return 'Add a payment card on file to activate your commission.';
  }
  if (commission.totalCents <= 0) return 'Set a commission amount greater than zero.';
  if (linqsyncFeePct == null) {
    return 'Contact LinqSync to negotiate the success fee for commissions over $100,000.';
  }
  if (linqsyncFeePct <= 0 || linqsyncFeePct > 100) {
    return 'Enter a valid LinqSync success fee percentage.';
  }
  return null;
}

export function validateStep4(
  authorityType: AuthorityType | null,
  declared: boolean,
  feeAgreementAccepted: boolean,
): string | null {
  if (!authorityType) return 'Select your authority type.';
  if (!declared) return 'Check the authority declaration box to publish.';
  if (!feeAgreementAccepted) return 'Accept the LinqSync success fee agreement to publish.';
  return null;
}

export type Step4Requirement = {
  id: string;
  label: string;
  done: boolean;
};

/** UI checklist for Step 4 — publishing is free; no card or Stripe charge required. */
export function step4Requirements(
  authorityType: AuthorityType | null,
  declared: boolean,
  feeAgreementAccepted: boolean,
): Step4Requirement[] {
  return [
    { id: 'authority', label: 'Select your authority type', done: !!authorityType },
    { id: 'declaration', label: 'Confirm authority declaration', done: declared },
    { id: 'fee', label: 'Accept LinqSync success fee agreement', done: feeAgreementAccepted },
  ];
}

export function step4Ready(
  authorityType: AuthorityType | null,
  declared: boolean,
  feeAgreementAccepted: boolean,
  publishing: boolean,
): boolean {
  return step4Requirements(authorityType, declared, feeAgreementAccepted).every((r) => r.done)
    && !publishing;
}
