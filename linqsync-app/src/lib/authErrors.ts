const AUTH_TIMEOUT = 'AUTH_TIMEOUT';

export const AUTH_REQUEST_TIMEOUT_MS = 30000;

export function withAuthTimeout<T>(promise: Promise<T>, ms = AUTH_REQUEST_TIMEOUT_MS): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error(AUTH_TIMEOUT)), ms);
    }),
  ]);
}

export function formatAuthError(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!error) return fallback;

  if (error instanceof Error) {
    if (error.message === AUTH_TIMEOUT) {
      return 'Request timed out. Check your network or refresh the page.';
    }

    const lockError = error as Error & { isAcquireTimeout?: boolean };
    if (
      lockError.isAcquireTimeout
      || /lock.*timed out/i.test(error.message)
      || /acquiring.*lock/i.test(error.message)
    ) {
      return 'Sign-in is busy. Close other LinqSync tabs, refresh the page, and try again.';
    }

    return error.message;
  }

  const authError = error as { message?: string; code?: string };
  if (
    authError.code === 'over_email_send_rate_limit'
    || authError.message?.toLowerCase().includes('email rate limit')
  ) {
    return 'Too many emails sent. Wait about an hour, or set up custom SMTP under Authentication in Supabase.';
  }
  if (authError.code === 'email_not_confirmed') {
    return 'Please confirm your email before signing in.';
  }
  if (authError.message?.toLowerCase().includes('invalid login credentials')) {
    return 'Invalid email or password.';
  }

  return authError.message ?? fallback;
}
