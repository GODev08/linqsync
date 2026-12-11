import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import type { DiscoverBriefItem } from '../../lib/discoverDemo';
import { formatUsdFromCents } from '../../lib/commission';

const CARD_THEMES = [
  {
    border: 'border-t-orange-500',
    tint: 'bg-orange-50/90',
    avatar: 'bg-orange-100 text-orange-900',
  },
  {
    border: 'border-t-purple-500',
    tint: 'bg-purple-50/90',
    avatar: 'bg-purple-100 text-purple-900',
  },
  {
    border: 'border-t-emerald-500',
    tint: 'bg-emerald-50/90',
    avatar: 'bg-emerald-100 text-emerald-900',
  },
  {
    border: 'border-t-amber-400',
    tint: 'bg-amber-50/90',
    avatar: 'bg-amber-100 text-amber-900',
  },
] as const;

type Props = {
  item: DiscoverBriefItem;
};

export function DiscoverBriefCard({ item }: Props) {
  const theme = CARD_THEMES[item.colorIndex % CARD_THEMES.length];
  const initials = item.ownerName
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const briefUrl = item.share_token ? `/brief/${item.share_token}` : `/projects/${item.id}`;

  const copyShare = () => {
    if (item.isDemo || !item.share_token) {
      toast.error('Share link available after the owner publishes the brief');
      return;
    }
    void navigator.clipboard.writeText(`${window.location.origin}/brief/${item.share_token}`);
    toast.success('Link copied');
  };

  return (
    <article
      className={`bg-white rounded-xl border border-gray-200 border-t-4 ${theme.border} shadow-sm overflow-hidden flex flex-col`}
    >
      <div className="p-5 flex items-start gap-3">
        <div
          className={`w-11 h-11 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${theme.avatar}`}
        >
          {initials}
        </div>
        <div className="min-w-0 flex-1 pt-0.5">
          <h3 className="text-base font-bold text-gray-900 leading-snug">{item.title}</h3>
          <p className="text-sm text-gray-500 mt-1 leading-snug">
            {item.ownerName} · {item.ownerRole}
            {item.location ? ` · ${item.location}` : ''}
          </p>
        </div>
      </div>

      <div className="px-5 pb-5 flex-1 flex flex-col">
        <div
          className={`${theme.tint} rounded-lg border border-gray-200/60 px-4 py-3.5 flex items-center justify-between gap-4`}
        >
          <div className="min-w-0">
            <div className="text-sm text-gray-800 flex items-center gap-2 font-medium">
              <span className="text-emerald-600 shrink-0" aria-hidden>
                ✓
              </span>
              <span className="truncate">{item.commissionLabel}</span>
            </div>
            <div className="text-xs text-gray-500 mt-1 pl-6">{item.triggerLabel}</div>
          </div>
          <div className="text-brand-orange font-black text-2xl leading-none shrink-0">
            {formatUsdFromCents(item.commissionCents)}
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <Link
            to={item.isDemo ? '/signup' : briefUrl}
            className="inline-flex flex-1 items-center justify-center rounded-lg bg-brand-orange hover:bg-brand-orange-dark text-white font-semibold py-2.5 px-4 text-sm transition-colors"
          >
            View brief + earn
          </Link>
          <button
            type="button"
            onClick={copyShare}
            className="rounded-lg border border-gray-300 bg-white text-gray-700 font-medium text-sm px-5 py-2.5 hover:bg-gray-50 transition-colors shrink-0"
          >
            Share
          </button>
        </div>
      </div>
    </article>
  );
}
