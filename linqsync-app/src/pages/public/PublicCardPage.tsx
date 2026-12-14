import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import type { ProfessionalCard, PublicProfile } from '../../types/database';
import { safeHttpUrl } from '../../lib/safeUrl';
import { Avatar } from '../../components/ui/Avatar';
import { Spinner } from '../../components/ui/Spinner';
import { getRoleLabel } from '../../lib/utils';
import { normalizePhoneForTel } from '../../lib/international';
import { Globe, Phone, Award, UserPlus, MessageSquare, ExternalLink as LinkedinIcon } from 'lucide-react';
import { LinqLogo } from '../../components/brand/LinqLogo';
import { LinqLogoMark } from '../../components/brand/LinqLogoMark';

export function PublicCardPage() {
  const { token } = useParams<{ token: string }>();
  const [card, setCard] = useState<ProfessionalCard | null>(null);
  const [owner, setOwner] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!token) return;

    const load = async () => {
      const { data: cardData } = await supabase
        .from('professional_cards')
        .select('*')
        .eq('share_token', token)
        .maybeSingle();

      if (!cardData) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      // Visitors may not read the users table; public_profiles exposes safe columns only.
      const { data: profile } = await supabase
        .from('public_profiles')
        .select('*')
        .eq('id', cardData.user_id)
        .maybeSingle();

      setCard(cardData);
      setOwner((profile ?? null) as PublicProfile | null);

      // Increment view count
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await supabase.from('professional_cards').update({ view_count: cardData.view_count + 1 } as any).eq('id', cardData.id);
      setLoading(false);
    };

    load();
  }, [token]);

  if (loading) return <div className="min-h-screen flex items-center justify-center"><Spinner /></div>;

  const websiteHref = safeHttpUrl(card?.website_url);
  const linkedinHref = safeHttpUrl(card?.linkedin_url);

  if (notFound || !card || !owner) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center text-center p-8">
        <LinqLogoMark size={64} className="mx-auto mb-4 opacity-60" />
        <h2 className="text-xl font-bold text-gray-900 mb-2">Card not found</h2>
        <p className="text-gray-500 mb-6">This professional card may have been removed or the link is incorrect.</p>
        <Link to="/" className="btn-primary">Go to LinqSync</Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Topbar */}
      <header className="bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between sticky top-0 z-10">
        <LinqLogo variant="light" linkTo="/" showMark />
        <Link to="/signup" className="btn-primary btn-sm">
          <UserPlus size={14} /> Join LinqSync
        </Link>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-8">
        {/* Card */}
        <div className="card overflow-hidden shadow-lg">
          <div className="h-24 bg-gradient-to-r from-primary-600 via-primary-500 to-primary-700" />
          <div className="px-6 pb-6">
            <div className="-mt-12 mb-5 flex items-end justify-between">
              <Avatar src={owner.avatar_url} name={owner.full_name} size="xl" className="ring-4 ring-white shadow-md" />
              <div className="flex gap-2 mb-1">
                <Link to={`/signup`} className="btn-secondary btn-sm">
                  <MessageSquare size={13} /> Message
                </Link>
                <Link to={`/signup`} className="btn-primary btn-sm">
                  <UserPlus size={13} /> Connect
                </Link>
              </div>
            </div>

            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-gray-900">{owner.full_name}</h1>
                  {owner.is_verified && (
                    <div title="Verified Professional" className="text-primary-500">
                      <Award size={18} />
                    </div>
                  )}
                </div>
                <p className="text-primary-600 font-semibold">{getRoleLabel(owner.role)}</p>
                {card.headline && <p className="text-gray-600 mt-1">{card.headline}</p>}
                {owner.linqsync_handle && (
                  <p className="text-xs text-gray-400 mt-0.5">@{owner.linqsync_handle}</p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-4 mt-3 text-sm text-gray-500 flex-wrap">
              {owner.firm_name && <span>{owner.firm_name}</span>}
              {owner.location && <span>{owner.location}</span>}
              {owner.years_experience && <span>{owner.years_experience}+ years exp.</span>}
            </div>

            {owner.bio && (
              <p className="mt-4 text-gray-600 leading-relaxed">{owner.bio}</p>
            )}

            {/* Tags */}
            <div className="mt-5 space-y-4">
              {(card.specialties?.length ?? 0) > 0 && (
                <div>
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest mb-2">Specialties</p>
                  <div className="flex flex-wrap gap-1.5">
                    {card.specialties!.map((s) => (
                      <span key={s} className="badge-primary">{s}</span>
                    ))}
                  </div>
                </div>
              )}
              {(card.services?.length ?? 0) > 0 && (
                <div>
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest mb-2">Services</p>
                  <div className="flex flex-wrap gap-1.5">
                    {card.services!.map((s) => (
                      <span key={s} className="badge-gray">{s}</span>
                    ))}
                  </div>
                </div>
              )}
              {(card.project_types?.length ?? 0) > 0 && (
                <div>
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest mb-2">Project Types</p>
                  <div className="flex flex-wrap gap-1.5">
                    {card.project_types!.map((s) => (
                      <span key={s} className="badge-gray">{s}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Licenses */}
            {(owner.licenses?.length ?? 0) > 0 && (
              <div className="mt-4">
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest mb-2">Licenses</p>
                <div className="flex flex-wrap gap-1.5">
                  {owner.licenses!.map((l) => (
                    <span key={l} className="badge bg-yellow-50 text-yellow-700">{l}</span>
                  ))}
                </div>
              </div>
            )}

            {/* Contact links */}
            <div className="mt-5 flex flex-wrap gap-3 pt-4 border-t border-gray-100">
              {websiteHref && (
                <a href={websiteHref} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-sm text-primary-600 hover:text-primary-700">
                  <Globe size={14} /> Website
                </a>
              )}
              {linkedinHref && (
                <a href={linkedinHref} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-sm text-primary-600 hover:text-primary-700">
                  <LinkedinIcon size={14} /> LinkedIn
                </a>
              )}
              {card.phone && (
                <a
                  href={`tel:${normalizePhoneForTel(card.phone)}`}
                  className="flex items-center gap-1.5 text-sm text-primary-600 hover:text-primary-700"
                >
                  <Phone size={14} /> {card.phone}
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Join CTA */}
        <div className="mt-6 card card-body text-center">
          <p className="text-gray-600 mb-3">
            Connect with <strong>{owner.full_name}</strong> and other construction & real estate professionals on LinqSync.
          </p>
          <Link to="/signup" className="btn-primary">
            Join LinqSync — free to join
          </Link>
        </div>

        <p className="text-center text-xs text-gray-400 mt-4">
          Powered by{' '}
          <Link to="/" className="text-primary-600 hover:underline">LinqSync</Link>
          {' '}— The professional network for builders.
        </p>
      </div>
    </div>
  );
}
