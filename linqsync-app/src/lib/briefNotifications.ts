import { supabase } from './supabase';

/** In-app alerts that belong on the Project Briefs (dashboard) workspace nav */
export const BRIEF_NOTIFICATION_TYPES = [
  'guest_response',
  'commission_claim',
  'bid',
] as const;

export type BriefNotificationType = (typeof BRIEF_NOTIFICATION_TYPES)[number];

export async function fetchUnreadBriefNotificationCount(userId: string): Promise<number> {
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('is_read', false)
    .in('type', [...BRIEF_NOTIFICATION_TYPES]);

  if (error) return 0;
  return count ?? 0;
}

/** Called when the member opens Project Briefs (/dashboard) — clears the sidebar badge */
export async function markBriefNotificationsRead(userId: string): Promise<void> {
  await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('is_read', false)
    .in('type', [...BRIEF_NOTIFICATION_TYPES]);
}
