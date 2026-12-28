import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { supabase } from '../../lib/supabase';
import type { Project } from '../../types/database';
import { GuestBriefHeader } from '../../components/layout/GuestBriefHeader';
import { CommissionBlock } from '../../components/commission/CommissionBlock';
import { formatBudgetEstimate } from '../../lib/formatBudget';
import { formatCurrency, formatDate, getRoleLabel } from '../../lib/utils';
import { USER_ROLES } from '../../lib/constants';
import {
  getDemoBriefByShareToken,
  guestCommissionSubtitle,
  type DemoBriefMeta,
} from '../../lib/dashboardDemo';
import { calcCommission, type CommissionSplit } from '../../lib/commission';
import { submitGuestBriefResponse } from '../../lib/guestBrief';
import { readFunctionInvokeBody } from '../../lib/edgeFunctionInvoke';
import { BriefAttachmentsList } from '../../components/brief/BriefAttachmentsList';
import { documentsChunkAttachmentPaths } from '../../lib/projectAttachments';
import { ShareBriefButton } from '../../components/brief/ShareBriefButton';
import { parseShareTag, readShareTag, rememberShareTag } from '../../lib/shareLinks';
import { useAuthStore } from '../../store/authStore';

type Chunk = {
  id: string;
  title: string;
  body: string | null;
  chunk_type: string;
  attachments?: string[] | null;
};

type Owner = { id?: string | null; full_name: string; role: string };

/** Fields of a brief that guests may see (returned by the handle-brief-view edge function). */
type BriefProject = Pick<
  Project,
  'id' | 'title' | 'project_type' | 'location' | 'budget_estimate' | 'bid_deadline' | 'roles_needed' | 'description' | 'attachments'
>;

type BriefViewResponse = {
  project?: BriefProject;
  chunks?: Chunk[];
  owner?: { id?: string | null; name?: string | null; role?: string | null };
  commission?: { total_cents: number; referrer_pct: number; upline_pct: number; platform_pct: number } | null;
  error?: string;
};

function roleTags(project: Pick<Project, 'roles_needed'>): string[] {
  return (project.roles_needed ?? []).map((r) => {
    if (r === 'general_contractor') return 'GC needed';
    if (r === 'architect') return 'Architect needed';
    if (r === 'structural_engineer') return 'Structural Engineer';
    if (r === 'surveyor') return 'Surveyor';
    return getRoleLabel(r);
  });
}

