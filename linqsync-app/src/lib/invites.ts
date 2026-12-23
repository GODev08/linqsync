import { supabase } from './supabase';
import { readFunctionInvokeBody } from './edgeFunctionInvoke';
import { isValidEmail, isValidInviteContact } from './international';

export { isValidInviteContact };

export function isInviteEmail(contact: string): boolean {
  return isValidEmail(contact);
}

export type SendProjectInviteResult = {
  error: Error | null;
  inviteId?: string;
  /** True when Resend delivered an email */
  emailSent?: boolean;
  /** Human-readable note when invite saved but email was not sent */
  emailNote?: string;
};

export async function sendProjectInvite(params: {
  projectId: string;
  senderId: string;
  contact: string;
  role: string;
  message?: string | null;
}): Promise<SendProjectInviteResult> {
  const contact = params.contact.trim();
  const isEmail = isInviteEmail(contact);

  // recipient_id is matched from the email inside the database (set_invite_recipient).
  const { data, error } = await supabase
    .from('invites')
    .insert({
      project_id: params.projectId,
      sender_id: params.senderId,
      email: contact,
      role: params.role,
      message: params.message ?? null,
    })
    .select('id')
    .single();

  if (error) {
    return { error: new Error(error.message) };
  }

  const inviteId = data?.id as string | undefined;
  if (!inviteId) {
    return { error: null, inviteId };
  }

  if (!isEmail) {
    return {
      error: null,
      inviteId,
      emailSent: false,
      emailNote: 'Invite saved. Phone/SMS delivery is not set up yet — share the brief link manually.',
    };
  }

  const { data: fnData, error: fnError, response: fnResponse } =
    await supabase.functions.invoke('send-project-invite', {
      body: { inviteId },
    });

  if (import.meta.env.DEV && fnError) {
    console.warn('[send-project-invite]', {
      message: fnError instanceof Error ? fnError.message : fnError,
      status: fnResponse?.status,
      inviteId,
    });
  }

  const { body: payload, transportError } = await readFunctionInvokeBody<{
    emailSent?: boolean;
    skipped?: string;
    error?: string;
  }>(fnData, fnError);

  if (transportError) {
    return {
      error: null,
      inviteId,
      emailSent: false,
      emailNote: `Invite saved. Email was not sent — ${transportError}`,
    };
  }

  if (payload?.error) {
    return {
      error: null,
      inviteId,
      emailSent: false,
      emailNote: `Invite saved. Email failed: ${payload.error}`,
    };
  }

  if (payload?.emailSent) {
    const warning = (payload as { warning?: string }).warning;
    return {
      error: null,
      inviteId,
      emailSent: true,
      emailNote: warning,
    };
  }

  return {
    error: null,
    inviteId,
    emailSent: false,
    emailNote: payload?.skipped ?? 'Invite saved. Email service is not configured yet.',
  };
}

export function formatInviteRecipient(invite: {
  email: string | null;
  recipient?: { full_name?: string } | null;
}): string {
  if (invite.recipient?.full_name) {
    return invite.email ? `${invite.recipient.full_name} (${invite.email})` : invite.recipient.full_name;
  }
  return invite.email ?? '—';
}
