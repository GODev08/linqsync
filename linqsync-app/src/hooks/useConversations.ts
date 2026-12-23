import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { buildConversations, type Conversation, type MessageMode, type RawMessage } from '../lib/messaging';
import type { Message } from '../types/database';

export function useConversations(userId: string | undefined) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!userId) {
      setConversations([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const { data } = await supabase
      .from('messages')
      .select('*, sender:public_profiles!messages_sender_id_fkey(*), recipient:public_profiles!messages_recipient_id_fkey(*), project:project_id(id, title)')
      .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
      .order('created_at', { ascending: false }) as { data: RawMessage[] | null };

    setConversations(buildConversations(data ?? [], userId));
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!userId) return;

    const channel = supabase
      .channel(`conversations:${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          const msg = payload.new as Message;
          if (msg.sender_id !== userId && msg.recipient_id !== userId) return;
          void load();
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages' },
        () => {
          void load();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, load]);

  const filterByMode = (mode: MessageMode | 'all') =>
    mode === 'all' ? conversations : conversations.filter((c) => c.mode === mode);

  const totalUnread = conversations.reduce((sum, c) => sum + c.unreadCount, 0);

  return { conversations, loading, reload: load, filterByMode, totalUnread };
}

/** Lightweight unread count for nav badges */
export function useUnreadMessageCount(userId: string | undefined) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!userId) {
      setCount(0);
      return;
    }

    const refresh = async () => {
      const { count: unread, error } = await supabase
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .eq('recipient_id', userId)
        .eq('is_read', false);

      if (!error) setCount(unread ?? 0);
    };

    void refresh();

    const channel = supabase
      .channel(`unread-messages:${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        (payload) => {
          const row = (payload.new ?? payload.old) as Message | undefined;
          if (!row) return;
          if (row.recipient_id === userId || row.sender_id === userId) void refresh();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

  return count;
}
