import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { PublicHeader } from '../../components/layout/PublicHeader';
import { PricingCtaButton } from '../../components/pricing/PricingCtaButton';
import { useAuthStore } from '../../store/authStore';
import { PRICING, TIER_1_INCLUDED, TIER_2_INCLUDED } from '../../lib/pricingModel';
import { TIER_2_ANNUAL_LABEL } from '../../lib/tier';

function FeatureList({ items }: { items: readonly string[] }) {
  return (
    <ul className="mt-6 space-y-3">
      {items.map((f) => (
        <li key={f} className="flex items-start gap-3 text-sm text-slate-600">
          <Check size={16} className="text-emerald-600 shrink-0 mt-0.5" strokeWidth={2.5} />
          <span>{f}</span>
        </li>
      ))}
    </ul>
  );
}

export function PricingPage() {
  const user = useAuthStore((s) => s.user);

  return (
    <div className="min-h-screen bg-[#fdfaf3]">
      <PublicHeader active="pricing" />

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-12 md:py-16">
        <div className="text-center max-w-2xl mx-auto">
          <h1 className="text-2xl sm:text-4xl font-bold text-[#1a2533] tracking-tight leading-tight">
            Free to join. Pay only for commission access.
          </h1>
          <p className="mt-3 text-base md:text-lg text-slate-500 leading-relaxed">
            Post projects, share your card, and collaborate at no cost. Activate Tier 2 when you
            want to participate in the commission economy.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 flex flex-col">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Tier 1</p>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="text-4xl font-black text-brand-orange">$0</span>
            </div>
            <p className="text-sm text-slate-500 mt-1">{PRICING.tier1Label}</p>
            <FeatureList items={TIER_1_INCLUDED} />
            <div className="mt-8">
              <PricingCtaButton variant="dark">
                {user ? 'Go to dashboard' : 'Join free'}
              </PricingCtaButton>
            </div>
          </div>

          <div className="bg-white rounded-2xl border-2 border-brand-orange/40 shadow-md p-6 flex flex-col relative">
            <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-brand-orange text-white text-xs font-bold px-3 py-1 rounded-full whitespace-nowrap">
              Commission economy
            </span>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Tier 2</p>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="text-4xl font-black text-brand-orange">{TIER_2_ANNUAL_LABEL}</span>
              <span className="text-sm text-slate-500">/ year</span>
            </div>
            <p className="text-sm text-slate-500 mt-1">One-time annual service agreement</p>
            <FeatureList items={TIER_2_INCLUDED} />
            <div className="mt-8">
              {user ? (
                <Link
                  to="/billing"
                  className="block w-full text-center rounded-xl font-semibold py-3.5 px-4 bg-brand-orange hover:bg-brand-orange-dark text-white transition-colors"
                >
                  Activate Commission Access
                </Link>
              ) : (
                <PricingCtaButton variant="orange">Join free first</PricingCtaButton>
              )}
            </div>
          </div>
        </div>

        <p className="text-center text-sm text-slate-500 mt-8">{PRICING.successFeeNote}</p>
      </main>
    </div>
  );
}
