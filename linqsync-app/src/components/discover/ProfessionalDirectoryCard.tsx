import { Link } from 'react-router-dom';
import { Award, MapPin, MessageSquare, ExternalLink, Building2 } from 'lucide-react';
import type { ProfessionalDirectoryEntry } from '../../lib/discoverDirectory';
import { getRoleLabel } from '../../lib/utils';
import { Avatar } from '../ui/Avatar';

type Props = {
  entry: ProfessionalDirectoryEntry;
  showMessage?: boolean;
};

export function ProfessionalDirectoryCard({ entry, showMessage = true }: Props) {
  const { user, card, isDemo } = entry;
  const cardUrl = card?.share_token && !isDemo ? `/card/${card.share_token}` : null;
  const tags = [
    ...(card?.specialties ?? []).slice(0, 3),
    ...(user.specialty && !(card?.specialties ?? []).includes(user.specialty) ? [user.specialty] : []),
  ].slice(0, 4);

  return (
    <article className="card overflow-hidden shadow-sm hover:shadow-md transition-shadow flex flex-col h-full">
      <div className="p-5 flex-1 flex flex-col">
        <div className="flex items-start gap-3 mb-3">
          <Avatar src={user.avatar_url} name={user.full_name} size="lg" className="ring-2 ring-white shadow" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="font-bold text-gray-900 truncate">{user.full_name}</h3>
              {user.is_verified && (
                <span title="Verified" className="text-primary-500">
                  <Award size={16} />
                </span>
              )}
            </div>
            <p className="text-sm font-medium text-primary-600">{getRoleLabel(user.role)}</p>
            {user.linqsync_handle && (
              <p className="text-xs text-gray-400">@{user.linqsync_handle}</p>
            )}
          </div>
        </div>

        {user.firm_name && (
          <p className="text-sm text-gray-700 flex items-center gap-1.5 mb-1">
            <Building2 size={14} className="text-gray-400 shrink-0" />
            <span className="truncate">{user.firm_name}</span>
          </p>
        )}
        {user.location && (
          <p className="text-sm text-gray-500 flex items-center gap-1.5 mb-2">
            <MapPin size={14} className="text-gray-400 shrink-0" />
            <span className="truncate">{user.location}</span>
          </p>
        )}

        {(card?.headline || user.bio) && (
          <p className="text-sm text-gray-600 line-clamp-2 mb-3 leading-relaxed">
            {card?.headline ?? user.bio}
          </p>
        )}

        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-3">
            {tags.map((t) => (
              <span key={t} className="badge-gray text-[10px]">
                {t}
              </span>
            ))}
          </div>
        )}

        {user.years_experience != null && user.years_experience > 0 && (
          <p className="text-xs text-gray-400 mt-auto">{user.years_experience}+ years experience</p>
        )}
      </div>

      <div className="px-5 py-3 border-t border-gray-100 bg-gray-50/80 flex gap-2">
        {cardUrl ? (
          <Link to={cardUrl} className="btn-secondary btn-sm flex-1 justify-center">
            <ExternalLink size={14} /> View card
          </Link>
        ) : (
          <span className="btn-secondary btn-sm flex-1 justify-center opacity-50 cursor-not-allowed" title="No public card yet">
            <ExternalLink size={14} /> View card
          </span>
        )}
        {showMessage && !isDemo && (
          <Link
            to={`/messages?to=${user.id}&tab=direct`}
            className="btn-primary btn-sm flex-1 justify-center"
          >
            <MessageSquare size={14} /> Message
          </Link>
        )}
        {isDemo && (
          <span className="btn-primary btn-sm flex-1 justify-center opacity-50 cursor-not-allowed">
            <MessageSquare size={14} /> Message
          </span>
        )}
      </div>
    </article>
  );
}
