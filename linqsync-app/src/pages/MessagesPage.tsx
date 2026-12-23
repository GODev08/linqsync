import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, MessageSquare, FolderKanban, UserRound } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import type { PublicProfile } from '../types/database';
import { Avatar } from '../components/ui/Avatar';
import { Spinner } from '../components/ui/Spinner';
import { MessageThread } from '../components/messaging/MessageThread';
import { useConversations } from '../hooks/useConversations';
import {
  conversationKey,
  parseMessagesQuery,
  type Conversation,
  type MessageMode,
} from '../lib/messaging';
import { formatRelativeTime, getRoleLabel } from '../lib/utils';

type Tab = MessageMode | 'all';

export function MessagesPage() {
  const { user } = useAuthStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const { conversations, loading, filterByMode } = useConversations(user?.id);

  const query = parseMessagesQuery(searchParams);
  const [tab, setTab] = useState<Tab>(query.tab === 'all' ? 'all' : query.tab);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [resolvingLink, setResolvingLink] = useState(false);

  const partnerIdFromUrl = query.partnerId;
  const projectIdFromUrl = query.projectId;

  useEffect(() => {
    setTab(query.tab === 'all' ? 'all' : query.tab);
  }, [query.tab]);

  const visibleConversations = useMemo(
    () => filterByMode(tab === 'all' ? 'all' : tab),
    [filterByMode, tab, conversations],
  );

  // Deep link: ?to= & ?project=
  useEffect(() => {
    if (!user?.id || !partnerIdFromUrl) return;

    const existing = conversations.find(
      (c) =>
        c.partner.id === partnerIdFromUrl
        && (projectIdFromUrl ? c.projectId === projectIdFromUrl : !c.projectId),
    );
    if (existing) {
      setSelected(existing);
      return;
    }

    let cancelled = false;
    setResolvingLink(true);

    void (async () => {
      const { data: partner } = await supabase
        .from('public_profiles')
        .select('*')
        .eq('id', partnerIdFromUrl)
        .maybeSingle();
      let projectTitle: string | null = null;
      if (projectIdFromUrl) {
        const { data: project } = await supabase
          .from('projects')
          .select('title')
          .eq('id', projectIdFromUrl)
          .maybeSingle();
        projectTitle = project?.title ?? null;
      }

      if (!cancelled && partner) {
        setSelected({
          key: conversationKey(partnerIdFromUrl, projectIdFromUrl),
          mode: projectIdFromUrl ? 'project' : 'direct',
          partner: partner as PublicProfile,
          projectId: projectIdFromUrl,
          projectTitle,
          lastMessage: {
            id: 'pending',
            sender_id: user.id,
            recipient_id: partnerIdFromUrl,
            project_id: projectIdFromUrl,
            body: '',
            is_read: true,
            created_at: new Date().toISOString(),
          },
          unreadCount: 0,
        });
      }
      if (!cancelled) setResolvingLink(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id, partnerIdFromUrl, projectIdFromUrl, conversations]);

  const selectConversation = (conv: Conversation) => {
    setSelected(conv);
    const next = new URLSearchParams(searchParams);
    next.set('to', conv.partner.id);
    next.set('tab', conv.mode);
    if (conv.projectId) next.set('project', conv.projectId);
    else next.delete('project');
    setSearchParams(next, { replace: true });
  };

  const startNewHint = tab === 'project'
    ? 'Message bidders from a project collaboration room, or open a project thread below.'
    : 'Message someone from Discover or open an existing conversation.';

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <h1 className="page-title">Messages</h1>
        <p className="page-subtitle">
          Real-time direct messages and project-scoped threads with bidders and collaborators.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        {(['all', 'direct', 'project'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              const next = new URLSearchParams(searchParams);
              if (t === 'all') next.delete('tab');
              else next.set('tab', t);
              setSearchParams(next, { replace: true });
            }}
            className={`px-3 sm:px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
              tab === t
                ? 'bg-primary-600 text-white'
                : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
            }`}
          >
            {t === 'all' ? 'All' : t === 'direct' ? 'Direct' : 'Project'}
          </button>
        ))}
      </div>

      <div
        className="card overflow-hidden min-h-[min(70dvh,32rem)] lg:min-h-0"
        style={{ height: undefined }}
      >
        <div
          className="flex h-full min-h-[min(70dvh,32rem)] lg:min-h-0"
          style={{ height: 'clamp(20rem, calc(100dvh - 16rem), 48rem)' }}
        >
          <div
            className={`w-full lg:w-80 border-r border-gray-200 flex flex-col shrink-0 ${
              selected ? 'hidden lg:flex' : 'flex'
            }`}
          >
            <div className="px-4 py-3 border-b border-gray-100">
              <p className="text-sm font-semibold text-gray-700">Conversations</p>
            </div>
            <div className="flex-1 overflow-y-auto">
              {loading || resolvingLink ? (
                <div className="flex justify-center py-10">
                  <Spinner size="sm" />
                </div>
              ) : visibleConversations.length === 0 ? (
                <div className="py-10 px-4 text-center">
                  <MessageSquare size={24} className="mx-auto text-gray-300 mb-2" />
                  <p className="text-xs text-gray-400">{startNewHint}</p>
                </div>
              ) : (
                visibleConversations.map((conv) => (
                  <button
                    key={conv.key}
                    type="button"
                    onClick={() => selectConversation(conv)}
                    className={`w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-gray-50 transition-colors ${
                      selected?.key === conv.key ? 'bg-primary-50' : ''
                    }`}
                  >
                    <Avatar src={conv.partner.avatar_url} name={conv.partner.full_name} size="sm" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <p className="text-sm font-semibold text-gray-900 truncate">
                          {conv.partner.full_name}
                        </p>
                        <p className="text-[10px] text-gray-400 flex-shrink-0">
                          {formatRelativeTime(conv.lastMessage.created_at)}
                        </p>
                      </div>
                      {conv.mode === 'project' && (
                        <p className="text-[10px] text-primary-600 font-medium truncate flex items-center gap-1 mt-0.5">
                          <FolderKanban size={10} />
                          {conv.projectTitle ?? 'Project thread'}
                        </p>
                      )}
                      <p className="text-xs text-gray-500 truncate mt-0.5">
                        {conv.lastMessage.body || 'Start conversation'}
                      </p>
                    </div>
                    {conv.unreadCount > 0 && (
                      <span className="w-5 h-5 rounded-full bg-primary-600 text-white text-[10px] flex items-center justify-center flex-shrink-0">
                        {conv.unreadCount > 9 ? '9+' : conv.unreadCount}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>

          {selected && user ? (
            <div className={`flex-1 flex flex-col min-w-0 ${selected ? 'flex' : 'hidden lg:flex'}`}>
              <div className="px-3 sm:px-4 py-3 border-b border-gray-100 flex items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  className="lg:hidden p-1.5 -ml-1 rounded-lg text-gray-500 hover:bg-gray-100 shrink-0"
                  aria-label="Back to conversations"
                  onClick={() => {
                    setSelected(null);
                    const next = new URLSearchParams(searchParams);
                    next.delete('to');
                    next.delete('project');
                    setSearchParams(next, { replace: true });
                  }}
                >
                  <ArrowLeft size={18} />
                </button>
                <Avatar src={selected.partner.avatar_url} name={selected.partner.full_name} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-gray-900">{selected.partner.full_name}</p>
                  <p className="text-xs text-gray-500">{getRoleLabel(selected.partner.role)}</p>
                </div>
                {selected.mode === 'project' && selected.projectId && (
                  <Link
                    to={`/projects/${selected.projectId}`}
                    className="text-xs font-semibold text-primary-600 hover:underline shrink-0"
                  >
                    View project
                  </Link>
                )}
              </div>
              <MessageThread
                userId={user.id}
                partnerId={selected.partner.id}
                projectId={selected.projectId}
                partnerName={selected.partner.full_name}
                projectTitle={selected.projectTitle}
                className="flex-1 min-h-0"
              />
            </div>
          ) : (
            <div className="hidden lg:flex flex-1 items-center justify-center text-center p-8">
              <div>
                <UserRound size={40} className="mx-auto text-gray-200 mb-3" />
                <p className="text-gray-500 font-medium">Select a conversation</p>
                <p className="text-sm text-gray-400 mt-1 max-w-sm">
                  Direct messages are private between members. Project threads stay scoped to a brief.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
