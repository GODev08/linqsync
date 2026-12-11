function supabaseProjectRef(): string {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!url) return 'your Supabase project';
  try {
    return new URL(url).hostname.split('.')[0] ?? url;
  } catch {
    return url;
  }
}

function notDeployedMessage(functionName: string): string {
  const ref = supabaseProjectRef();
  return (
    `${functionName} is not deployed on Supabase project "${ref}". ` +
    `From linqsync-app run: npx supabase functions deploy ${functionName} --project-ref ${ref}`
  );
}

function isFunctionNotDeployed(httpStatus: number | null, parsed: unknown): boolean {
  if (httpStatus !== 404) return false;
  const p = parsed as { code?: string; message?: string } | null;
  if (p?.code === 'NOT_FOUND') return true;
  const msg = p?.message ?? '';
  return /requested function was not found|function.*not found|does not exist/i.test(msg);
}

function errorFromBody(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const p = parsed as { error?: string; message?: string };
  return p.error ?? p.message ?? null;
}

/** Read JSON body from a successful invoke or from a non-2xx edge function response. */
export async function readFunctionInvokeBody<T>(
  data: unknown,
  error: unknown,
  functionName = 'edge function',
): Promise<{ body: T | null; transportError: string | null; httpStatus: number | null }> {
  if (!error) {
    return { body: (data as T) ?? null, transportError: null, httpStatus: null };
  }

  const response = (error as { context?: Response }).context;
  const httpStatus = response?.status ?? null;

  if (response && typeof response.json === 'function') {
    try {
      const parsed = (await response.clone().json()) as T;
      if (isFunctionNotDeployed(httpStatus, parsed)) {
        return { body: parsed, transportError: notDeployedMessage(functionName), httpStatus };
      }
      const detail = errorFromBody(parsed);
      if (detail) {
        return { body: parsed, transportError: detail, httpStatus };
      }
      return { body: parsed, transportError: null, httpStatus };
    } catch {
      if (isFunctionNotDeployed(httpStatus, null)) {
        return { body: null, transportError: notDeployedMessage(functionName), httpStatus };
      }
      return {
        body: null,
        transportError: `Edge function HTTP ${httpStatus ?? '?'} (no JSON body)`,
        httpStatus,
      };
    }
  }

  const message = error instanceof Error ? error.message : String(error);
  const gatewayNotFound =
    /requested function was not found|function.*does not exist/i.test(message);
  const transportFailure = /failed to send|cors|preflight|network|fetch/i.test(message);
  return {
    body: null,
    transportError: gatewayNotFound || transportFailure
      ? notDeployedMessage(functionName)
      : message,
    httpStatus,
  };
}
