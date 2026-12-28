import { supabase } from './supabase';
import { isTier2 } from './tier';
import type { User } from '../types/database';

/**
 * Brief links and who gets credit for them.
 *
 * A Tier 2 member shares /brief/<token>?via=<tag>. Whoever opens it keeps the
 * tag in this browser, so a response or bid they send later still names the
 * member who shared the brief. The newest link opened wins.
 * The database validates the tag (sql/12_share_link_credit.sql).
 */
const KEY = 'linqsync_brief_via';
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 50;

type Stored = Record<string, { tag: string; at: number }>;

export function parseShareTag(value: string | null | undefined): string | null {
  return value && /^[0-9a-f]{10}$/.test(value) ? value : null;
}

function readStored(): Stored {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Stored) : {};
  } catch {
    return {};
  }
}

export function rememberShareTag(shareToken: string, tag: string): void {
  const entries = Object.entries({ ...readStored(), [shareToken]: { tag, at: Date.now() } })
    .filter(([, v]) => Date.now() - v.at < MAX_AGE_MS)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, MAX_ENTRIES);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* private mode: only this visit's ?via= counts */
  }
}

export function readShareTag(shareToken: string | null | undefined): string | null {
  if (!shareToken) return null;
  const entry = readStored()[shareToken];
  return entry && Date.now() - entry.at < MAX_AGE_MS ? parseShareTag(entry.tag) : null;
}

export function briefUrl(shareToken: string, tag?: string | null): string {
  const url = `${window.location.origin}/brief/${shareToken}`;
  return tag ? `${url}?via=${tag}` : url;
}

/** Copy text that is still being fetched. Safari only allows this via ClipboardItem. */
async function copyWhenReady(text: Promise<string>): Promise<void> {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
    const blob = text.then((t) => new Blob([t], { type: 'text/plain' }));
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    return;
  }
  await navigator.clipboard.writeText(await text);
}

/**
 * Copy the brief link for this member. Tier 2 members get their tracked link;
 * if it can't be created nothing is copied, so nobody shares an untracked link
 * believing it earns the commission.
 */
export async function copyBriefLink(params: {
  user: User | null | undefined;
  projectId: string;
  shareToken: string;
}): Promise<{ ok: true; tracked: boolean } | { ok: false; error: string }> {
  const { user, projectId, shareToken } = params;
  const tracked = isTier2(user);
  try {
    await copyWhenReady(
      tracked
        ? (async () => {
            const { data, error } = await supabase.rpc('get_or_create_share_tag', {
              p_project_id: projectId,
              p_member_id: null,
            });
            const tag = parseShareTag(data as string | null);
            if (error || !tag) throw new Error(error?.message ?? 'no share tag returned');
            return briefUrl(shareToken, tag);
          })()
        : Promise.resolve(briefUrl(shareToken)),
    );
    return { ok: true, tracked };
  } catch (err) {
    console.warn('[shareLinks] copy failed:', err);
    return {
      ok: false,
      error: tracked
        ? 'Could not copy your tracked link. Please try again.'
        : 'Could not copy the link. Please try again.',
    };
  }
}
