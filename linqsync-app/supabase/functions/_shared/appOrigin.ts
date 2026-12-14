/**
 * Where Stripe should send the user back after checkout.
 *
 * A client-supplied origin is only used when it is APP_URL or listed in the
 * ALLOWED_ORIGINS secret (comma-separated, e.g.
 * "https://linqsync-app.vercel.app,http://localhost:5173"). Anything else —
 * including look-alike domains — falls back to APP_URL, so checkout can never
 * redirect to an attacker's site.
 */
export function resolveAppOrigin(requested?: string | null): string {
  const appUrl = toOrigin(Deno.env.get('APP_URL')) || 'http://localhost:5173';
  const allowed = new Set(
    [appUrl, ...(Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map(toOrigin)].filter(Boolean),
  );
  const origin = toOrigin(requested);
  return origin && allowed.has(origin) ? origin : appUrl;
}

/** In-app path like "/billing"; anything else becomes the fallback. */
export function safeReturnPath(requested: string | null | undefined, fallback: string): string {
  const path = (requested ?? '').trim().replace(/\/+$/, '');
  return /^\/[A-Za-z0-9/_-]*$/.test(path) && !path.startsWith('//') ? path : fallback;
}

function toOrigin(value: string | null | undefined): string {
  if (!value) return '';
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : '';
  } catch {
    return '';
  }
}
