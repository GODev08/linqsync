import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import { useCommissionAccess } from '../hooks/useCommissionAccess';
import { TIER_2_ANNUAL_LABEL } from '../lib/tier';
import { formatCurrency } from '../lib/utils';
import type { Project } from '../types/database';
import type { CommissionSplit } from '../lib/commission';
import {
  DEMO_DASHBOARD_BRIEFS,
  DEMO_DASHBOARD_STATS,
  type DashboardBrief,
} from '../lib/dashboardDemo';
import { DashboardStats } from '../components/dashboard/DashboardStats';
import { DashboardBriefsSection } from '../components/dashboard/DashboardBriefsSection';
import { DashboardRecentActivity, type ActivityItem } from '../components/dashboard/DashboardRecentActivity';
import { DashboardQuickLinks } from '../components/dashboard/DashboardQuickLinks';
import { Spinner } from '../components/ui/Spinner';
import { markBriefNotificationsRead } from '../lib/briefNotifications';

interface Stats {
  activeBriefs: number;
  guestViews: number;
  bidsIn: number;
  commEarned: number;
}

type ProjectRow = Project & { brief_view_count?: number };

type CommissionRow = {
  project_id: string;
  total_cents: number;
  referrer_pct: number;
  upline_pct: number;
  platform_pct: number;
};

