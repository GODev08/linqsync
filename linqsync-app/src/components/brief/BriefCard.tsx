import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import type { DashboardBrief } from '../../lib/dashboardDemo';
import { commissionSubtitleForBrief } from '../../lib/dashboardDemo';
import { formatDate, getRoleLabel } from '../../lib/utils';
import { formatBudgetEstimate } from '../../lib/formatBudget';
import { CommissionBlock } from '../commission/CommissionBlock';

type Props = {
  project: DashboardBrief;
};

function roleTags(project: DashboardBrief): string[] {
  return (project.roles_needed ?? []).map((r) => {
    if (r === 'general_contractor') return 'GC needed';
    if (r === 'architect') return 'Architect needed';
    if (r === 'structural_engineer') return 'Structural Engineer';
    if (r === 'surveyor') return 'Surveyor';
    return getRoleLabel(r);
  });
}

function commissionSubtitle(project: DashboardBrief): string {
  return commissionSubtitleForBrief(project);
}

export function BriefCard({ project }: Props) {
  const navigate = useNavigate();
  const tags = roleTags(project);
  // Only a commission that actually exists on the brief is shown.
  const commission = project.commission;
  const roomUrl = `/projects/${project.id}`;

  const openCollaborationRoom = () => {
    if (project.isDemo) {
      toast.error(
        'Sample brief only — run sql/dev/seed_demo_projects.sql in the Supabase SQL Editor, then refresh the dashboard.',
      );
      return;
    }
    navigate(roomUrl);
  };

  const copyShareLink = () => {
    if (!project.share_token || project.isDemo) {
      toast.error('Publish this brief to get a share link');
      return;
    }
    const url = `${window.location.origin}/brief/${project.share_token}`;
    void navigator.clipboard.writeText(url);
    toast.success('Link copied');
  };

  return (
    <article className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
      {/* Orange accent bar — follows card top radius */}
      <div className="h-1.5 w-full bg-[#e85d04] shrink-0" aria-hidden />

      {/* Section 1 — project info */}
      <div className="px-6 pt-4 pb-5">
        <p className="text-[11px] font-medium tracking-[0.14em] text-gray-400 uppercase">
          {project.project_type}
        </p>
        <h3 className="text-[1.35rem] md:text-2xl font-bold text-gray-900 mt-1 leading-tight">
          {project.isDemo ? (
            <span>{project.title}</span>
          ) : (
            <Link to={roomUrl} className="hover:text-brand-orange transition-colors">
              {project.title}
            </Link>
          )}
        </h3>
        <p className="text-sm text-gray-500 mt-2">
          <span className="text-red-500" aria-hidden>
            📍{' '}
          </span>
          {project.location ?? '—'}
          {' · '}
          {formatBudgetEstimate(project.budget_estimate)} Est.
          {project.bid_deadline && (
            <>
              {' · '}
              Bid deadline {formatDate(project.bid_deadline)}
            </>
          )}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {project.isDemo && (
            <span className="inline-flex items-center rounded-md bg-amber-50 border border-amber-200 px-2.5 py-1 text-xs font-semibold text-amber-800">
              Sample
            </span>
          )}
          <span className="inline-flex items-center rounded-md bg-[#e8f5ec] px-2.5 py-1 text-xs font-medium text-[#1a6b3c]">
            Accepting responses
          </span>
          {project.open_to_linqsync_partnership && (
            <span className="inline-flex items-center rounded-md bg-[#fff4e6] border border-[#f5c78a] px-2.5 py-1 text-xs font-semibold text-[#c2410c]">
              LinqSync partnership
            </span>
          )}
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

      {/* Section 2 — inset commission banner (only when the brief has one) */}
      {commission && (
        <div className="px-6 pb-5">
          <CommissionBlock
            inset
            split={commission}
            subtitle={commissionSubtitle(project)}
          />
        </div>
      )}

      {/* Section 3 — actions */}
      <div className="border-t border-gray-200">
        <div className="px-5 pt-4 pb-5 flex items-stretch gap-2.5">
          {project.isDemo ? (
            <button
              type="button"
              onClick={openCollaborationRoom}
              className="inline-flex min-w-0 flex-[1_1_88%] items-center justify-center gap-1.5 rounded-lg bg-[#ea580c] hover:bg-[#dc4f09] text-white text-sm font-semibold py-3 px-4 transition-colors"
            >
              Open collaboration room
              <span className="text-base leading-none" aria-hidden>
                →
              </span>
            </button>
          ) : (
            <Link
              to={roomUrl}
              className="inline-flex min-w-0 flex-[1_1_88%] items-center justify-center gap-1.5 rounded-lg bg-[#ea580c] hover:bg-[#dc4f09] text-white text-sm font-semibold py-3 px-4 transition-colors"
            >
              Open collaboration room
              <span className="text-base leading-none" aria-hidden>
                →
              </span>
            </Link>
          )}
          <button
            type="button"
            onClick={copyShareLink}
            className="inline-flex shrink-0 items-center justify-center rounded-lg border border-gray-200/80 bg-[#f3f0ea] px-5 py-3 text-sm font-medium text-gray-700 hover:bg-[#ebe6dc] transition-colors whitespace-nowrap"
          >
            Share link
          </button>
        </div>
      </div>
    </article>
  );
}
