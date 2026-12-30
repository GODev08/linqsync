import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import type { Bid, Invite, Project } from '../types/database';
import { formatCurrency, formatDate, getInitials, getRoleLabel } from '../lib/utils';
import { formatBudgetEstimate } from '../lib/formatBudget';
import { Spinner } from '../components/ui/Spinner';
import { StagePipeline } from '../components/collaboration/StagePipeline';
import {
  type CollaborationStage,
  bidStageBadge,
  pipelineStepForBid,
  stageLabel,
} from '../lib/collaborationRoom';
import { calcCommission, formatUsdFromCents, type CommissionSplit } from '../lib/commission';
import { sendProjectInvite, isValidInviteContact } from '../lib/invites';
import { SendInviteRow } from '../components/invites/SendInviteRow';
import { updateBidStatus as updateBidStatusApi } from '../lib/bids';
import { MessageThread } from '../components/messaging/MessageThread';
import { messagesThreadPath } from '../lib/messaging';
import { BriefAttachmentsList } from '../components/brief/BriefAttachmentsList';
import { documentsChunkAttachmentPaths } from '../lib/projectAttachments';
import { ClaimsReviewPanel, type ReferredActivity } from '../components/collaboration/ClaimsReviewPanel';
import { loadProjectClaims, type ProjectClaim } from '../lib/claims';
import { ProjectSettingsModal } from '../components/collaboration/ProjectSettingsModal';
import { visibilityLabel } from '../lib/projectSettings';

type Chunk = {
  id: string;
  title: string;
  body: string | null;
  chunk_type: string;
  visible_to_guests: boolean;
  status: string;
  attachments: string[] | null;
};

type GuestResponse = {
  id: string;
  responder_name: string | null;
  responder_firm: string | null;
  responder_role: string | null;
  responder_email: string | null;
  message: string;
  bid_amount: number | null;
  status: string;
  created_at: string;
  referrer_id: string | null;
  referrer?: { full_name: string } | null;
};

type BidRow = Bid & {
  bidder: { full_name: string; role: string; firm_name?: string | null } | null;
  referrer?: { full_name: string } | null;
};

const AVATAR_COLORS = ['#1C2B3A', '#4A3A8A', '#1A6645', '#D4500A', '#1A3A5C'];

function avatarColor(name: string): string {
  let n = 0;
  for (let i = 0; i < name.length; i++) n += name.charCodeAt(i);
  return AVATAR_COLORS[n % AVATAR_COLORS.length];
}

export function ProjectCollaborationRoomPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuthStore();

  const [loading, setLoading] = useState(true);
  const [project, setProject] = useState<Project | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [claims, setClaims] = useState<ProjectClaim[]>([]);
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [bids, setBids] = useState<BidRow[]>([]);
  const [guestResponses, setGuestResponses] = useState<GuestResponse[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [commission, setCommission] = useState<CommissionSplit | null>(null);
  const [stage, setStage] = useState<CollaborationStage>('qualify');
  const [threadBidId, setThreadBidId] = useState<string | null>(null);
  const [inviteContact, setInviteContact] = useState('');
  const [inviteRole, setInviteRole] = useState('');
  const [inviteSending, setInviteSending] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const [projRes, chunksRes, bidsRes, guestRes, invitesRes, commRes, claimRows] = await Promise.all([
      supabase.from('projects').select('*').eq('id', id).single(),
      supabase
        .from('project_chunks')
        .select('id, title, body, chunk_type, visible_to_guests, status, attachments')
        .eq('project_id', id)
        .order('sort_order', { ascending: true }),
      supabase
        .from('bids')
        .select('*, bidder:public_profiles!bids_bidder_id_fkey(full_name, role, firm_name), referrer:public_profiles!bids_referrer_id_fkey(full_name)')
        .eq('project_id', id)
        .order('created_at', { ascending: false }),
      supabase
        .from('guest_responses')
        .select(
          'id, responder_name, responder_firm, responder_role, responder_email, message, bid_amount, status, created_at, referrer_id, referrer:public_profiles!guest_responses_referrer_id_fkey(full_name)',
        )
        .eq('project_id', id)
        .order('created_at', { ascending: false }),
      supabase.from('invites').select('*').eq('project_id', id).order('created_at', { ascending: false }),
      supabase
        .from('post_commissions')
        .select('total_cents, referrer_pct, upline_pct, platform_pct')
        .eq('project_id', id)
        .eq('is_active', true)
        .maybeSingle(),
      loadProjectClaims(id),
    ]);

    setProject(projRes.data as Project | null);
    setChunks((chunksRes.data ?? []) as Chunk[]);
    setBids((bidsRes.data ?? []) as BidRow[]);
    setGuestResponses((guestRes.data ?? []) as unknown as GuestResponse[]);
    setInvites(invitesRes.data ?? []);
    setClaims(claimRows);

    if (!commRes.data) {
      setCommission(null);
    } else {
      const c = commRes.data as {
        total_cents: number;
        referrer_pct: number;
        upline_pct: number;
        platform_pct: number;
      };
      setCommission({
        totalCents: c.total_cents,
        referrerPct: Number(c.referrer_pct),
        uplinePct: Number(c.upline_pct),
        platformPct: Number(c.platform_pct),
      });
    }

    setLoading(false);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const isOwner = project?.owner_id === user?.id;
  const shortlisted = bids.filter((b) => b.status === 'shortlisted');
  const qualifying = bids.filter((b) => !['rejected', 'withdrawn', 'accepted'].includes(b.status));
  const declined = bids.filter((b) => b.status === 'rejected');
  const awarded = bids.filter((b) => b.status === 'accepted');

  const stageMeta = useMemo(() => {
    const published = project?.status === 'active';
    return {
      brief: {
        countLabel: published ? 'Published' : 'Draft',
        done: published,
        locked: false,
      },
      expressions: {
        countLabel: `${guestResponses.length} received`,
        done: guestResponses.length > 0,
        locked: false,
      },
      qualify: {
        countLabel: `${qualifying.length} active`,
        done: qualifying.length > 0,
        locked: false,
      },
      shortlist: {
        countLabel: `${shortlisted.length} so far`,
        done: shortlisted.length > 0,
        locked: qualifying.length === 0 && guestResponses.length === 0,
      },
      award: {
        countLabel: awarded.length ? 'Complete' : 'Pending',
        done: awarded.length > 0,
        locked: shortlisted.length === 0,
      },
    };
  }, [project, guestResponses, qualifying, shortlisted, awarded]);

  const updateBidStatus = async (bidId: string, status: string) => {
    const result = await updateBidStatusApi(bidId, status as Bid['status']);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setBids((prev) => prev.map((b) => (b.id === bidId ? { ...b, status: status as Bid['status'] } : b)));
    toast.success('Bid status updated');
  };

  const handleInvite = async () => {
    if (!user || !project || !isValidInviteContact(inviteContact)) {
      toast.error('Enter a valid email or phone');
      return;
    }
    if (!inviteRole) {
      toast.error('Select the role you are inviting them for.');
      return;
    }
    setInviteSending(true);
    const result = await sendProjectInvite({
      projectId: project.id,
      senderId: user.id,
      contact: inviteContact.trim(),
      role: inviteRole,
    });
    setInviteSending(false);
    if (result.error) {
      toast.error(result.error.message);
      return;
    }
    toast.success(result.emailSent ? 'Invite sent!' : result.emailNote ?? 'Invite saved');
    setInviteContact('');
    setInviteRole('');
    void load();
  };

  const copyShareLink = () => {
    if (!project?.share_token) {
      toast.error('No share link for this project');
      return;
    }
    void navigator.clipboard.writeText(`${window.location.origin}/brief/${project.share_token}`);
    toast.success('Share link copied');
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="text-center py-20 text-gray-500">
        Project not found.{' '}
        <Link to="/dashboard" className="text-brand-orange font-semibold">
          Back to dashboard
        </Link>
      </div>
    );
  }

  if (!isOwner) {
    return (
      <div className="text-center py-20 max-w-md mx-auto">
        <p className="text-gray-600 mb-4">This collaboration room is for the project owner. Your bids and invites are under Bids and Invites.</p>
        {project.share_token && (
          <Link to={`/brief/${project.share_token}`} className="btn-primary inline-flex">
            View public brief
          </Link>
        )}
      </div>
    );
  }

  const comm = commission ? calcCommission(commission) : null;
  const referredActivity: ReferredActivity[] = [
    ...guestResponses.flatMap((r) => (r.referrer_id
      ? [{ id: r.id, referrerId: r.referrer_id, name: r.responder_name ?? 'A guest', email: r.responder_email, kind: 'responded' as const, at: r.created_at }]
      : [])),
    ...bids.flatMap((b) => (b.referrer_id
      ? [{ id: b.id, referrerId: b.referrer_id, name: b.bidder?.full_name ?? 'A member', email: null, kind: 'bid' as const, at: b.created_at }]
      : [])),
  ];
  const threadBid = bids.find((b) => b.id === threadBidId);

  return (
    <div className="animate-fade-in -mx-4 md:-mx-6 lg:-mx-8 -mt-2">
      <div className="bg-[#1C2B3A] text-white px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <Link to="/dashboard" className="text-sm text-white/60 hover:text-white flex items-center gap-1">
            ← Dashboard
          </Link>
          <span className="font-bold text-lg tracking-tight">
            linq<span className="text-[#E87A3C]">sync</span>
          </span>
        </div>
        <span className="text-xs text-white/50 hidden sm:inline">Project collaboration room</span>
      </div>

      <div className="flex flex-col lg:flex-row min-h-[calc(100vh-8rem)] bg-[#F7F5F0]">
        <div className="flex-1 p-4 md:p-5 min-w-0">
          <div className="bg-[#1C2B3A] rounded-xl p-4 md:p-5 mb-5 flex flex-col md:flex-row justify-between gap-4">
            <div>
              <p className="text-[0.68rem] font-semibold uppercase tracking-wider text-white/45 mb-1">
                {project.project_type}
              </p>
              <h1 className="text-xl font-bold text-white">{project.title}</h1>
              <p className="text-xs text-white/45 mt-1">
                📍 {project.location ?? '—'} · {formatBudgetEstimate(project.budget_estimate)} Est.
                {project.bid_deadline && <> · Bid deadline {formatDate(project.bid_deadline)}</>}
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                {project.authority_post_verified ? (
                  <span className="text-[0.7rem] font-semibold rounded px-2 py-0.5 bg-[#1A6645]/30 text-[#6DD4A0]">
                    ✓ Authority verified
                  </span>
                ) : project.authority_type ? (
                  <span className="text-[0.7rem] font-semibold rounded px-2 py-0.5 bg-white/10 text-white/60">
                    Authority declared · verification pending
                  </span>
                ) : null}
                {comm && (
                  <span className="text-[0.7rem] font-semibold rounded px-2 py-0.5 bg-amber-500/25 text-amber-200">
                    💸 {formatUsdFromCents(comm.referrer)} commission active
                  </span>
                )}
                <span className="text-[0.7rem] font-semibold rounded px-2 py-0.5 bg-white/10 text-white/80">
                  {visibilityLabel(project.visibility)}
                </span>
                <span className="text-[0.7rem] font-semibold rounded px-2 py-0.5 bg-orange-500/25 text-[#E87A3C]">
                  {bids.length} bidders in pipeline
                </span>
              </div>
            </div>
            <div className="flex gap-2 shrink-0">
              <button type="button" onClick={copyShareLink} className="text-xs font-semibold px-3 py-2 rounded-lg bg-white/10 border border-white/15 text-white">
                Share link
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="text-xs font-semibold px-3 py-2 rounded-lg bg-brand-orange text-white"
              >
                Settings
              </button>
            </div>
          </div>

          <ClaimsReviewPanel claims={claims} activity={referredActivity} onChanged={load} />

          <StagePipeline active={stage} onSelect={setStage} meta={stageMeta} />

          {stage === 'brief' && (
            <div>
              <div className="flex justify-between items-baseline mb-3">
                <h2 className="font-bold text-gray-900">Project brief — visibility control</h2>
              </div>
              <p className="text-xs text-gray-500 mb-4 leading-relaxed">
                Chunks shown on the public brief. Guests see items marked visible when status is complete.
              </p>
              {chunks.length === 0 ? (
                <p className="text-sm text-gray-500 bg-white border border-gray-200 rounded-xl p-6 text-center">
                  No brief chunks yet. Add content when publishing from Post + Commission.
                </p>
              ) : (
                chunks.map((chunk) => {
                  const docPaths = documentsChunkAttachmentPaths(
                    chunk.chunk_type,
                    chunk.attachments,
                    project?.attachments,
                  );
                  return (
                  <div key={chunk.id} className="border border-[#E0DBD0] rounded-[10px] overflow-hidden mb-3 bg-white">
                    <div className="bg-[#F0EDE5] px-4 py-2 flex justify-between text-sm font-semibold">
                      <span>{chunk.title}</span>
                      <span
                        className={
                          chunk.visible_to_guests && chunk.status === 'complete'
                            ? 'text-[0.65rem] font-semibold rounded px-1.5 py-0.5 bg-[#E5F3EC] text-[#1A6645]'
                            : 'text-[0.65rem] font-semibold rounded px-1.5 py-0.5 bg-gray-100 text-gray-500'
                        }
                      >
                        {chunk.visible_to_guests && chunk.status === 'complete' ? 'Public' : 'Hidden'}
                      </span>
                    </div>
                    <div className="px-4 py-3 text-sm text-gray-500 leading-relaxed space-y-3">
                      {chunk.body ? <p>{chunk.body}</p> : !docPaths.length ? <p>—</p> : null}
                      <BriefAttachmentsList paths={docPaths} />
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          )}

          {stage === 'expressions' && (
            <div>
              <h2 className="font-bold text-gray-900 mb-2">Expressions of interest — {guestResponses.length} received</h2>
              <p className="text-xs text-gray-500 mb-4">Initial responses from the guest brief link.</p>
              {guestResponses.length === 0 ? (
                <p className="text-sm text-gray-500 bg-white border border-dashed border-gray-200 rounded-xl p-8 text-center">
                  No expressions yet. Share your brief link to collect responses.
                </p>
              ) : (
                guestResponses.map((gr) => (
                  <div key={gr.id} className="bg-white border border-[#E0DBD0] rounded-xl p-4 mb-3">
                    <p className="font-semibold text-gray-900">
                      {gr.responder_name ?? 'Guest'}{' '}
                      {gr.responder_firm ? `· ${gr.responder_firm}` : ''}
                    </p>
                    <p className="text-xs text-gray-500">
                      {gr.responder_role ? getRoleLabel(gr.responder_role) : '—'} · {gr.responder_email}
                      {gr.referrer ? ` · Referred by ${gr.referrer.full_name}` : ''}
                    </p>
                    <p className="text-sm text-gray-600 mt-2 leading-relaxed">{gr.message}</p>
                    {gr.bid_amount != null && (
                      <p className="text-lg font-bold text-brand-orange mt-2">{formatCurrency(gr.bid_amount)}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {stage === 'qualify' && (
            <div>
              <h2 className="font-bold text-gray-900 mb-2">Qualification stage — {qualifying.length} bidders</h2>
              <p className="text-xs text-gray-500 mb-4">
                Review submissions, exchange documents, and advance qualified bidders to the shortlist.
              </p>
              {qualifying.length === 0 ? (
                <p className="text-sm text-gray-500 bg-white border border-dashed border-gray-200 rounded-xl p-8 text-center">
                  No active bidders in qualification. Expressions and member bids appear here.
                </p>
              ) : (
                qualifying.map((bid) => {
                  const name = bid.bidder?.full_name ?? 'Bidder';
                  const badge = bidStageBadge(bid.status);
                  const step = pipelineStepForBid(bid.status);
                  return (
                    <div key={bid.id} className="bg-white border border-[#E0DBD0] rounded-xl mb-4 overflow-hidden">
                      <div className="flex gap-3 p-4 border-b border-[#E0DBD0] items-start">
                        <div
                          className="w-10 h-10 rounded-lg flex items-center justify-center text-white text-sm font-bold shrink-0"
                          style={{ background: avatarColor(name) }}
                        >
                          {getInitials(name)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-gray-900">{name}</p>
                          <p className="text-xs text-gray-500">
                            {getRoleLabel(bid.bidder?.role ?? 'other')}
                            {bid.bidder?.firm_name ? ` · ${bid.bidder.firm_name}` : ''}
                            {bid.referrer ? ` · Referred by ${bid.referrer.full_name}` : ''}
                          </p>
                        </div>
                        <span className={`text-[0.7rem] font-semibold rounded-md px-2 py-1 shrink-0 ${badge.className}`}>
                          {badge.label}
                        </span>
                      </div>
                      <div className="p-4">
                        {bid.amount != null && (
                          <p className="text-xl font-bold text-brand-orange mb-2">{formatCurrency(bid.amount)}</p>
                        )}
                        <p className="text-sm text-gray-500 leading-relaxed mb-4">{bid.proposal ?? '—'}</p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="text-xs font-semibold px-3 py-2 rounded-lg bg-[#1A6645] text-white"
                            onClick={() => updateBidStatus(bid.id, 'shortlisted')}
                          >
                            ↑ Move to shortlist
                          </button>
                          <button
                            type="button"
                            className="text-xs font-semibold px-3 py-2 rounded-lg border border-[#E0DBD0] bg-[#E8EDF2] text-[#1C2B3A]"
                            onClick={() => setThreadBidId(bid.id)}
                          >
                            💬 Message
                          </button>
                          <button
                            type="button"
                            className="text-xs font-semibold px-3 py-2 rounded-lg bg-red-50 text-red-600 border border-red-200"
                            onClick={() => updateBidStatus(bid.id, 'rejected')}
                          >
                            ✕ Decline
                          </button>
                        </div>
                      </div>
                      <div className="flex gap-0.5 px-4 pb-3">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <div
                            key={n}
                            className={`flex-1 h-0.5 rounded-sm ${n <= step ? (n === step ? 'bg-brand-orange' : 'bg-[#1A6645]') : 'bg-[#E0DBD0]'}`}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })
              )}

              {threadBid && project && user && threadBid.bidder_id && (
                <div className="mt-4 bg-white border border-[#E0DBD0] rounded-xl p-4">
                  <div className="flex justify-between items-start mb-3 gap-2">
                    <div>
                      <h3 className="font-bold text-sm">Thread — {threadBid.bidder?.full_name}</h3>
                      <p className="text-xs text-gray-500 mt-0.5">Project-scoped · real-time</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Link
                        to={messagesThreadPath(
                          user.id === project.owner_id
                            ? threadBid.bidder_id
                            : project.owner_id,
                          project.id,
                        )}
                        className="text-xs text-brand-orange font-semibold hover:underline"
                      >
                        Open in Messages
                      </Link>
                      <button
                        type="button"
                        className="text-xs text-gray-500"
                        onClick={() => setThreadBidId(null)}
                      >
                        Close ✕
                      </button>
                    </div>
                  </div>
                  <MessageThread
                    userId={user.id}
                    partnerId={
                      user.id === project.owner_id ? threadBid.bidder_id : project.owner_id
                    }
                    projectId={project.id}
                    partnerName={threadBid.bidder?.full_name ?? 'Bidder'}
                    projectTitle={project.title}
                    compact
                  />
                </div>
              )}
            </div>
          )}

          {stage === 'shortlist' && (
            <div>
              <h2 className="font-bold text-gray-900 mb-2">Shortlist</h2>
              <p className="text-xs text-gray-500 mb-4">Shortlisted bidders get access to contract terms before award.</p>
              {shortlisted.length === 0 ? (
                <div className="bg-white border border-dashed border-[#E0DBD0] rounded-xl p-10 text-center text-gray-500">
                  <p className="font-semibold text-gray-700 mb-1">No bidders shortlisted yet</p>
                  <p className="text-sm">Advance bidders from the Qualification stage.</p>
                </div>
              ) : (
                shortlisted.map((bid) => (
                  <div key={bid.id} className="bg-white border border-[#E0DBD0] rounded-xl p-4 mb-3">
                    <p className="font-semibold">{bid.bidder?.full_name}</p>
                    <p className="text-sm text-gray-500">{bid.proposal}</p>
                    <button
                      type="button"
                      className="mt-3 text-xs font-semibold px-3 py-2 rounded-lg bg-brand-orange text-white"
                      onClick={() => updateBidStatus(bid.id, 'accepted')}
                    >
                      Award project
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {stage === 'award' && (
            <div>
              <h2 className="font-bold text-gray-900 mb-2">Award</h2>
              <p className="text-xs text-gray-500 mb-4">Winning bidder triggers commission payout workflow.</p>
              {awarded.length === 0 ? (
                <p className="text-sm text-gray-500 bg-white border border-dashed rounded-xl p-8 text-center">
                  No award yet. Select a bidder from the shortlist.
                </p>
              ) : (
                awarded.map((bid) => (
                  <div key={bid.id} className="bg-[#E5F3EC] border border-[#1A6645]/30 rounded-xl p-4">
                    <p className="font-semibold text-[#1A6645]">Awarded — {bid.bidder?.full_name}</p>
                    {bid.amount != null && <p className="text-lg font-bold mt-1">{formatCurrency(bid.amount)}</p>}
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <aside className="w-full lg:w-[300px] border-t lg:border-t-0 lg:border-l border-[#E0DBD0] bg-white p-4 shrink-0">
          <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-gray-400 mb-2">Current stage</p>
          <div className="bg-orange-50 border border-orange-200/50 rounded-lg px-3 py-2 text-sm font-semibold text-brand-orange mb-4">
            {stageLabel(stage)}
          </div>

          <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-gray-400 mb-2">Pipeline summary</p>
          <div className="border border-[#E0DBD0] rounded-lg overflow-hidden text-xs mb-5">
            {[
              ['Expressions received', guestResponses.length],
              ['In qualification', qualifying.length],
              ['Shortlisted', shortlisted.length],
              ['Declined', declined.length],
            ].map(([label, count], i, arr) => (
              <div
                key={String(label)}
                className={`flex justify-between px-3 py-2 ${i < arr.length - 1 ? 'border-b border-[#E0DBD0]' : ''}`}
              >
                <span className="text-gray-500">{label}</span>
                <span className="font-semibold">{count}</span>
              </div>
            ))}
          </div>

          <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-gray-400 mb-2">Participants</p>
          <div className="mb-5">
            <div className="flex items-center gap-2 py-2 border-b border-[#E0DBD0]">
              <div className="w-8 h-8 rounded-md bg-brand-orange text-white text-xs font-bold flex items-center justify-center">
                {getInitials(user?.full_name ?? 'You')}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate">{user?.full_name}</p>
                <p className="text-[0.68rem] text-gray-500">Project owner</p>
              </div>
              <span className="text-[0.65rem] font-semibold bg-green-50 text-[#1A6645] px-1.5 py-0.5 rounded">Owner</span>
            </div>
            {invites.slice(0, 4).map((inv) => (
              <div key={inv.id} className="flex items-center gap-2 py-2 border-b border-[#E0DBD0] last:border-0">
                <div className="w-8 h-8 rounded-md bg-[#1C2B3A] text-white text-xs font-bold flex items-center justify-center">
                  {(inv.email ?? '?')[0].toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate">{inv.email ?? 'Invitee'}</p>
                  <p className="text-[0.68rem] text-gray-500">{inv.role}</p>
                </div>
                <span className="text-[0.65rem] font-semibold bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded">
                  {inv.status}
                </span>
              </div>
            ))}
          </div>

          <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-gray-400 mb-2">Commission</p>
          {comm ? (
            <div className="bg-[#1C2B3A] rounded-lg p-3">
              <p className="text-[0.68rem] text-white/45">Active referral commission</p>
              <p className="text-xl font-bold text-white">{formatUsdFromCents(comm.referrer)}</p>
              <p className="text-[0.68rem] text-white/45 mt-1">On contract signing</p>
            </div>
          ) : (
            <p className="text-xs text-gray-500 border border-dashed border-[#E0DBD0] rounded-lg p-3">
              {claims.some((c) => c.status === 'paid') ? 'The referral commission on this brief is paid.' : 'No referral commission on this brief.'}
            </p>
          )}

          <div className="mt-5 pt-4 border-t border-[#E0DBD0]">
            <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-gray-400 mb-2">Quick invite</p>
            <SendInviteRow
              embedded
              compact
              contact={inviteContact}
              role={inviteRole}
              onContactChange={setInviteContact}
              onRoleChange={setInviteRole}
              onSend={handleInvite}
              sending={inviteSending}
            />
          </div>
        </aside>
      </div>

      {settingsOpen && (
        <ProjectSettingsModal
          projectId={project.id}
          visibility={project.visibility}
          hasBids={bids.length > 0}
          onClose={() => setSettingsOpen(false)}
          onSaved={(visibility) => {
            setProject({ ...project, visibility });
            setSettingsOpen(false);
          }}
        />
      )}
    </div>
  );
}
