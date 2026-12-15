import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { X, ChevronLeft } from 'lucide-react';
import toast from 'react-hot-toast';
import { DEFAULT_COMMISSION, type CommissionSplit } from '../lib/commission';
import { defaultSuggestedFeePct } from '../lib/linqsyncSuccessFee';
import { SendInviteRow } from '../components/invites/SendInviteRow';
import { isValidInviteContact } from '../lib/invites';
import { formatInvitedRole } from '../lib/utils';
import { useCommissionAccess } from '../hooks/useCommissionAccess';
import { useHasCardOnFile } from '../hooks/useHasCardOnFile';
import { isValidInternationalLocation } from '../lib/international';
import { publishProjectBrief } from '../lib/publishProject';
import {
  DEFAULT_BRIEF_CHUNKS,
  DEFAULT_PROJECT_DETAILS,
  mergeOverviewFromDetails,
  syncRolesChunk,
  validateStep1,
  validateStep2,
  validateStep3,
  validateStep4,
  type AuthorityType,
  type BriefChunkDraft,
  type ProjectDetailsForm,
  type WizardStep,
} from '../lib/postWizard';
import {
  clearPostWizardDraft,
  draftHasContent,
  loadPostWizardDraft,
  savePostWizardDraft,
} from '../lib/postWizardDraft';
import { PostWizardStepBar } from '../components/post-wizard/PostWizardStepBar';
import { PostWizardShell } from '../components/post-wizard/PostWizardShell';
import { ProjectDetailsStep } from '../components/post-wizard/ProjectDetailsStep';
import { BriefChunksStep } from '../components/post-wizard/BriefChunksStep';
import { CommissionStep } from '../components/post-wizard/CommissionStep';
import { AuthorityConfirmationStep } from '../components/post-wizard/AuthorityConfirmationStep';
import { uploadProjectAttachment } from '../lib/projectAttachments';
import {
  hasCardSetupPending,
  refreshCardAfterCheckout,
  refreshCardAfterSetup,
  syncCardOnFile,
  refreshCardOnFileFromDb,
} from '../lib/cardSetup';
import { userHasCardOnFile } from '../lib/billing';
import { refreshTierAfterCheckout } from '../lib/payments';
import { setupError } from '../lib/setupError';

function initialWizardState(userId: string | undefined) {
  const draft = userId ? loadPostWizardDraft(userId) : null;
  if (!draft) {
    return {
      step: 1 as WizardStep,
      details: DEFAULT_PROJECT_DETAILS,
      chunks: DEFAULT_BRIEF_CHUNKS,
      includeCommission: false,
      commission: DEFAULT_COMMISSION,
      linqsyncFeePct: defaultSuggestedFeePct(DEFAULT_COMMISSION.totalCents),
      useSuggestedFee: true,
      attachmentPaths: [] as string[],
      authorityType: null as AuthorityType | null,
      authorityDeclared: false,
      feeAgreementAccepted: false,
      authorityDocName: null as string | null,
      queuedInvites: [] as { contact: string; role: string }[],
    };
  }

  return {
    step: draft.step,
    details: draft.details,
    chunks: draft.chunks,
    includeCommission: draft.includeCommission,
    commission: draft.commission,
    linqsyncFeePct: draft.linqsyncFeePct,
    useSuggestedFee: draft.useSuggestedFee,
    attachmentPaths: draft.attachmentPaths,
    authorityType: draft.authorityType,
    authorityDeclared: draft.authorityDeclared,
    feeAgreementAccepted: draft.feeAgreementAccepted,
    authorityDocName: draft.authorityDocName,
    queuedInvites: draft.queuedInvites,
  };
}

