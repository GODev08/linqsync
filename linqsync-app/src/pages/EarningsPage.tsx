import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Copy, Check, Link2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuthStore } from '../store/authStore';
import { Spinner } from '../components/ui/Spinner';
import { STRIPE_CONNECT_COUNTRY_OPTIONS } from '../lib/international';
import { startConnectOnboarding } from '../lib/connectPayouts';
import { loadEarningsDashboard, sumEarningsCents, centsToUsd, type EarningsDashboardData } from '../lib/earnings';
import { formatCurrency, getReferralLink, copyToClipboard } from '../lib/utils';
import { ReferralTreePanel } from '../components/earnings/ReferralTreePanel';
import { LevelEarningsPanel } from '../components/earnings/LevelEarningsPanel';
import { PayoutHistoryTable } from '../components/earnings/PayoutHistoryTable';
import { SharedBriefsPanel } from '../components/earnings/SharedBriefsPanel';
import { EarningsActivityTable } from '../components/earnings/EarningsActivityTable';

export function EarningsPage() {
  const { user, fetchProfile } = useAuthStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState<EarningsDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [connectCountry, setConnectCountry] = useState('US');
  const [connectLoading, setConnectLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    setLoading(true);
    void loadEarningsDashboard(user.id).then((d) => {
      if (!cancelled) {
        setData(d);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  useEffect(() => {
    const connectReturn = searchParams.get('connect');
    if (!connectReturn || !user?.auth_id) return;
    void (async () => {
      await fetchProfile(user.auth_id);
      if (connectReturn === 'return') {
        toast.success('Payout account updated.');
      }
      setSearchParams({}, { replace: true });
    })();
  }, [searchParams, setSearchParams, user?.auth_id, fetchProfile]);

  const totals = useMemo(() => {
    if (!data) return { total: 0, pending: 0, paid: 0 };
    const total = sumEarningsCents(data.recentEarnings);
    const pending = sumEarningsCents(data.recentEarnings, 'pending');
    const paid = sumEarningsCents(data.recentEarnings, 'paid');
    const paidFromPayouts = data.payouts
      .filter((p) => p.status === 'paid')
      .reduce((s, p) => s + p.total_cents, 0);
    return {
      total: centsToUsd(total),
      pending: centsToUsd(pending),
      paid: centsToUsd(paidFromPayouts > 0 ? paidFromPayouts : paid),
    };
  }, [data]);

  const shareLink = user?.referral_code ? getReferralLink(user.referral_code) : '';

  const handleCopyLink = async () => {
    if (!shareLink) return;
    await copyToClipboard(shareLink);
    setCopied(true);
    toast.success('Referral link copied');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleConnectOnboarding = async () => {
    setConnectLoading(true);
    try {
      const url = await startConnectOnboarding(connectCountry);
      if (url) window.location.href = url;
      else toast.error('Could not start payout setup.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payout setup failed');
    }
    setConnectLoading(false);
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );
  }

  const hasConnect = !!user?.stripe_connect_account_id;
  const dashboard = data!;

  return (
    <div className="animate-fade-in max-w-6xl">
      <div className="page-header">
        <h1 className="page-title">Earnings dashboard</h1>
        <p className="page-subtitle">
          Referral tree, per-level commissions, activity, and payout history — fully transparent.
        </p>
      </div>

      {user?.referral_code && (
        <div className="card card-body mb-6 shadow-sm flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
              Your referral link
            </p>
            <p className="text-sm font-mono text-gray-800 truncate">{shareLink}</p>
            <p className="text-xs text-gray-500 mt-1">
              Code: <strong>{user.referral_code}</strong> — recruits appear in your tree below.
            </p>
          </div>
          <button type="button" onClick={handleCopyLink} className="btn-primary btn-sm shrink-0">
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        <div className="card card-body text-center shadow-sm">
          <div className="text-3xl font-black text-brand-orange">{formatCurrency(totals.total)}</div>
          <div className="text-[11px] tracking-widest text-gray-500 mt-1 font-medium">TOTAL EARNED</div>
        </div>
        <div className="card card-body text-center shadow-sm">
          <div className="text-3xl font-black text-amber-600">{formatCurrency(totals.pending)}</div>
          <div className="text-[11px] tracking-widest text-gray-500 mt-1 font-medium">PENDING</div>
        </div>
        <div className="card card-body text-center shadow-sm">
          <div className="text-3xl font-black text-emerald-600">{formatCurrency(totals.paid)}</div>
          <div className="text-[11px] tracking-widest text-gray-500 mt-1 font-medium">PAID OUT</div>
        </div>
      </div>

      <section className="mb-8 card card-body shadow-sm">
        <h2 className="text-lg font-bold text-gray-900 mb-1">Briefs you have shared</h2>
        <p className="text-sm text-gray-600 mb-4">
          What came through your tracked links. Repeat opens from the same place count once a day.
        </p>
        <SharedBriefsPanel briefs={dashboard.sharedBriefs} />
      </section>

      <section className="mb-8">
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <h2 className="text-lg font-bold text-gray-900">Per-level earnings</h2>
          <span className="inline-flex items-center rounded-full bg-brand-orange/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-brand-orange">
            Coming soon
          </span>
        </div>
        <p className="text-sm text-gray-600 mb-4">
          Multi-level referral earnings are not live yet. The rates below are planned and may change before launch;
          your recruits are already tracked.
        </p>
        <LevelEarningsPanel
          rates={dashboard.rates}
          downline={dashboard.downline}
          levelStats={dashboard.levelStats}
        />
      </section>

      <section className="mb-8 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card card-body shadow-sm">
          <h2 className="text-lg font-bold text-gray-900 mb-1 flex items-center gap-2">
            <Link2 size={18} className="text-primary-600" />
            Referral tree
          </h2>
          <p className="text-sm text-gray-600 mb-4">
            Members you recruited (and their recruits), up to 5 levels.
          </p>
          <ReferralTreePanel tree={dashboard.tree} />
        </div>

        <div className="card card-body shadow-sm">
          <h2 className="text-lg font-bold text-gray-900 mb-1">Payout history</h2>
          <p className="text-sm text-gray-600 mb-4">Monthly Stripe Connect transfers to your bank.</p>
          <PayoutHistoryTable payouts={dashboard.payouts} />
        </div>
      </section>

      <section className="card overflow-hidden shadow-sm mb-8">
        <div className="card-body border-b border-gray-100">
          <h2 className="text-lg font-bold text-gray-900">Earnings activity</h2>
          <p className="text-sm text-gray-600">Referral earnings from your network and commission activity.</p>
        </div>
        <EarningsActivityTable earnings={dashboard.recentEarnings} />
      </section>

      <section className="card card-body shadow-sm">
        <h2 className="font-semibold text-gray-900 mb-1">Receive payouts (Stripe Connect)</h2>
        <p className="text-sm text-gray-600 mb-4">
          {hasConnect
            ? 'Your payout account is linked. Update details in Stripe if you change banks or country.'
            : 'Link a bank account in your country to receive monthly referral payouts.'}
        </p>
        <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
          <div className="sm:w-64">
            <label className="label">Payout country</label>
            <select
              className="input"
              value={connectCountry}
              onChange={(e) => setConnectCountry(e.target.value)}
              disabled={connectLoading}
            >
              {STRIPE_CONNECT_COUNTRY_OPTIONS.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={handleConnectOnboarding}
            className="btn-primary shrink-0"
            disabled={connectLoading}
          >
            {connectLoading
              ? 'Redirecting…'
              : hasConnect
                ? 'Update payout details'
                : 'Set up payouts'}
          </button>
        </div>
      </section>
    </div>
  );
}
