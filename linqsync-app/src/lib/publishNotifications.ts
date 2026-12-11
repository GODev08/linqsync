import { supabase } from './supabase';
import { readFunctionInvokeBody } from './edgeFunctionInvoke';

export type PublishConfirmationResult = {
  emailSent: boolean;
  emailNote?: string;
};

export async function sendPublishConfirmationEmail(
  projectId: string,
): Promise<PublishConfirmationResult> {
  const { data, error } = await supabase.functions.invoke('send-project-published', {
    body: { projectId },
  });

  const { body, transportError } = await readFunctionInvokeBody<{
    emailSent?: boolean;
    skipped?: string;
    warning?: string;
    error?: string;
  }>(data, error, 'send-project-published');

  if (transportError) {
    return { emailSent: false, emailNote: `Publish succeeded, but email service failed: ${transportError}` };
  }

  if (body?.error) {
    return { emailSent: false, emailNote: `Publish succeeded, but confirmation email failed: ${body.error}` };
  }

  if (body?.emailSent) {
    return { emailSent: true, emailNote: body.warning };
  }

  return {
    emailSent: false,
    emailNote: body?.skipped ?? 'Publish succeeded, but confirmation email was not sent.',
  };
}
