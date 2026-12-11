import { supabase } from './supabase';
import { readFunctionInvokeBody } from './edgeFunctionInvoke';

export async function startConnectOnboarding(countryCode: string): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke('create-connect-onboarding', {
    body: { country: countryCode.toUpperCase() },
  });

  const { body, transportError } = await readFunctionInvokeBody<{ url?: string; error?: string }>(
    data,
    error,
    'create-connect-onboarding',
  );

  if (transportError) throw new Error(transportError);
  if (body?.error) throw new Error(body.error);
  return body?.url ?? null;
}
