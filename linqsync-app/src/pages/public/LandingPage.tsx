import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { LinqLogoMark } from '../../components/brand/LinqLogoMark';
import { PublicHeader } from '../../components/layout/PublicHeader';

const PILLS: Array<{ icon: string; text: string }> = [
  { icon: '🔨', text: 'Civil engineer invites architect' },
  { icon: '💰', text: 'Investor invites lenders' },
  { icon: '🏠', text: 'Homeowner invites contractors' },
  { icon: '🏢', text: 'Developer bids out shopping center' },
  { icon: '🚀', text: 'Set your own referral commission' },
  { icon: '🔗', text: 'Share with anyone — no account needed' },
];

export function LandingPage() {
  return (
    <div className="min-h-screen bg-slate-900 text-white">
      <PublicHeader active="home" />

      <main className="relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'linear-gradient(rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.06) 1px, transparent 1px)',
            backgroundSize: '64px 64px',
          }}
        />
        <div className="relative max-w-5xl mx-auto px-4 sm:px-6 pt-12 sm:pt-16 pb-10 sm:pb-12 text-center">
          <LinqLogoMark variant="gold" size={80} className="mx-auto rounded-sm max-h-16 sm:max-h-20 w-auto" />

          <h1 className="mt-10 sm:mt-12 text-3xl sm:text-5xl md:text-6xl font-black leading-tight">
            Where the build world{' '}
            <span className="text-brand-orange">connects &amp; transacts</span>
          </h1>
          <p className="mt-6 text-slate-300 max-w-2xl mx-auto text-lg">
            Post your project. Share a brief with anyone. Set your own commission.
            Invite the right people — member or not — at the click of a button.
          </p>

          <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link to="/signup" className="btn bg-brand-orange hover:bg-brand-orange-dark text-white px-8 py-3.5 text-base font-bold">
              Get started free
            </Link>
            <Link to="/dashboard" className="btn border border-white/30 bg-transparent hover:bg-white/10 text-white px-8 py-3.5 text-base">
              See demo dashboard <ArrowRight size={16} />
            </Link>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-300">
            {PILLS.map(({ icon, text }) => (
              <span key={text} className="bg-white/10 rounded-full px-3 py-2 inline-flex items-center gap-1.5">
                <span>{icon}</span>
                {text}
              </span>
            ))}
          </div>
        </div>

        <div className="relative max-w-5xl mx-auto px-6 pb-16 border-t border-white/10 pt-10 text-center">
          <p className="text-slate-400 text-sm md:text-base max-w-xl mx-auto leading-relaxed">
            Free to join. Free to post projects. Commission access when you&apos;re ready to earn.
          </p>
        </div>
      </main>
    </div>
  );
}
