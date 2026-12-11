import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchUnreadBriefNotificationCount } from '../lib/briefNotifications';

/** Unread project-brief notifications for the sidebar badge (guest responses, claims, bids) */
export function useUnreadBriefNotificationCount(userId: string | undefined) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!userId) {
      setCount(0);
      return;
    }

    const refresh = async () => {
      setCount(await fetchUnreadBriefNotificationCount(userId));
    };

    void refresh();

    const channel = supabase
      .channel(`unread-brief-notifications:${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void refresh();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

  return count;
}
