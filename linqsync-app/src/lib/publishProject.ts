import { supabase } from './supabase';
import { savePostCommission } from './postCommission';
import { sendProjectInvite } from './invites';
import { sendPublishConfirmationEmail } from './publishNotifications';
import type { BriefChunkDraft, AuthorityType, ProjectDetailsForm } from './postWizard';
import type { CommissionSplit } from './commission';

export type PublishInput = {
  ownerId: string;
  details: ProjectDetailsForm;
  chunks: BriefChunkDraft[];
  commission: CommissionSplit | null;
  includeCommission: boolean;
  linqsyncFeePct: number | null;
  attachmentPaths: string[];
  authorityType: AuthorityType;
  authorityDocumentPath: string | null;
  authorityDeclaredAt: string;
  feeAgreementAccepted: boolean;
  feeAgreementUserId: string;
  feeAgreementAcceptedAt: string;
  queuedInvites: { contact: string; role: string }[];
};

export type PublishResult =
  | { error: string }
  | { projectId: string; commWarning?: string; inviteFailures?: number; publishEmailNote?: string };

export async function publishProjectBrief(input: PublishInput): Promise<PublishResult> {
  const { details, chunks, attachmentPaths } = input;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase
    .from('projects')
    .insert({
      owner_id: input.ownerId,
      title: details.title.trim(),
      project_type: details.project_type,
      location: details.location.trim() || null,
      budget_estimate: details.budget_estimate ? parseFloat(details.budget_estimate) : null,
      description: details.description.trim() || null,
      roles_needed: details.roles_needed,
      visibility: details.visibility,
      bid_deadline: details.bid_deadline || null,
      status: 'active',
      attachments: attachmentPaths,
      open_to_linqsync_partnership: details.open_to_linqsync_partnership,
      authority_type: input.authorityType,
      authority_declared_at: input.authorityDeclaredAt,
      authority_document_path: input.authorityDocumentPath,
      // authority_post_verified is set by LinqSync after review, never by the client.
      fee_agreement_accepted: input.feeAgreementAccepted,
      fee_agreement_accepted_at: input.feeAgreementAcceptedAt,
      fee_agreement_user_id: input.feeAgreementUserId,
      linqsync_fee_pct: input.linqsyncFeePct,
    } as any)
    .select('id')
    .single() as unknown as Promise<{ data: { id: string } | null; error: { message: string } | null }>);

  if (error || !data?.id) {
    return { error: error?.message ?? 'Could not create project.' };
  }

  const projectId = data.id;

  await supabase.from('project_chunks').delete().eq('project_id', projectId);

  const chunkRows = chunks.map((c) => {
    const isDocuments = c.chunk_type === 'documents';
    const chunkAttachments = isDocuments && attachmentPaths.length > 0 ? attachmentPaths : null;
    const hasContent = !!c.body.trim() || (isDocuments && attachmentPaths.length > 0);
    return {
      project_id: projectId,
      chunk_type: c.chunk_type,
      title: c.title,
      body: c.body.trim() || null,
      sort_order: c.sort_order,
      status: hasContent ? 'complete' : 'draft',
      visible_to_guests: c.visible_to_guests,
      attachments: chunkAttachments,
    };
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error: chunksError } = await supabase.from('project_chunks').insert(chunkRows as any);
  if (chunksError) {
    await supabase.from('projects').delete().eq('id', projectId);
    return { error: `Brief sections failed to save: ${chunksError.message}` };
  }

  let commWarning: string | undefined;
  if (input.includeCommission && input.commission) {
    const { error: commError } = await savePostCommission({
      projectId,
      ownerId: input.ownerId,
      split: input.commission,
      commissionTrigger: details.commission_trigger,
      commissionAudience: details.commission_audience,
    });
    if (commError) commWarning = commError.message;
  }

  let inviteFailures = 0;
  if (input.queuedInvites.length > 0) {
    const results = await Promise.all(
      input.queuedInvites.map((inv) =>
        sendProjectInvite({
          projectId,
          senderId: input.ownerId,
          contact: inv.contact,
          role: inv.role,
        }),
      ),
    );
    inviteFailures = results.filter((r) => r.error).length;
  }

  const publishEmail = await sendPublishConfirmationEmail(projectId);
  return {
    projectId,
    commWarning,
    inviteFailures,
    publishEmailNote: publishEmail.emailNote,
  };
}
