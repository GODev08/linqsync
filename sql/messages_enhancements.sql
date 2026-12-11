-- Messaging: indexes + in-app notification on new message
-- Run in Supabase SQL Editor after 01_schema.sql / 02_rls.sql
--
-- Also enable Realtime for `messages` in Dashboard → Database → Replication

CREATE INDEX IF NOT EXISTS idx_messages_project_created
  ON public.messages (project_id, created_at DESC)
  WHERE project_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_participants_created
  ON public.messages (sender_id, recipient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_unread_recipient
  ON public.messages (recipient_id)
  WHERE is_read = false;

CREATE OR REPLACE FUNCTION public.notify_message_recipient()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sender_name TEXT;
  link_path TEXT;
BEGIN
  SELECT full_name INTO sender_name FROM users WHERE id = NEW.sender_id;

  IF NEW.project_id IS NULL THEN
    link_path := '/messages?to=' || NEW.sender_id::text || '&tab=direct';
  ELSE
    link_path := '/messages?project=' || NEW.project_id::text
      || '&to=' || NEW.sender_id::text || '&tab=project';
  END IF;

  INSERT INTO notifications (user_id, type, title, body, link)
  VALUES (
    NEW.recipient_id,
    'message',
    COALESCE(sender_name, 'Someone') || ' sent a message',
    left(NEW.body, 200),
    link_path
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_messages_notify ON public.messages;
CREATE TRIGGER trg_messages_notify
  AFTER INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_message_recipient();
