import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import type { PublicProfile } from '../../types/database';
import { storeReferrerCode } from '../../lib/referralStorage';
import { ArrowRight } from 'lucide-react';
import { LinqLogo } from '../../components/brand/LinqLogo';
import { LinqLogoMark } from '../../components/brand/LinqLogoMark';
import { Avatar } from '../../components/ui/Avatar';
import { getRoleLabel } from '../../lib/utils';
import { COMMISSION_RATES } from '../../lib/constants';

export function ReferralLandingPage() {
  const [params] = useSearchParams();
  const refCode = params.get('ref') ?? '';
  const [referrer, setReferrer] = useState<PublicProfile | null>(null);

  useEffect(() => {
    if (!refCode) return;
    storeReferrerCode(refCode);

    // Visitors cannot read users: resolve the code via RPC, then read the public profile.
    const load = async () => {
      const { data: resolved } = await supabase.rpc('resolve_signup_referrer', {
        p_referrer_code: refCode,
        p_signup_email: null,
      });
      const referrerId = (resolved as { referrer_id?: string | null } | null)?.referrer_id;
      if (!referrerId) return;
      const { data } = await supabase
        .from('public_profiles')
        .select('*')
        .eq('id', referrerId)
        .maybeSingle();
      if (data) setReferrer(data as PublicProfile);
    };
    void load();
  }, [refCode]);

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between max-w-6xl mx-auto">
        <LinqLogo variant="light" linkTo="/" />
        <Link to="/login" className="btn-secondary btn-sm">Sign in</Link>
      </header>

      <div className="max-w-4xl mx-auto px-4 py-16 text-center">
        {referrer ? (
          <div className="mb-8 inline-flex flex-col items-center gap-3 bg-white rounded-2xl px-8 py-5 shadow-sm border border-gray-200">
            <Avatar src={referrer.avatar_url} name={referrer.full_name} size="lg" />
            <div>
              <p className="text-sm text-gray-500">Invited by</p>
              <p className="font-bold text-gray-900">{referrer.full_name}</p>
              <p className="text-sm text-primary-600">{getRoleLabel(referrer.role)}</p>
            </div>
          </div>
        ) : (
          <LinqLogoMark size={64} className="mx-auto mb-6" />
        )}

        <h1 className="text-5xl font-bold text-gray-900 leading-tight mb-4">
          You're invited to<br />
          <span className="text-primary-600">LinqSync</span>
        </h1>
        <p className="text-xl text-gray-500 mb-8 max-w-2xl mx-auto">
          The professional network built for construction and real estate. Post projects, find talent, and earn referral commissions.
        </p>

        <Link
          to={refCode ? `/signup?ref=${encodeURIComponent(refCode)}` : '/signup'}
          className="btn-primary btn-lg text-base px-8"
        >
          Create your free account <ArrowRight size={18} />
        </Link>
        <p className="text-sm text-gray-400 mt-3">Free to join · Card required only when you publish a brief</p>

        {/* Features */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-16 text-left">
          {[
            { title: 'Professional Card', desc: 'Get a shareable profile with QR code. Share it with anyone — no login needed.' },
            { title: 'Post & Bid on Projects', desc: 'Post your projects, invite professionals, and manage bids in one place.' },
            { title: 'Earn Referral Commissions', desc: 'Earn on post commissions and network activity when professionals you refer close deals.' },
          ].map((f) => (
            <div key={f.title} className="card card-body">
              <h3 className="font-bold text-gray-900 mb-2">{f.title}</h3>
              <p className="text-sm text-gray-500">{f.desc}</p>
            </div>
          ))}
        </div>

        {/* Commission table */}
        <div className="mt-12 card overflow-hidden">
          <div className="card-header flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-gray-900">Referral Commission Structure</h3>
            <span className="inline-flex items-center rounded-full bg-brand-orange/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-brand-orange">
              Coming soon
            </span>
          </div>
          <p className="px-6 pt-3 text-xs text-gray-500 text-left">
            Multi-level referral earnings are not live yet. The rates below are planned and may change before launch.
          </p>
          <div className="divide-y divide-gray-100">
            {COMMISSION_RATES.map((r) => (
              <div key={r.level} className="px-6 py-3 flex items-center justify-between text-sm">
                <span className="text-gray-600">Level {r.level} referral</span>
                <div className="flex items-center gap-3">
                  <span className="badge-gray">{r.rate}%</span>
                  <span className="font-semibold text-gray-900">of qualifying referral earnings</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12">
          <Link
            to={refCode ? `/signup?ref=${encodeURIComponent(refCode)}` : '/signup'}
            className="btn-primary btn-lg text-base px-10"
          >
            Join now — free to start
          </Link>
        </div>
      </div>
    </div>
  );
}
