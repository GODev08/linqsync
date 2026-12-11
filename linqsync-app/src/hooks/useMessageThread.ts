import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Message } from '../types/database';
import { messageMatchesThread } from '../lib/messaging';

type Options = {
  userId: string | undefined;
  partnerId: string | undefined;
  projectId?: string | null;
  enabled?: boolean;
};

function friendlySendError(message: string): string {
  if (/row-level security/i.test(message)) {
    return 'Could not send message. Run sql/two_tier_free_model.sql in Supabase if this persists.';
  }
  return message;
}

export function useMessageThread({ userId, partnerId, projectId = null, enabled = true }: Options) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const loadMessages = useCallback(async () => {
    if (!userId || !partnerId) return;
    setLoading(true);
    setError(null);

    let query = supabase
      .from('messages')
      .select('*')
      .or(
        `and(sender_id.eq.${userId},recipient_id.eq.${partnerId}),and(sender_id.eq.${partnerId},recipient_id.eq.${userId})`,
      )
      .order('created_at', { ascending: true });

    query = projectId ? query.eq('project_id', projectId) : query.is('project_id', null);

    const { data, error: loadError } = await query;
    if (loadError) {
      setError(loadError.message);
      setMessages([]);
    } else {
      setMessages(data ?? []);
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let readQuery = supabase
      .from('messages')
      .update({ is_read: true } as any)
      .eq('recipient_id', userId)
      .eq('sender_id', partnerId)
      .eq('is_read', false);

    readQuery = projectId ? readQuery.eq('project_id', projectId) : readQuery.is('project_id', null);
    await readQuery;
    setLoading(false);
  }, [userId, partnerId, projectId]);

  useEffect(() => {
    if (!enabled || !userId || !partnerId) {
      setMessages([]);
      return;
    }
    void loadMessages();
  }, [enabled, userId, partnerId, projectId, loadMessages]);

  useEffect(() => {
    if (!enabled || !userId || !partnerId) return;

    const channel = supabase
      .channel(`messages:${userId}:${partnerId}:${projectId ?? 'direct'}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const msg = payload.new as Message;
        if (!messageMatchesThread(msg, userId, partnerId, projectId)) return;

        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg];
        });

        if (msg.recipient_id === userId) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          void supabase.from('messages').update({ is_read: true } as any).eq('id', msg.id);
        }
      })
      .subscribe();

    channelRef.current = channel;
    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [enabled, userId, partnerId, projectId]);

  const sendMessage = useCallback(
    async (body: string) => {
      const trimmed = body.trim();
      if (!trimmed || !userId || !partnerId) return { ok: false as const, error: 'Missing recipient' };

      setSending(true);
      setError(null);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error: sendError } = await supabase
        .from('messages')
        .insert({
          sender_id: userId,
          recipient_id: partnerId,
          body: trimmed,
          project_id: projectId ?? null,
        } as any)
        .select()
        .single();

      setSending(false);

      if (sendError) {
        const msg = friendlySendError(sendError.message);
        setError(msg);
        return { ok: false as const, error: msg };
      }

      if (data) {
        setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data as Message]));
      }
      return { ok: true as const };
    },
    [userId, partnerId, projectId],
  );

  return {
    messages,
    loading,
    sending,
    error,
    sendMessage,
    reload: loadMessages,
    canSendMessages: true,
  };
}
