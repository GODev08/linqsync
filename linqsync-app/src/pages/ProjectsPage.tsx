import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, FolderKanban, Calendar, DollarSign, Eye } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import type { Project } from '../types/database';
import { formatCurrency, formatDate } from '../lib/utils';
import { EmptyState } from '../components/ui/EmptyState';
import { Spinner } from '../components/ui/Spinner';
import { PROJECT_STATUS_LABELS } from '../lib/constants';

const statusColors: Record<string, string> = {
  draft: 'badge-gray',
  active: 'badge-success',
  bidding_closed: 'badge-warning',
  in_progress: 'badge-primary',
  completed: 'badge-success',
  archived: 'badge-gray',
};

export function ProjectsPage() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('all');

  useEffect(() => {
    if (!user) return;
    supabase
      .from('projects')
      .select('*')
      .eq('owner_id', user.id)
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        setProjects(data ?? []);
        setLoading(false);
      });
  }, [user]);

  const filtered = filter === 'all' ? projects : projects.filter((p) => p.status === filter);

  const filterTabs = [
    { value: 'all', label: 'All' },
    { value: 'draft', label: 'Draft' },
    { value: 'active', label: 'Active' },
    { value: 'in_progress', label: 'In Progress' },
    { value: 'completed', label: 'Completed' },
  ];

  return (
    <div className="animate-fade-in">
      <div className="page-header flex items-center justify-between">
        <div>
          <h1 className="page-title">Projects</h1>
          <p className="page-subtitle">Manage your posted projects and track progress.</p>
        </div>
        <button
          onClick={() => navigate('/projects/new')}
          className="btn-primary"
        >
          <Plus size={16} /> New Project
        </button>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1 bg-gray-100 rounded-lg p-1 w-fit mb-6">
        {filterTabs.map((t) => (
          <button
            key={t.value}
            onClick={() => setFilter(t.value)}
            className={`px-4 py-1.5 text-sm font-medium rounded-md transition-all ${filter === t.value ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Spinner /></div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<FolderKanban size={24} />}
          title="No projects yet"
          description="Post your first project to invite professionals, collect bids, and manage your team."
          action={<Link to="/projects/new" className="btn-primary btn-sm">Post a project</Link>}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((p) => (
            <Link key={p.id} to={`/projects/${p.id}`} className="card hover:shadow-md transition-shadow">
              <div className="card-body">
                <div className="flex items-start justify-between mb-3">
                  <span className={`badge ${statusColors[p.status]}`}>
                    {PROJECT_STATUS_LABELS[p.status]}
                  </span>
                  <span className="text-xs text-gray-400">{formatDate(p.created_at)}</span>
                </div>
                <h3 className="font-semibold text-gray-900 mb-1 line-clamp-2">{p.title}</h3>
                <p className="text-sm text-gray-500 mb-3">{p.project_type}</p>
                {p.description && (
                  <p className="text-sm text-gray-600 line-clamp-2 mb-3">{p.description}</p>
                )}
                <div className="flex items-center gap-4 text-xs text-gray-500 pt-3 border-t border-gray-100">
                  {p.budget_estimate && (
                    <span className="flex items-center gap-1">
                      <DollarSign size={12} /> {formatCurrency(p.budget_estimate)}
                    </span>
                  )}
                  {p.bid_deadline && (
                    <span className="flex items-center gap-1">
                      <Calendar size={12} /> {formatDate(p.bid_deadline)}
                    </span>
                  )}
                  <span className="flex items-center gap-1">
                    <Eye size={12} /> {p.visibility.replace('_', ' ')}
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
