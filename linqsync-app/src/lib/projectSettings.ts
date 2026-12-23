import { supabase } from './supabase';
import type { ProjectVisibility } from '../types/database';

export type EditableVisibility = Extract<ProjectVisibility, 'invite_only' | 'open_bids'>;

/**
 * Visibility choices offered to owners. `connections_only` exists in the schema
 * but no access rule implements it yet, so it is not offered.
 */
export const VISIBILITY_OPTIONS: { value: EditableVisibility; label: string; description: string }[] = [
  {
    value: 'invite_only',
    label: 'Invite only',
    description:
      'Only people you invite, and anyone you send the share link to, can view and respond. Not listed for bidding.',
  },
  {
    value: 'open_bids',
    label: 'Open for bids',
    description:
      'Listed for every LinqSync member under Bids → Find projects (and Discover → Open commissions when it has a commission), so members can submit bids.',
  },
];

export function visibilityLabel(visibility: ProjectVisibility | null | undefined): string {
  return visibility === 'open_bids' ? 'Open for bids' : 'Invite only';
}

/** Owner-only: row-level security rejects anyone else (the update matches no row). */
export async function updateProjectVisibility(
  projectId: string,
  visibility: EditableVisibility,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from('projects')
    .update({ visibility })
    .eq('id', projectId)
    .select('visibility')
    .maybeSingle();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: 'Only the project owner can change this setting.' };
  return { ok: true };
}
