import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, Send } from 'lucide-react';
import { useMessageThread } from '../../hooks/useMessageThread';
import { formatRelativeTime } from '../../lib/utils';
import { Spinner } from '../ui/Spinner';

type Props = {
  userId: string;
  partnerId: string;
  projectId?: string | null;
  partnerName: string;
  projectTitle?: string | null;
  compact?: boolean;
  className?: string;
};

export function MessageThread({
  userId,
  partnerId,
  projectId = null,
  partnerName,
  projectTitle,
  compact = false,
  className = '',
}: Props) {
  const [draft, setDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const { messages, loading, sending, error, sendMessage, canSendMessages } = useMessageThread({
    userId,
    partnerId,
    projectId,
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const result = await sendMessage(draft);
    if (result.ok) setDraft('');
  };

  return (
    <div className={`flex flex-col ${compact ? 'min-h-[280px]' : 'h-full'} ${className}`}>
      {projectTitle && (
        <p className="text-xs text-gray-500 px-1 pb-2 border-b border-gray-100 mb-2">
          Project: <span className="font-medium text-gray-700">{projectTitle}</span>
        </p>
      )}

      <div
        className={`flex-1 overflow-y-auto space-y-2 ${compact ? 'max-h-64 px-1' : 'px-4 py-4'}`}
      >
        {loading ? (
          <div className="flex justify-center py-8">
            <Spinner size="sm" />
          </div>
        ) : messages.length === 0 ? (
          <p className="text-sm text-gray-400 text-center py-8">
            No messages yet. Say hello to {partnerName}.
          </p>
        ) : (
          messages.map((msg) => {
            const isMine = msg.sender_id === userId;
            return (
              <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] px-3 py-2 rounded-2xl text-sm ${
                    isMine
                      ? 'bg-primary-600 text-white rounded-br-sm'
                      : 'bg-gray-100 text-gray-900 rounded-bl-sm'
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                  <p className={`text-[10px] mt-1 ${isMine ? 'text-primary-200' : 'text-gray-400'}`}>
                    {formatRelativeTime(msg.created_at)}
                  </p>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {!canSendMessages && (
        <div
          className={`mx-3 mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ${compact ? '' : 'mx-4'}`}
          role="status"
        >
          <p className="font-medium flex items-center gap-1.5">
            <CreditCard size={15} />
            Card required to send messages
          </p>
          <p className="text-xs mt-1 text-amber-800">
            You can read messages here. Add a card once to unlock sending (same as posting briefs).
          </p>
          <Link to="/billing" className="inline-block mt-2 text-xs font-semibold text-primary-600 hover:underline">
            Go to Billing →
          </Link>
        </div>
      )}

      {error && (
        <p className="text-xs text-red-600 px-3 pb-1" role="alert">
          {error}
          {error.includes('Billing') && (
            <>
              {' '}
              <Link to="/billing" className="font-semibold underline">
                Open Billing
              </Link>
            </>
          )}
        </p>
      )}

      <form
        onSubmit={onSubmit}
        className={`flex gap-2 border-t border-gray-100 ${compact ? 'pt-3' : 'px-4 py-3'}`}
      >
        <input
          type="text"
          className="input flex-1 text-sm"
          placeholder={
            canSendMessages
              ? `Message ${partnerName}…`
              : 'Add a card under Billing to send…'
          }
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={sending || !canSendMessages}
        />
        <button
          type="submit"
          className="btn-primary px-3 shrink-0"
          disabled={sending || !draft.trim() || !canSendMessages}
          aria-label="Send message"
        >
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}