export function DashboardPage() {
  const { user } = useAuthStore();
  const hasCommissionAccess = useCommissionAccess();
  const [stats, setStats] = useState<Stats>({
    activeBriefs: 0,
    guestViews: 0,
    bidsIn: 0,
    commEarned: 0,
  });
  const [briefs, setBriefs] = useState<DashboardBrief[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  /** Set when a query fails — the page then shows an error, never sample numbers. */
  const [loadError, setLoadError] = useState<string | null>(null);
  /** True only for members who have never posted a project (any status). */
  const [isNewMember, setIsNewMember] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!user?.id) return;
    void markBriefNotificationsRead(user.id);
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;

    const load = async () => {
      const [projRes, earningsRes, bidsRes] = await Promise.all([
        supabase
          .from('projects')
          .select('*')
          .eq('owner_id', user.id)
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .limit(10),
        supabase
          .from('referral_earnings')
          .select('earned_cents')
          .eq('earner_id', user.id),
        supabase.from('bids').select('id, project_id'),
      ]);

      const firstError = projRes.error ?? earningsRes.error ?? bidsRes.error;
      if (firstError) {
        setLoadError(firstError.message);
        setLoading(false);
        return;
      }

      const projects = (projRes.data ?? []) as ProjectRow[];
      const projectIds = projects.map((p) => p.id);

      let newMember = false;
      if (projects.length === 0) {
        const { count, error: countError } = await supabase
          .from('projects')
          .select('id', { count: 'exact', head: true })
          .eq('owner_id', user.id);
        if (countError) {
          setLoadError(countError.message);
          setLoading(false);
          return;
        }
        newMember = (count ?? 0) === 0;
      }
      setIsNewMember(newMember);

      let commissionsByProject: Record<string, CommissionSplit> = {};
      if (projectIds.length > 0) {
        const { data: commRows, error: commError } = await supabase
          .from('post_commissions')
          .select('project_id, total_cents, referrer_pct, upline_pct, platform_pct')
          .in('project_id', projectIds)
          .eq('is_active', true);
        if (commError) {
          setLoadError(commError.message);
          setLoading(false);
          return;
        }

        commissionsByProject = Object.fromEntries(
          ((commRows ?? []) as CommissionRow[]).map((c) => [
            c.project_id,
            {
              totalCents: c.total_cents,
              referrerPct: Number(c.referrer_pct),
              uplinePct: Number(c.upline_pct),
              platformPct: Number(c.platform_pct),
            },
          ]),
        );
      }

      const ownerProjectIdSet = new Set(projectIds);
      const bidsIn = ((bidsRes.data ?? []) as Array<{ project_id: string }>).filter((b) =>
        ownerProjectIdSet.has(b.project_id),
      ).length;

      const guestViews = projects.reduce((sum, p) => sum + (p.brief_view_count ?? 0), 0);
      const earnings = (earningsRes.data ?? []) as Array<{ earned_cents: number }>;
      const commEarned = earnings.reduce((s, e) => s + e.earned_cents, 0) / 100;

      setStats({
        activeBriefs: projects.length,
        guestViews,
        bidsIn,
        commEarned,
      });
      setBriefs(
        projects.map((p) => ({
          ...p,
          commission: commissionsByProject[p.id],
        })),
      );

      const projectTitleById = Object.fromEntries(projects.map((p) => [p.id, p.title]));
      const activityItems: ActivityItem[] = [];

      if (projectIds.length > 0) {
        const [guestAct, bidAct, inviteAct] = await Promise.all([
          supabase
            .from('guest_responses')
            .select('id, project_id, responder_name, responder_email, created_at')
            .in('project_id', projectIds)
            .order('created_at', { ascending: false })
            .limit(5),
          supabase
            .from('bids')
            .select('id, project_id, created_at, bidder:public_profiles!bids_bidder_id_fkey(full_name)')
            .in('project_id', projectIds)
            .order('created_at', { ascending: false })
            .limit(5),
          supabase
            .from('invites')
            .select('id, project_id, email, status, created_at')
            .in('project_id', projectIds)
            .eq('sender_id', user.id)
            .order('created_at', { ascending: false })
            .limit(5),
        ]);

        for (const g of guestAct.data ?? []) {
          const row = g as {
            id: string;
            project_id: string;
            responder_name: string | null;
            responder_email: string | null;
            created_at: string;
          };
          activityItems.push({
            id: `gr-${row.id}`,
            projectId: row.project_id,
            projectTitle: projectTitleById[row.project_id] ?? 'Project',
            label: 'New brief response',
            detail: row.responder_name ?? row.responder_email ?? 'Guest',
            at: row.created_at,
          });
        }
        for (const b of bidAct.data ?? []) {
          const raw = b as { id: string; project_id: string; created_at: string; bidder: unknown };
          const bidder = raw.bidder as { full_name: string } | null;
          activityItems.push({
            id: `bid-${raw.id}`,
            projectId: raw.project_id,
            projectTitle: projectTitleById[raw.project_id] ?? 'Project',
            label: 'New bid submitted',
            detail: bidder?.full_name ?? 'Member',
            at: raw.created_at,
          });
        }
        for (const inv of inviteAct.data ?? []) {
          const row = inv as {
            id: string;
            project_id: string;
            email: string | null;
            status: string;
            created_at: string;
          };
          activityItems.push({
            id: `inv-${row.id}`,
            projectId: row.project_id,
            projectTitle: projectTitleById[row.project_id] ?? 'Project',
            label: `Invite ${row.status}`,
            detail: row.email ?? '—',
            at: row.created_at,
          });
        }
      }

      activityItems.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
      setActivity(activityItems.slice(0, 8));

      setLoading(false);
    };

    load();
  }, [user, reloadKey]);

  // Sample briefs/stats only for brand-new members — never as a stand-in for errors.
  const useDemo = !loading && !loadError && isNewMember;
  const displayBriefs = useDemo ? DEMO_DASHBOARD_BRIEFS : briefs;
  const displayStats = useDemo ? DEMO_DASHBOARD_STATS : stats;

  const statItems = useMemo(
    () => [
      {
        label: 'My Projects',
        value: String(displayStats.activeBriefs),
        highlight: 'orange' as const,
        to: '/projects',
      },
      {
        label: 'My Prospects',
        value: String(displayStats.guestViews),
        highlight: 'orange' as const,
        to: '/discover',
      },
      {
        label: 'Bids In',
        value: String(displayStats.bidsIn),
        highlight: 'orange' as const,
        to: '/bids',
      },
      {
        label: 'Commissions Earned',
        value: useDemo
          ? `$${displayStats.commEarned.toLocaleString()}`
          : formatCurrency(displayStats.commEarned),
        highlight: 'orange' as const,
        to: '/earnings',
      },
    ],
    [displayStats, useDemo],
  );

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="animate-fade-in pb-8">
        <h1 className="text-xl sm:text-2xl md:text-[1.75rem] font-bold text-gray-900 tracking-tight mb-6">Dashboard</h1>
        <div className="card card-body text-center py-10">
          <p className="font-semibold text-gray-900">We couldn't load your dashboard.</p>
          <p className="text-sm text-gray-500 mt-1">{loadError}</p>
          <button
            type="button"
            className="btn-primary mt-5"
            onClick={() => {
              setLoadError(null);
              setLoading(true);
              setReloadKey((k) => k + 1);
            }}
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in pb-8">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6 md:mb-8">
        <h1 className="text-xl sm:text-2xl md:text-[1.75rem] font-bold text-gray-900 tracking-tight">Dashboard</h1>
        <Link
          to="/projects/new"
          className="text-sm font-semibold text-brand-orange hover:text-brand-orange-dark whitespace-nowrap"
        >
          + Post with commission
        </Link>
      </header>

      <DashboardStats stats={statItems} sample={useDemo} />

      <DashboardBriefsSection briefs={displayBriefs} showDemoHint={useDemo} />

      <DashboardQuickLinks />

      <DashboardRecentActivity
        items={useDemo ? [] : activity}
        emptyMessage={
          useDemo
            ? 'Sample briefs only — post a project to see live activity.'
            : undefined
        }
      />

      {!hasCommissionAccess && !useDemo && (
        <div className="mt-10 bg-[#1c2838] rounded-xl px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-white font-semibold">Activate commission access</p>
            <p className="text-slate-400 text-sm mt-0.5">
              Posting is free. Tier 2 ({TIER_2_ANNUAL_LABEL}/year) unlocks referral commissions and earnings.
            </p>
          </div>
          <Link
            to="/billing"
            className="inline-flex items-center justify-center rounded-lg bg-brand-orange hover:bg-brand-orange-dark text-white font-semibold px-5 py-2.5 shrink-0"
          >
            Activate →
          </Link>
        </div>
      )}
    </div>
  );
}