export function NewProjectPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuthStore();
  const hasTier2 = useCommissionAccess();
  const hasCardOnFile = useHasCardOnFile();
  const resumeToastShown = useRef(false);
  const checkoutReturnHandled = useRef(false);

  const [initial] = useState(() => initialWizardState(useAuthStore.getState().user?.id));

  const [step, setStep] = useState<WizardStep>(initial.step);
  const [loading, setLoading] = useState(false);
  const [continuing, setContinuing] = useState(false);
  const [attachmentPaths, setAttachmentPaths] = useState<string[]>(initial.attachmentPaths);
  const [includeCommission, setIncludeCommission] = useState(initial.includeCommission);
  const [commission, setCommission] = useState<CommissionSplit>(initial.commission);
  const [linqsyncFeePct, setLinqsyncFeePct] = useState<number | null>(initial.linqsyncFeePct);
  const [useSuggestedFee, setUseSuggestedFee] = useState(initial.useSuggestedFee);
  const [details, setDetails] = useState<ProjectDetailsForm>(initial.details);
  const [chunks, setChunks] = useState<BriefChunkDraft[]>(initial.chunks);
  const [authorityType, setAuthorityType] = useState<AuthorityType | null>(initial.authorityType);
  const [authorityDeclared, setAuthorityDeclared] = useState(initial.authorityDeclared);
  const [feeAgreementAccepted, setFeeAgreementAccepted] = useState(initial.feeAgreementAccepted);
  const [authorityDocFile, setAuthorityDocFile] = useState<File | null>(null);
  const [authorityDocName, setAuthorityDocName] = useState<string | null>(initial.authorityDocName);

  const [inviteContact, setInviteContact] = useState('');
  const [inviteRole, setInviteRole] = useState('');
  const [queuedInvites, setQueuedInvites] = useState<{ contact: string; role: string }[]>(
    initial.queuedInvites,
  );

  useEffect(() => {
    if (!user?.id || resumeToastShown.current) return;
    const draft = loadPostWizardDraft(user.id);
    if (draft && draftHasContent(draft)) {
      toast.success(`Resumed your draft — step ${draft.step} of 4.`, {
        id: 'post-draft-resume',
        duration: 5000,
      });
    }
    resumeToastShown.current = true;
  }, [user?.id]);

  useEffect(() => {
    if (checkoutReturnHandled.current) return;

    const tier2Status = searchParams.get('tier2');
    const cardStatus = searchParams.get('card');
    const sessionId = searchParams.get('session_id');

    const clearCheckoutParams = () => {
      const next = new URLSearchParams(searchParams);
      next.delete('tier2');
      next.delete('card');
      next.delete('session_id');
      setSearchParams(next, { replace: true });
    };

    if (tier2Status === 'canceled') {
      checkoutReturnHandled.current = true;
      toast('Commission activation canceled.');
      clearCheckoutParams();
      return;
    }

    if (cardStatus === 'canceled') {
      checkoutReturnHandled.current = true;
      toast('Card setup canceled.');
      clearCheckoutParams();
      return;
    }

    if (tier2Status === 'success' && sessionId) {
      checkoutReturnHandled.current = true;
      void refreshTierAfterCheckout(sessionId).then((activated) => {
        if (activated) {
          toast.success('Commission access activated! Continue with your post.');
        } else {
          toast.error('Payment received — sync Tier 2 from Billing if commission access is not active.');
        }
        clearCheckoutParams();
      });
      return;
    }

    if (cardStatus === 'success' && sessionId) {
      checkoutReturnHandled.current = true;
      void refreshCardAfterCheckout(sessionId).then((ok) => {
        if (ok) {
          toast.success('Card saved! You can continue with your commission.');
        } else {
          toast.error('Card setup did not complete. Try adding your card again.');
        }
        clearCheckoutParams();
      });
      return;
    }

    if (hasCardSetupPending() && cardStatus !== 'success') {
      checkoutReturnHandled.current = true;
      void refreshCardAfterSetup().then(({ ok }) => {
        if (ok) toast.success('Card on file confirmed.');
      });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!user?.id) return;
    const timer = window.setTimeout(() => {
      savePostWizardDraft(user.id, {
        step,
        details,
        chunks,
        includeCommission,
        commission,
        linqsyncFeePct,
        useSuggestedFee,
        attachmentPaths,
        authorityType,
        authorityDeclared,
        feeAgreementAccepted,
        authorityDocName,
        queuedInvites,
      });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [
    user?.id,
    step,
    details,
    chunks,
    includeCommission,
    commission,
    linqsyncFeePct,
    useSuggestedFee,
    attachmentPaths,
    authorityType,
    authorityDeclared,
    feeAgreementAccepted,
    authorityDocName,
    queuedInvites,
  ]);

  useEffect(() => {
    if (step !== 3 || !includeCommission || !user?.auth_id || hasCardOnFile) return;
    void refreshCardOnFileFromDb(user.auth_id);
  }, [step, includeCommission, user?.auth_id, hasCardOnFile]);

  const patchDetails = (patch: Partial<ProjectDetailsForm>) => {
    setDetails((d) => ({ ...d, ...patch }));
  };

  const goNext = async () => {
    if (continuing) return;
    if (step === 1) {
      const err = validateStep1(details);
      if (err) {
        toast.error(err);
        return;
      }
      if (details.location.trim() && !isValidInternationalLocation(details.location)) {
        toast.error('Enter a valid location (city and country, any international format).');
        return;
      }
      setChunks((prev) =>
        syncRolesChunk(mergeOverviewFromDetails(prev, details.description), details.roles_needed),
      );
    }
    if (step === 2) {
      const err = validateStep2(chunks);
      if (err) {
        toast.error(err);
        return;
      }
    }
    if (step === 3) {
      setContinuing(true);
      try {
        let cardReady = hasCardOnFile;
        if (includeCommission && hasTier2 && !cardReady && user) {
          await refreshCardOnFileFromDb(user.auth_id);
          cardReady = userHasCardOnFile(useAuthStore.getState().user);
          if (!cardReady) {
            cardReady = await syncCardOnFile(user.id, user.email);
          }
        }
        const err = validateStep3(includeCommission, commission, linqsyncFeePct, hasTier2, cardReady);
        if (err) {
          const showInlineOnly =
            includeCommission && (!hasTier2 || !cardReady);
          if (!showInlineOnly) {
            toast.error(err, { duration: 8000 });
          }
          return;
        }
      } finally {
        setContinuing(false);
      }
    }
    if (step < 4) setStep((step + 1) as WizardStep);
  };

  const goBack = () => {
    if (step > 1) setStep((step - 1) as WizardStep);
  };

  const uploadAuthorityDoc = async (): Promise<string | null> => {
    if (!authorityDocFile) return null;
    const result = await uploadProjectAttachment(authorityDocFile, user?.auth_id, 'authority');
    if ('error' in result) {
      toast.error(`Authority document upload failed: ${result.error}`, { duration: 8000 });
      return null;
    }
    return result.path;
  };

  const handlePublish = async () => {
    if (!user) return;
    const err = validateStep4(authorityType, authorityDeclared, feeAgreementAccepted);
    if (err) {
      toast.error(err);
      return;
    }

    setLoading(true);
    const authorityDocumentPath = await uploadAuthorityDoc();
    const declaredAt = new Date().toISOString();

    const result = await publishProjectBrief({
      ownerId: user.id,
      details,
      chunks,
      commission: includeCommission ? commission : null,
      includeCommission,
      linqsyncFeePct: includeCommission ? linqsyncFeePct : null,
      attachmentPaths,
      authorityType: authorityType!,
      authorityDocumentPath,
      authorityDeclaredAt: declaredAt,
      feeAgreementAccepted: true,
      feeAgreementUserId: user.id,
      feeAgreementAcceptedAt: declaredAt,
      queuedInvites,
    });

    if ('error' in result) {
      const msg = result.error.toLowerCase();
      if (msg.includes('authority') || msg.includes('column') || msg.includes('fee_agreement')) {
        toast.error(
          setupError(
            "We couldn't publish this brief. Please try again in a few minutes.",
            `Publish failed (${result.error}) — apply sql/two_tier_free_model.sql, sql/project_authority_confirmation.sql and 08_security_hardening.sql`,
          ),
          { duration: 8000 },
        );
      } else if (msg.includes('tier') || msg.includes('post_comm')) {
        toast.error(
          'Commission requires Tier 2 access. Use the banner on step 3 to activate, or publish without commission.',
          { duration: 8000 },
        );
      } else if (msg.includes('payment') || msg.includes('subscriber') || msg.includes('card')) {
        toast.error(
          'A payment card on file is required for commissions. Use the banner on step 3 to add your card.',
          { duration: 8000 },
        );
      } else {
        toast.error(result.error);
      }
      setLoading(false);
      return;
    }

    const { projectId, commWarning, inviteFailures, publishEmailNote } = result;

    if (commWarning) {
      toast.error(`Brief published, but commission was not saved: ${commWarning}`, { duration: 8000 });
    } else if (inviteFailures && inviteFailures > 0) {
      toast.error(`${inviteFailures} invite(s) could not be sent. Check Invites to retry.`);
    } else if (queuedInvites.length > 0) {
      toast.success(`Brief published with ${queuedInvites.length} invite(s) sent!`);
    } else {
      toast.success('Brief published!');
    }
    if (publishEmailNote) {
      toast(publishEmailNote, { duration: 9000 });
    }

    if (user?.id) clearPostWizardDraft(user.id);
    navigate(`/projects/${projectId}`);
  };

  const queueInvite = () => {
    if (!isValidInviteContact(inviteContact)) {
      toast.error('Enter a valid email or phone number.');
      return;
    }
    if (!inviteRole) {
      toast.error('Select the role you are inviting them for.');
      return;
    }
    setQueuedInvites((prev) => [...prev, { contact: inviteContact.trim(), role: inviteRole }]);
    setInviteContact('');
    setInviteRole('');
    toast.success('Invite queued — will send when you publish.');
  };

  const removeQueuedInvite = (index: number) => {
    setQueuedInvites((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAuthorityDoc = (file: File | null) => {
    setAuthorityDocFile(file);
    setAuthorityDocName(file?.name ?? null);
  };

  return (
    <div className="animate-fade-in max-w-4xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Post a project brief</h1>
        <p className="text-sm text-gray-500 mt-1">
          Four steps — project, brief, commission (optional), then publish free
        </p>
        <p className="text-xs text-emerald-700 mt-2">
          Your progress is saved automatically — you can leave and return without losing your draft.
        </p>
      </div>

      <PostWizardStepBar current={step} />

      {step === 1 && (
        <PostWizardShell step={1}>
          <ProjectDetailsStep form={details} onChange={patchDetails} />
        </PostWizardShell>
      )}

      {step === 2 && (
        <PostWizardShell step={2}>
          <BriefChunksStep
            chunks={chunks}
            onChange={setChunks}
            authId={user?.auth_id}
            attachmentPaths={attachmentPaths}
            onAttachmentPathsChange={setAttachmentPaths}
          />
        </PostWizardShell>
      )}

      {step === 3 && (
        <>
          <PostWizardShell step={3}>
            <CommissionStep
              commission={commission}
              onCommissionChange={setCommission}
              form={details}
              onFormChange={patchDetails}
              includeCommission={includeCommission}
              onIncludeCommissionChange={setIncludeCommission}
              linqsyncFeePct={linqsyncFeePct}
              onLinqsyncFeePctChange={setLinqsyncFeePct}
              useSuggestedFee={useSuggestedFee}
              onUseSuggestedFeeChange={setUseSuggestedFee}
            />
          </PostWizardShell>
          <div className="card overflow-hidden shadow-sm mt-4">
            <div className="bg-slate-900 text-white px-6 py-3">
              <div className="text-sm font-semibold">Queue invites (optional)</div>
            </div>
            <div className="p-6 bg-white">
              <SendInviteRow
                embedded
                contact={inviteContact}
                role={inviteRole}
                onContactChange={setInviteContact}
                onRoleChange={setInviteRole}
                onSend={queueInvite}
              />
              {queuedInvites.length > 0 && (
                <ul className="mt-4 space-y-2">
                  {queuedInvites.map((inv, i) => (
                    <li
                      key={`${inv.contact}-${inv.role}-${i}`}
                      className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2 text-sm"
                    >
                      <span className="text-gray-800 truncate">
                        <span className="font-medium">{inv.contact}</span>
                        <span className="text-gray-500"> · {formatInvitedRole(inv.role)}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => removeQueuedInvite(i)}
                        className="text-gray-400 hover:text-error-500 ml-2 shrink-0"
                        aria-label="Remove invite"
                      >
                        <X size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}

      {step === 4 && (
        <div className="card overflow-hidden shadow-sm">
          <div className="bg-slate-900 text-white px-6 py-3">
            <div className="text-sm font-semibold">Confirm authority &amp; publish</div>
            <div className="text-xs text-slate-400 mt-0.5">Step 4 of 4 · Free to publish</div>
          </div>
          <div className="p-6 bg-white">
            <AuthorityConfirmationStep
              authorityType={authorityType}
              onAuthorityType={setAuthorityType}
              declared={authorityDeclared}
              onDeclared={setAuthorityDeclared}
              feeAgreementAccepted={feeAgreementAccepted}
              onFeeAgreementAccepted={setFeeAgreementAccepted}
              documentName={authorityDocName}
              onDocumentSelect={handleAuthorityDoc}
              publishing={loading}
              onPublish={handlePublish}
            />
          </div>
        </div>
      )}

      {step < 4 && (
        <div className="flex items-center justify-between gap-4 mt-6">
          <button
            type="button"
            onClick={goBack}
            disabled={step === 1}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-gray-900 disabled:opacity-40 disabled:pointer-events-none"
          >
            <ChevronLeft size={18} />
            Back
          </button>
          <button
            type="button"
            onClick={() => void goNext()}
            disabled={continuing}
            className="btn bg-brand-orange hover:bg-brand-orange-dark text-white px-8 disabled:opacity-60"
          >
            {continuing ? 'Checking…' : 'Continue →'}
          </button>
        </div>
      )}

      {step === 4 && (
        <div className="mt-4">
          <button
            type="button"
            onClick={goBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-gray-900"
          >
            <ChevronLeft size={18} />
            Back to commission
          </button>
        </div>
      )}
    </div>
  );
}
