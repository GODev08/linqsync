import type { CommissionSplit } from './commission';
import {
  DEFAULT_BRIEF_CHUNKS,
  DEFAULT_PROJECT_DETAILS,
  type AuthorityType,
  type BriefChunkDraft,
  type ProjectDetailsForm,
  type WizardStep,
} from './postWizard';

const DRAFT_VERSION = 1;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type PostWizardDraft = {
  version: number;
  savedAt: string;
  step: WizardStep;
  details: ProjectDetailsForm;
  chunks: BriefChunkDraft[];
  includeCommission: boolean;
  commission: CommissionSplit;
  linqsyncFeePct: number | null;
  useSuggestedFee: boolean;
  attachmentPaths: string[];
  authorityType: AuthorityType | null;
  authorityDeclared: boolean;
  feeAgreementAccepted: boolean;
  authorityDocName: string | null;
  queuedInvites: { contact: string; role: string }[];
};

function storageKey(userId: string): string {
  return `linqsync_post_wizard_draft_v${DRAFT_VERSION}_${userId}`;
}

function isWizardStep(n: unknown): n is WizardStep {
  return n === 1 || n === 2 || n === 3 || n === 4;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function parseDraft(raw: string): PostWizardDraft | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed) || parsed.version !== DRAFT_VERSION) return null;
    if (typeof parsed.savedAt !== 'string') return null;
    if (Date.now() - new Date(parsed.savedAt).getTime() > MAX_AGE_MS) return null;
    if (!isWizardStep(parsed.step)) return null;
    if (!isRecord(parsed.details) || !Array.isArray(parsed.chunks)) return null;

    return {
      version: DRAFT_VERSION,
      savedAt: parsed.savedAt,
      step: parsed.step,
      details: { ...DEFAULT_PROJECT_DETAILS, ...(parsed.details as ProjectDetailsForm) },
      chunks: (parsed.chunks as BriefChunkDraft[]).length
        ? (parsed.chunks as BriefChunkDraft[])
        : DEFAULT_BRIEF_CHUNKS,
      includeCommission: !!parsed.includeCommission,
      commission: isRecord(parsed.commission)
        ? (parsed.commission as CommissionSplit)
        : { totalCents: 0, referrerPct: 70, uplinePct: 20, platformPct: 10 },
      linqsyncFeePct:
        typeof parsed.linqsyncFeePct === 'number' || parsed.linqsyncFeePct === null
          ? (parsed.linqsyncFeePct as number | null)
          : null,
      useSuggestedFee: parsed.useSuggestedFee !== false,
      attachmentPaths: Array.isArray(parsed.attachmentPaths)
        ? (parsed.attachmentPaths as string[])
        : [],
      authorityType: (parsed.authorityType as AuthorityType | null) ?? null,
      authorityDeclared: !!parsed.authorityDeclared,
      feeAgreementAccepted: !!parsed.feeAgreementAccepted,
      authorityDocName: typeof parsed.authorityDocName === 'string' ? parsed.authorityDocName : null,
      queuedInvites: Array.isArray(parsed.queuedInvites)
        ? (parsed.queuedInvites as { contact: string; role: string }[])
        : [],
    };
  } catch {
    return null;
  }
}

export function loadPostWizardDraft(userId: string): PostWizardDraft | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return null;
    return parseDraft(raw);
  } catch {
    return null;
  }
}

export function savePostWizardDraft(userId: string, draft: Omit<PostWizardDraft, 'version' | 'savedAt'>): void {
  if (!userId) return;
  try {
    const payload: PostWizardDraft = {
      version: DRAFT_VERSION,
      savedAt: new Date().toISOString(),
      ...draft,
    };
    localStorage.setItem(storageKey(userId), JSON.stringify(payload));
  } catch {
    /* quota or private mode */
  }
}

export function clearPostWizardDraft(userId: string): void {
  if (!userId) return;
  try {
    localStorage.removeItem(storageKey(userId));
  } catch {
    /* ignore */
  }
}

export function draftHasContent(draft: PostWizardDraft): boolean {
  if (draft.step > 1) return true;
  if (draft.details.title.trim() || draft.details.description.trim()) return true;
  if (draft.chunks.some((c) => c.body.trim())) return true;
  if (draft.includeCommission && draft.commission.totalCents > 0) return true;
  if (draft.attachmentPaths.length > 0) return true;
  if (draft.queuedInvites.length > 0) return true;
  return false;
}
