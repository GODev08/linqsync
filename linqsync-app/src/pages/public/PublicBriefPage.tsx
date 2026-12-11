import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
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
import {
  calcCommission,
  DEFAULT_COMMISSION,
  type CommissionSplit,
} from '../../lib/commission';
import { submitGuestBriefResponse } from '../../lib/guestBrief';
import {
  BriefAttachmentsList,
  documentsChunkAttachmentPaths,
} from '../../components/brief/BriefAttachmentsList';

type Chunk = {
  id: string;
  title: string;
  body: string | null;
  chunk_type: string;
  attachments?: string[] | null;
};

type Owner = { full_name: string; role: string };

function roleTags(project: Pick<Project, 'roles_needed'>): string[] {
  if (project.roles_needed?.length) {
    return project.roles_needed.map((r) => {
      if (r === 'general_contractor') return 'GC needed';
      if (r === 'architect') return 'Architect needed';
      if (r === 'structural_engineer') return 'Structural Engineer';
      if (r === 'surveyor') return 'Surveyor';
      return getRoleLabel(r);
    });
  }
  return ['GC needed', 'Architect needed'];
}

export function PublicBriefPage() {
  const { token } = useParams<{ token: string }>();
  const [project, setProject] = useState<Project | DemoBriefMeta | null>(null);
  const [owner, setOwner] = useState<Owner | null>(null);
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [commission, setCommission] = useState<CommissionSplit>(DEFAULT_COMMISSION);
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
      setCommission(demo.commission ?? DEFAULT_COMMISSION);
      setIsDemo(true);
      setLoading(false);
      return;
    }

    const load = async () => {
      const { data: proj } = await supabase
        .from('projects')
        .select('*')
        .eq('share_token', token)
        .maybeSingle();

      const p = (proj ?? null) as Project | null;
      setProject(p);

      if (p) {
        const [{ data: ownerData }, { data: chunkData }, { data: commRow }] = await Promise.all([
          supabase.from('users').select('full_name, role').eq('id', p.owner_id).maybeSingle(),
          supabase
            .from('project_chunks')
            .select('id, title, body, chunk_type, attachments')
            .eq('project_id', p.id)
            .eq('visible_to_guests', true)
            .eq('status', 'complete')
            .order('sort_order', { ascending: true }),
          supabase
            .from('post_commissions')
            .select('total_cents, referrer_pct, upline_pct, platform_pct')
            .eq('project_id', p.id)
            .eq('is_active', true)
            .maybeSingle(),
        ]);

        setOwner((ownerData ?? null) as Owner | null);
        setChunks((chunkData ?? []) as Chunk[]);

        if (commRow) {
          const row = commRow as {
            total_cents: number;
            referrer_pct: number;
            upline_pct: number;
            platform_pct: number;
          };
          setCommission({
            totalCents: row.total_cents,
            referrerPct: Number(row.referrer_pct),
            uplinePct: Number(row.upline_pct),
            platformPct: Number(row.platform_pct),
          });
        }
      }

      setLoading(false);
    };

    load();
  }, [token]);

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
    if (!project) return undefined;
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

  const displayChunks: Chunk[] = chunks.length
    ? chunks
    : [
        {
          id: 'overview',
          title: '📋 Project overview',
          chunk_type: 'overview',
          body:
            project.description
            ?? 'Project overview shared with qualified respondents.',
        },
        {
          id: 'budget',
          title: '💰 Budget & financing',
          chunk_type: 'budget',
          body: project.budget_estimate
            ? `Total budget ${formatCurrency(project.budget_estimate)}. Details available upon request.`
            : 'Budget details shared with qualified respondents.',
        },
        {
          id: 'timeline',
          title: '📅 Timeline',
          chunk_type: 'timeline',
          body: project.bid_deadline
            ? `Bids due ${formatDate(project.bid_deadline)}.`
            : 'Timeline shared with qualified respondents.',
        },
      ];

  return (
    <div className="min-h-screen bg-linq-cream">
      <GuestBriefHeader ownerName={ownerLabel} sharePath={sharePath} />

      <main className="max-w-3xl mx-auto px-6 py-10 space-y-5">
        {isDemo && (
          <p className="text-xs text-gray-500 text-center">
            Demo brief — commission and project details match the dashboard card.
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
          <div className="px-6 pb-6">
            <CommissionBlock
              guest
              inset
              split={commission}
              subtitle={commissionSubtitle}
            />
          </div>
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
