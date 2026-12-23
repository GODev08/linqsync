import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import type { Project, User } from '../../types/database';
import { getRoleLabel } from '../../lib/utils';
import { DEMO_DISCOVER_BRIEFS, type DiscoverBriefItem } from '../../lib/discoverDemo';
import { DiscoverBriefCard } from '../brief/DiscoverBriefCard';
import { Spinner } from '../ui/Spinner';

type ProjectRow = Project & {
  owner?: Pick<User, 'full_name' | 'role'> | null;
};

type CommissionRow = {
  project_id: string;
  total_cents: number;
  trigger_event: string;
  is_active: boolean;
};

const TRIGGER_LABELS: Record<string, string> = {
  contract_signing: 'On contract signing',
  project_completion: 'On project completion',
  first_payment: 'On first invoice',
  loan_closing: 'On loan closing',
  custom_milestone: 'On custom milestone',
};

function commissionLabelForProject(project: Project): string {
  const role = project.roles_needed?.[0];
  if (role === 'architect') return 'Architect referral commission';
  if (role === 'lender' || role === 'mortgage_broker') return 'Lender referral commission';
  if (role === 'general_contractor') return 'GC referral commission';
  return 'Referral commission';
}

function mapProjectToDiscoverItem(
  project: ProjectRow,
  commission: CommissionRow | undefined,
  colorIndex: number,
): DiscoverBriefItem | null {
  if (!commission?.is_active) return null;

  return {
    id: project.id,
    title: project.title,
    location: project.location,
    share_token: project.share_token,
    ownerName: project.owner?.full_name ?? 'Project owner',
    ownerRole: project.owner?.role ? getRoleLabel(project.owner.role) : 'Member',
    commissionLabel: commissionLabelForProject(project),
    commissionCents: commission.total_cents,
    triggerLabel: TRIGGER_LABELS[commission.trigger_event] ?? 'On contract signing',
    colorIndex,
  };
}

type Props = {
  userId?: string;
  active: boolean;
};

export function DiscoverCommissionsTab({ userId, active }: Props) {
  const [items, setItems] = useState<DiscoverBriefItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!active) return;

    let cancelled = false;
    setLoading(true);

    const load = async () => {
      let query = supabase
        .from('projects')
        .select('*, owner:public_profiles!projects_owner_id_fkey(full_name, role)')
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(50);

      if (userId) {
        query = query.neq('owner_id', userId);
      }

      const { data: projectData } = await query;
      const projects = (projectData ?? []) as ProjectRow[];
      const projectIds = projects.map((p) => p.id);

      let commissions: CommissionRow[] = [];
      if (projectIds.length > 0) {
        const { data: commData } = await supabase
          .from('post_commissions')
          .select('project_id, total_cents, trigger_event, is_active')
          .in('project_id', projectIds)
          .eq('is_active', true);

        commissions = (commData ?? []) as CommissionRow[];
      }

      const commByProject = Object.fromEntries(commissions.map((c) => [c.project_id, c]));
      const mapped = projects
        .map((p, i) => mapProjectToDiscoverItem(p, commByProject[p.id], i % 4))
        .filter((x): x is DiscoverBriefItem => x != null);

      if (!cancelled) {
        setItems(mapped);
        setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [userId, active]);

  const useDemo = !loading && items.length === 0;
  const displayItems = useMemo(() => (useDemo ? DEMO_DISCOVER_BRIEFS : items), [useDemo, items]);

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }

  return (
    <>
      {useDemo && (
        <p className="text-sm text-gray-500 mb-5">
          Sample opportunities —{' '}
          <Link to="/projects/new" className="text-brand-orange font-medium hover:underline">
            post a brief with commission
          </Link>{' '}
          to appear here.
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {displayItems.map((item) => (
          <DiscoverBriefCard key={item.id} item={item} />
        ))}
      </div>
    </>
  );
}
