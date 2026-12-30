import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, Inbox, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import type { BidStatus, Project } from '../types/database';
import { BID_STATUS_LABELS } from '../lib/constants';
import {
  canSubmitOnProject,
  loadIncomingBids,
  loadMyBids,
  loadOpenBidProjects,
  type BidOpportunity,
  type BidWithBidderProfile,
  type BidWithProject,
} from '../lib/bids';
import { MyBidCard } from '../components/bids/MyBidCard';
import { BidReviewCard } from '../components/bids/BidReviewCard';
import { SubmitBidModal } from '../components/bids/SubmitBidModal';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import { formatDate } from '../lib/utils';

type Tab = 'mine' | 'incoming' | 'opportunities';

export function BidsPage() {
  const { user } = useAuthStore();
  const [tab, setTab] = useState<Tab>('mine');
  const [loading, setLoading] = useState(true);
  const [myBids, setMyBids] = useState<BidWithProject[]>([]);
  const [incoming, setIncoming] = useState<BidWithBidderProfile[]>([]);
  const [openProjects, setOpenProjects] = useState<BidOpportunity[]>([]);
  const [statusFilter, setStatusFilter] = useState<BidStatus | 'all'>('all');
  const [submitTarget, setSubmitTarget] = useState<Project | null>(null);
  const [projectTitles, setProjectTitles] = useState<Record<string, string>>({});

  const reload = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    const [mine, inc, open] = await Promise.all([
      loadMyBids(user.id),
      loadIncomingBids(user.id),
      loadOpenBidProjects(user.id),
    ]);
    setMyBids(mine);
    setIncoming(inc);
    setOpenProjects(open);

    const titleMap: Record<string, string> = {};
    for (const b of mine) {
      if (b.project?.title) titleMap[b.project_id] = b.project.title;
    }
    const incomingIds = [...new Set(inc.map((b) => b.project_id))];
    if (incomingIds.length > 0) {
      const { data } = await supabase.from('projects').select('id, title').in('id', incomingIds);
      for (const p of data ?? []) titleMap[p.id] = p.title;
    }
    setProjectTitles(titleMap);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const filteredMyBids = useMemo(() => {
    if (statusFilter === 'all') return myBids;
    return myBids.filter((b) => b.status === statusFilter);
  }, [myBids, statusFilter]);

  const incomingByProject = useMemo(() => {
    const map = new Map<string, { title: string; bids: BidWithBidderProfile[] }>();
    for (const bid of incoming) {
      const key = bid.project_id;
      if (!map.has(key)) {
        map.set(key, {
          title: projectTitles[key] ?? 'Project brief',
          bids: [],
        });
      }
      map.get(key)!.bids.push(bid);
    }
    return map;
  }, [incoming, projectTitles]);

  const patchBidStatus = (bidId: string, status: BidStatus) => {
    setMyBids((prev) => prev.map((b) => (b.id === bidId ? { ...b, status } : b)));
    setIncoming((prev) => prev.map((b) => (b.id === bidId ? { ...b, status } : b)));
  };

  if (!user) return null;

  return (
    <div className="animate-fade-in max-w-5xl">
      <div className="page-header">
        <h1 className="page-title">Bid management</h1>
        <p className="page-subtitle">
          Submit bids on open briefs, review incoming bids on your projects, and update status through
          qualification and award.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 mb-6 border-b border-gray-200">
        {(
          [
            ['mine', 'My bids', myBids.length],
            ['incoming', 'Review bids', incoming.length],
            ['opportunities', 'Find projects', openProjects.filter((p) => !p.my_bid_id).length],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px ${
              tab === key
                ? 'border-primary-600 text-primary-600'
                : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            {label}
            {count > 0 && <span className="ml-1 text-xs font-normal text-gray-400">({count})</span>}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Spinner />
        </div>
      ) : (
        <>
          {tab === 'mine' && (
            <>
              <div className="flex flex-wrap items-center gap-3 mb-4">
                <label className="text-sm text-gray-600 flex items-center gap-2">
                  Status
                  <select
                    className="input py-1.5 text-sm w-auto"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as BidStatus | 'all')}
                  >
                    <option value="all">All</option>
                    {(Object.keys(BID_STATUS_LABELS) as BidStatus[]).map((s) => (
                      <option key={s} value={s}>
                        {BID_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {filteredMyBids.length === 0 ? (
                <EmptyState
                  icon={<Briefcase size={22} />}
                  title="No bids yet"
                  description="Browse open projects or respond to a brief share link to submit your first bid."
                  action={
                    <button type="button" onClick={() => setTab('opportunities')} className="btn-primary btn-sm">
                      Find projects
                    </button>
                  }
                />
              ) : (
                <div className="space-y-4">
                  {filteredMyBids.map((bid) => (
                    <MyBidCard key={bid.id} bid={bid} onUpdated={patchBidStatus} />
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'incoming' && (
            <>
              {incoming.length === 0 ? (
                <EmptyState
                  icon={<Inbox size={22} />}
                  title="No bids to review"
                  description="When members bid on your open briefs, they appear here. Use the collaboration room for full pipeline management."
                  action={
                    <Link to="/dashboard" className="btn-primary btn-sm">
                      Project briefs
                    </Link>
                  }
                />
              ) : (
                <div className="space-y-8">
                  {[...incomingByProject.entries()].map(([projectId, group]) => (
                    <section key={projectId}>
                      <div className="flex items-center justify-between mb-3">
                        <h2 className="font-bold text-gray-900">{group.title}</h2>
                        <Link
                          to={`/projects/${projectId}`}
                          className="text-sm text-primary-600 font-semibold hover:underline"
                        >
                          Open collaboration room →
                        </Link>
                      </div>
                      <div className="space-y-3">
                        {group.bids.map((bid) => (
                          <BidReviewCard
                            key={bid.id}
                            bid={bid}
                            projectTitle={group.title}
                            showProjectLink={false}
                            isOwner
                            onUpdated={patchBidStatus}
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'opportunities' && (
            <>
              <p className="text-sm text-gray-600 mb-4">
                Briefs open for bids, and invite-only briefs you accepted an invite to.
              </p>
              {openProjects.length === 0 ? (
                <EmptyState
                  icon={<Search size={22} />}
                  title="No open projects"
                  description="Check Discover for commission briefs or ask owners to set visibility to open bids."
                  action={
                    <Link to="/discover" className="btn-primary btn-sm">
                      Discover
                    </Link>
                  }
                />
              ) : (
                <div className="space-y-3">
                  {openProjects.map((project) => {
                    const check = canSubmitOnProject(project, user.id, !!project.my_bid_id);
                    return (
                      <div key={project.id} className="card card-body flex flex-col sm:flex-row sm:items-center gap-4">
                        <div className="flex-1 min-w-0">
                          <Link
                            to={`/projects/${project.id}`}
                            className="font-semibold text-gray-900 hover:text-primary-600"
                          >
                            {project.title}
                          </Link>
                          {project.invited && <span className="badge-success ml-2">You&apos;re invited</span>}
                          <p className="text-sm text-gray-500 mt-0.5">
                            {project.location ?? '—'}
                            {project.bid_deadline && (
                              <> · Deadline {formatDate(project.bid_deadline)}</>
                            )}
                          </p>
                          {!check.allowed && (
                            <p className="text-xs text-amber-700 mt-1">{check.reason}</p>
                          )}
                        </div>
                        {project.my_bid_id ? (
                          <Link to={`/projects/${project.id}`} className="btn-secondary btn-sm shrink-0">
                            View your bid
                          </Link>
                        ) : check.allowed ? (
                          <button
                            type="button"
                            onClick={() => setSubmitTarget(project)}
                            className="btn-primary btn-sm shrink-0"
                          >
                            Submit bid
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </>
      )}

      {submitTarget && (
        <SubmitBidModal
          open={!!submitTarget}
          onClose={() => setSubmitTarget(null)}
          projectId={submitTarget.id}
          projectTitle={submitTarget.title}
          shareToken={submitTarget.share_token}
          bidderId={user.id}
          onSubmitted={() => {
            setSubmitTarget(null);
            void reload();
          }}
        />
      )}
    </div>
  );
}