export function PublicBriefPage() {
  const { token } = useParams<{ token: string }>();
  const [searchParams] = useSearchParams();
  const via = parseShareTag(searchParams.get('via'));
  const { user } = useAuthStore();
  const [project, setProject] = useState<BriefProject | DemoBriefMeta | null>(null);
  const [owner, setOwner] = useState<Owner | null>(null);
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [commission, setCommission] = useState<CommissionSplit | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    name: '',
    company: '',
    role: 'general_contractor',
    email: '',
    message: '',
  });

  useEffect(() => {
    if (!token) return;

    const demo = getDemoBriefByShareToken(token);
    if (demo) {
      setProject(demo);
      setOwner(demo.demoOwner ?? null);
      setChunks(
        (demo.chunks ?? []).map((c) => ({
          id: c.id,
          title: c.title,
          body: c.body,
          chunk_type: c.chunk_type,
        })),
      );
      setCommission(demo.commission ?? null);
      setIsDemo(true);
      setLoading(false);
      return;
    }

    // Guests have no access to projects/chunks/commissions/users through RLS.
    // handle-brief-view checks the share token server-side, returns only the
    // guest-visible fields and logs the view for the owner's analytics.
    if (via) rememberShareTag(token, via);
    const load = async () => {
      const { data, error } = await supabase.functions.invoke('handle-brief-view', {
        body: { token, source: 'brief', via: via ?? undefined },
      });
      const { body } = await readFunctionInvokeBody<BriefViewResponse>(data, error, 'handle-brief-view');

      if (body?.project) {
        setProject(body.project);
        setChunks(body.chunks ?? []);
        setOwner(body.owner?.name ? { id: body.owner.id, full_name: body.owner.name, role: body.owner.role ?? '' } : null);
        const c = body.commission;
        setCommission(
          c
            ? {
                totalCents: c.total_cents,
                referrerPct: Number(c.referrer_pct),
                uplinePct: Number(c.upline_pct),
                platformPct: Number(c.platform_pct),
              }
            : null,
        );
      } else {
        setProject(null);
      }

      setLoading(false);
    };

    load();
  }, [token, via]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project) return;

    if (isDemo) {
      toast.success('Demo response sent! Connect a real brief to save responses.');
      setForm({ name: '', company: '', role: 'general_contractor', email: '', message: '' });
      return;
    }

    if (!token) {
      toast.error('Invalid brief link');
      return;
    }

    setSubmitting(true);

    const result = await submitGuestBriefResponse({
      share_token: token,
      name: form.name,
      firm: form.company || undefined,
      role: form.role,
      email: form.email,
      message: form.message,
      source: 'brief_link',
      via: via ?? readShareTag(token) ?? undefined,
    });

    if (result.ok) {
      toast.success(result.message);
      setForm({ name: '', company: '', role: 'general_contractor', email: '', message: '' });
    } else {
      toast.error(result.message, { duration: 7000 });
    }
    setSubmitting(false);
  };

  const ownerLabel = owner
    ? `${owner.full_name}${owner.role ? `, ${getRoleLabel(owner.role).split(' ')[0]}` : ''}`
    : 'LinqSync member';

  const sharePath = token ? `/p/${token}` : undefined;

  const commissionSubtitle = useMemo(() => {
    if (!project || !commission) return undefined;
    const c = calcCommission(commission);
    return guestCommissionSubtitle(project, c.referrer);
  }, [project, commission]);

  if (loading) {
    return (
      <div className="min-h-screen bg-linq-cream">
        <GuestBriefHeader />
        <div className="max-w-3xl mx-auto px-6 py-20 text-center text-gray-500">Loading…</div>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="min-h-screen bg-linq-cream">
        <GuestBriefHeader />
        <div className="max-w-3xl mx-auto px-6 py-20 text-center text-gray-500">Brief not found.</div>
      </div>
    );
  }

  const tags = roleTags(project);

  // No published sections: show only what the owner actually entered.
  const fallbackChunks: Chunk[] = [];
  if (project.description) {
    fallbackChunks.push({ id: 'overview', title: '📋 Project overview', chunk_type: 'overview', body: project.description });
  }
  if (project.budget_estimate) {
    fallbackChunks.push({
      id: 'budget',
      title: '💰 Budget & financing',
      chunk_type: 'budget',
      body: `Total budget ${formatCurrency(project.budget_estimate)}.`,
    });
  }
  if (project.bid_deadline) {
    fallbackChunks.push({
      id: 'timeline',
      title: '📅 Timeline',
      chunk_type: 'timeline',
      body: `Bids due ${formatDate(project.bid_deadline)}.`,
    });
  }
  const displayChunks: Chunk[] = chunks.length ? chunks : fallbackChunks;

  return (
    <div className="min-h-screen bg-linq-cream">
      <GuestBriefHeader ownerName={ownerLabel} sharePath={sharePath} />

      <main className="max-w-3xl mx-auto px-6 py-10 space-y-5">
        {isDemo && (
          <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-center">
            Sample data — this is an example brief, not a real project. Responses are not sent.
          </p>
        )}

        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="h-1.5 w-full bg-[#e85d04] shrink-0" aria-hidden />
          <div className="px-6 pt-4 pb-5">
            <div className="text-[11px] tracking-widest text-gray-400 uppercase">{project.project_type}</div>
            <div className="text-2xl font-bold text-gray-900 mt-1">{project.title}</div>
            <div className="text-sm text-gray-500 mt-2">
              <span className="text-red-500" aria-hidden>📍 </span>
              {project.location ?? '—'}
              {' · '}
              {formatBudgetEstimate(project.budget_estimate)} Est.
              <span> · Shared by {ownerLabel}</span>
              {project.bid_deadline && (
                <span> · Bid deadline {formatDate(project.bid_deadline)}</span>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="inline-flex items-center rounded-md bg-[#e8f5ec] px-2.5 py-1 text-xs font-medium text-[#1a6b3c]">
                Accepting responses
              </span>
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center rounded-md bg-[#f0ebf5] px-2.5 py-1 text-xs font-medium text-[#5b3d7a]"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
          {commission && (
            <div className="px-6 pb-6">
              <CommissionBlock
                guest
                inset
                split={commission}
                subtitle={commissionSubtitle}
              />
              {user && token && !isDemo && owner?.id !== user.id && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-gray-500">Know someone right for this project?</p>
                  <ShareBriefButton projectId={project.id} shareToken={token} className="btn-primary btn-sm">
                    Copy my referral link
                  </ShareBriefButton>
                </div>
              )}
            </div>
          )}
        </div>

        {displayChunks.map((chunk) => {
          const docPaths = documentsChunkAttachmentPaths(
            chunk.chunk_type,
            chunk.attachments,
            project.attachments,
          );
          return (
          <div key={chunk.id} className="card overflow-hidden shadow-sm">
            <div className="px-6 py-4 bg-linq-cream border-b border-gray-200 text-sm font-semibold text-gray-800">
              {chunk.title}
            </div>
            <div className="px-6 py-4 text-sm text-gray-600 leading-relaxed bg-white whitespace-pre-wrap space-y-4">
              {chunk.body ? <p>{chunk.body}</p> : !docPaths.length ? <p>—</p> : null}
              <BriefAttachmentsList paths={docPaths} />
            </div>
          </div>
          );
        })}

        {(project.attachments?.length ?? 0) > 0
          && !displayChunks.some((c) => c.chunk_type === 'documents') && (
          <div className="card overflow-hidden shadow-sm">
            <div className="px-6 py-4 bg-linq-cream border-b border-gray-200 text-sm font-semibold text-gray-800">
              Documents &amp; drawings
            </div>
            <div className="px-6 py-4 bg-white">
              <BriefAttachmentsList paths={project.attachments!} />
            </div>
          </div>
        )}

        <div className="card overflow-hidden shadow-sm">
          <div className="px-6 py-4 border-b border-gray-200 bg-white">
            <h2 className="text-lg font-bold text-gray-900">Respond to this brief</h2>
            <p className="text-xs text-gray-500 mt-1">
              No LinqSync account needed. Fill in your details — your response goes directly to the owner.
            </p>
          </div>
          <form onSubmit={handleSubmit} className="px-6 py-5 bg-white">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                className="input bg-linq-cream"
                placeholder="Name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
              <input
                className="input bg-linq-cream"
                placeholder="Company / firm"
                value={form.company}
                onChange={(e) => setForm({ ...form, company: e.target.value })}
              />
              <select
                className="input bg-linq-cream"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              >
                {USER_ROLES.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
              <input
                type="email"
                className="input bg-linq-cream"
                placeholder="Email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
              />
              <textarea
                className="input bg-linq-cream sm:col-span-2 min-h-[120px]"
                placeholder="Tell them why you're a fit…"
                value={form.message}
                onChange={(e) => setForm({ ...form, message: e.target.value })}
                required
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="btn w-full mt-4 bg-brand-orange hover:bg-brand-orange-dark text-white font-bold py-3"
            >
              {submitting ? 'Sending…' : 'Send response ↗'}
            </button>
          </form>
        </div>

        <div className="card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-linq-cream border border-gray-200">
          <p className="text-sm text-gray-600">
            <span className="mr-1">⚡</span>
            This brief was shared via LinqSync. Post your own projects, set commissions, and grow your network — try it free.
          </p>
          <Link to="/signup" className="btn bg-brand-orange hover:bg-brand-orange-dark text-white btn-sm shrink-0 font-semibold">
            Try free ↗
          </Link>
        </div>
      </main>
    </div>
  );
}
