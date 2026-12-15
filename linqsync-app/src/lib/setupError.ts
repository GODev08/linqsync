/**
 * A backend setup problem (missing function, bucket, trigger…): show members a
 * plain message and put the fix for developers in the browser console.
 * Setup steps: SUPABASE_DEPLOY.md in the repository root.
 */
export function setupError(userMessage: string, developerDetail: string): string {
  console.error(`[LinqSync setup] ${developerDetail} — see SUPABASE_DEPLOY.md`);
  return userMessage;
}

export const PROFILE_SETUP_FAILED = "We couldn't finish setting up your profile. Please try again in a few minutes.";
