import type { Message, Project, PublicProfile } from '../types/database';

export type MessageMode = 'direct' | 'project';

export type Conversation = {
  key: string;
  mode: MessageMode;
  partner: PublicProfile;
  projectId: string | null;
  projectTitle: string | null;
  lastMessage: Message;
  unreadCount: number;
};

export function conversationKey(partnerId: string, projectId: string | null): string {
  return projectId ? `project:${projectId}:${partnerId}` : `direct:${partnerId}`;
}

export function partnerIdFromMessage(msg: Message, myUserId: string): string {
  return msg.sender_id === myUserId ? msg.recipient_id : msg.sender_id;
}

export function messageMatchesThread(
  msg: Message,
  myUserId: string,
  partnerId: string,
  projectId: string | null,
): boolean {
  const involvesMe =
    (msg.sender_id === myUserId && msg.recipient_id === partnerId)
    || (msg.sender_id === partnerId && msg.recipient_id === myUserId);
  if (!involvesMe) return false;
  if (projectId) return msg.project_id === projectId;
  return msg.project_id == null;
}

export type RawMessage = Message & {
  sender?: PublicProfile | null;
  recipient?: PublicProfile | null;
  project?: Pick<Project, 'id' | 'title'> | null;
};

export function buildConversations(rows: RawMessage[], myUserId: string): Conversation[] {
  const map = new Map<string, Conversation>();

  for (const row of rows) {
    const partner =
      row.sender_id === myUserId ? row.recipient : row.sender;
    if (!partner) continue;

    const projectId = row.project_id;
    const key = conversationKey(partner.id, projectId);
    const mode: MessageMode = projectId ? 'project' : 'direct';
    const unread = !row.is_read && row.recipient_id === myUserId ? 1 : 0;

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        mode,
        partner,
        projectId,
        projectTitle: row.project?.title ?? null,
        lastMessage: row,
        unreadCount: unread,
      });
    } else {
      existing.unreadCount += unread;
      if (new Date(row.created_at) > new Date(existing.lastMessage.created_at)) {
        existing.lastMessage = row;
      }
      if (!existing.projectTitle && row.project?.title) {
        existing.projectTitle = row.project.title;
      }
    }
  }

  return Array.from(map.values()).sort(
    (a, b) =>
      new Date(b.lastMessage.created_at).getTime() - new Date(a.lastMessage.created_at).getTime(),
  );
}

export function parseMessagesQuery(params: URLSearchParams): {
  partnerId: string | null;
  projectId: string | null;
  tab: MessageMode | 'all';
} {
  const partnerId = params.get('to') ?? params.get('user');
  const projectId = params.get('project');
  const tabParam = params.get('tab');
  const tab: MessageMode | 'all' =
    tabParam === 'project' ? 'project' : tabParam === 'direct' ? 'direct' : projectId ? 'project' : 'all';
  return { partnerId, projectId, tab };
}

export function messagesThreadPath(partnerId: string, projectId?: string | null): string {
  if (projectId) {
    return `/messages?project=${projectId}&to=${partnerId}&tab=project`;
  }
  return `/messages?to=${partnerId}&tab=direct`;
}
