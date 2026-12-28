import { supabase } from './supabase';
import { readFunctionInvokeBody } from './edgeFunctionInvoke';

export type BriefResponsePayload = {
  success?: boolean;
  message?: string;
  error?: string;
  already_submitted?: boolean;
};

export async function submitGuestBriefResponse(body: {
  share_token: string;
  name: string;
  firm?: string;
  role: string;
  email: string;
  message: string;
  source?: string;
  /** Tag of the shared link the guest arrived through */
  via?: string;
}): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const { data, error } = await supabase.functions.invoke('handle-brief-response', { body });

  const { body: payload, transportError } = await readFunctionInvokeBody<BriefResponsePayload>(
    data,
    error,
  );

  if (transportError) {
    return {
      ok: false,
      message:
        transportError.includes('not deployed') || transportError.includes('404')
          ? 'Brief response service is not deployed. Run: npx supabase functions deploy handle-brief-response'
          : transportError,
    };
  }

  if (payload?.error) {
    return { ok: false, message: payload.error };
  }

  if (payload?.success) {
    return {
      ok: true,
      message: payload.message ?? 'Your response has been sent.',
    };
  }

  return { ok: false, message: 'Failed to submit response. Please try again.' };
}
