import { useEffect, useState } from 'react';
import { INVITES_CHANGED_EVENT, loadReceivedInvites } from '../lib/invites';

/** Invites waiting for the member's answer, for the sidebar badge. */
export function useOpenInviteCount(userId: string | undefined): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const refresh = async () => {
      const { invites } = await loadReceivedInvites();
      if (!cancelled) setCount(invites.filter((i) => i.state === 'open').length);
    };
    void refresh();
    window.addEventListener(INVITES_CHANGED_EVENT, refresh);
    return () => {
      cancelled = true;
      window.removeEventListener(INVITES_CHANGED_EVENT, refresh);
    };
  }, [userId]);

  return userId ? count : 0;
}
