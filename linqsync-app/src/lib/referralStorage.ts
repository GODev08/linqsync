/**
 * Keeps the referrer's share code (?ref=) for the whole signup, so it still
 * reaches ensure-profile when the profile is created after email confirmation.
 */
const KEY = 'linqsync_referrer_code';

export function storeReferrerCode(code: string | null | undefined): void {
  const value = code?.trim();
  if (!value || value.includes('@')) return;
  try {
    sessionStorage.setItem(KEY, value);
  } catch {
    /* private mode */
  }
}

export function readReferrerCode(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function clearReferrerCode(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
