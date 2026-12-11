/**
 * Skip Tier 2 commission gate in the UI only (RLS still enforced unless dev SQL was run).
 * Opt-in: VITE_DEV_SKIP_TIER_2=true
 */
export function devSkipTier2Gate(): boolean {
  return (
    import.meta.env.VITE_DEV_SKIP_TIER_2 === 'true'
    || import.meta.env.VITE_DEV_SKIP_PAYMENT_METHOD === 'true'
    || import.meta.env.VITE_DEV_SKIP_SUBSCRIPTION === 'true'
  );
}
