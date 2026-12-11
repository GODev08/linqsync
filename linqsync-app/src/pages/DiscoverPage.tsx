import { useEffect, useMemo, useState } from 'react';
import { Search, SlidersHorizontal, X, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import type { ProfessionalCard, User, UserRole } from '../types/database';
import { USER_ROLES } from '../lib/constants';
import {
  DEMO_PROFESSIONALS,
  filterAndSortProfessionals,
  normalizeCardRelation,
  type DirectoryFilters,
  type DirectorySort,
  type ProfessionalDirectoryEntry,
} from '../lib/discoverDirectory';
import { ProfessionalDirectoryCard } from '../components/discover/ProfessionalDirectoryCard';
import { DiscoverCommissionsTab } from '../components/discover/DiscoverCommissionsTab';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';

type DiscoverTab = 'professionals' | 'commissions';

const DEFAULT_FILTERS: DirectoryFilters = {
  search: '',
  role: 'all',
  location: '',
  verifiedOnly: false,
  specialty: '',
};

export function DiscoverPage() {
  const { user } = useAuthStore();
  const [tab, setTab] = useState<DiscoverTab>('professionals');
  const [professionals, setProfessionals] = useState<ProfessionalDirectoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<DirectoryFilters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<DirectorySort>('name');
  const [showFilters, setShowFilters] = useState(true);

  useEffect(() => {
    const load = async () => {
      let query = supabase
        .from('users')
        .select(
          `
          id, full_name, role, specialty, firm_name, location, bio,
          avatar_url, linqsync_handle, years_experience, is_verified,
          professional_cards ( share_token, headline, specialties, services, project_types )
        `,
        )
        .eq('is_active', true)
        .order('full_name')
        .limit(250);

      if (user?.id) {
        query = query.neq('id', user.id);
      }

      const { data, error } = await query;

      if (error) {
        console.warn('[Discover] load professionals:', error.message);
        setProfessionals([]);
      } else {
        const rows = (data ?? []) as Array<
          User & { professional_cards?: ProfessionalCard | ProfessionalCard[] | null }
        >;
        setProfessionals(
          rows.map((row) => ({
            user: {
              id: row.id,
              full_name: row.full_name,
              role: row.role,
              specialty: row.specialty,
              firm_name: row.firm_name,
              location: row.location,
              bio: row.bio,
              avatar_url: row.avatar_url,
              linqsync_handle: row.linqsync_handle,
              years_experience: row.years_experience,
              is_verified: row.is_verified,
            },
            card: normalizeCardRelation(row.professional_cards),
          })),
        );
      }
      setLoading(false);
    };

    void load();
  }, [user?.id]);

  const useDemo = !loading && professionals.length === 0;
  const sourceList = useDemo ? DEMO_PROFESSIONALS : professionals;

  const filtered = useMemo(
    () => filterAndSortProfessionals(sourceList, filters, sort),
    [sourceList, filters, sort],
  );

  const hasActiveFilters =
    filters.search.trim() !== ''
    || filters.role !== 'all'
    || filters.location.trim() !== ''
    || filters.specialty.trim() !== ''
    || filters.verifiedOnly;

  const clearFilters = () => setFilters(DEFAULT_FILTERS);

  return (
    <div className="animate-fade-in max-w-6xl">
      <header className="mb-6">
        <h1 className="page-title">Discover</h1>
        <p className="page-subtitle max-w-2xl">
          Search and filter the professional directory — engineers, contractors, lenders, and more.
          Open commissions are on the second tab.
        </p>
      </header>

      <div className="flex gap-2 mb-6 border-b border-gray-200">
        <button
          type="button"
          onClick={() => setTab('professionals')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors ${
            tab === 'professionals'
              ? 'border-primary-600 text-primary-600'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          Professionals
          {!loading && (
            <span className="ml-1.5 text-xs font-normal text-gray-400">
              ({useDemo ? DEMO_PROFESSIONALS.length : professionals.length})
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setTab('commissions')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors ${
            tab === 'commissions'
              ? 'border-primary-600 text-primary-600'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          Open commissions
        </button>
      </div>

      {tab === 'professionals' && (
        <>
          <div className="card card-body shadow-sm mb-6 space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="search"
                  className="input pl-10 w-full"
                  placeholder="Search name, firm, location, specialty…"
                  value={filters.search}
                  onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
                  aria-label="Search professionals"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                className="btn-secondary shrink-0"
              >
                <SlidersHorizontal size={16} />
                {showFilters ? 'Hide filters' : 'Show filters'}
              </button>
            </div>

            {showFilters && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-gray-100">
                <div className="form-group mb-0">
                  <label className="label">Role</label>
                  <select
                    className="input"
                    value={filters.role}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, role: e.target.value as UserRole | 'all' }))
                    }
                  >
                    <option value="all">All roles</option>
                    {USER_ROLES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group mb-0">
                  <label className="label">Location contains</label>
                  <input
                    type="text"
                    className="input"
                    placeholder="e.g. Austin, UK, Singapore"
                    value={filters.location}
                    onChange={(e) => setFilters((f) => ({ ...f, location: e.target.value }))}
                  />
                </div>
                <div className="form-group mb-0">
                  <label className="label">Specialty / service</label>
                  <input
                    type="text"
                    className="input"
                    placeholder="e.g. Structural, Healthcare"
                    value={filters.specialty}
                    onChange={(e) => setFilters((f) => ({ ...f, specialty: e.target.value }))}
                  />
                </div>
                <div className="form-group mb-0">
                  <label className="label">Sort by</label>
                  <select
                    className="input"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as DirectorySort)}
                  >
                    <option value="name">Name (A–Z)</option>
                    <option value="verified">Verified first</option>
                    <option value="experience">Most experience</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 text-sm text-gray-700 sm:col-span-2 lg:col-span-4 cursor-pointer">
                  <input
                    type="checkbox"
                    className="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                    checked={filters.verifiedOnly}
                    onChange={(e) => setFilters((f) => ({ ...f, verifiedOnly: e.target.checked }))}
                  />
                  Verified professionals only
                </label>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-500 pt-1">
              <span>
                {loading ? 'Loading…' : (
                  <>
                    <strong className="text-gray-800">{filtered.length}</strong>
                    {filtered.length === 1 ? ' professional' : ' professionals'}
                    {hasActiveFilters ? ' matching filters' : ''}
                  </>
                )}
              </span>
              {hasActiveFilters && (
                <button type="button" onClick={clearFilters} className="text-primary-600 font-medium flex items-center gap-1">
                  <X size={14} /> Clear filters
                </button>
              )}
            </div>
          </div>

          {useDemo && (
            <p className="text-sm text-gray-500 mb-4 -mt-2">
              Sample directory — real members appear here once they complete profiles.
            </p>
          )}

          {loading ? (
            <div className="flex justify-center py-20">
              <Spinner />
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Users size={22} />}
              title="No professionals found"
              description={
                hasActiveFilters
                  ? 'Try broader search terms or clear filters.'
                  : 'More members will appear as they join LinqSync.'
              }
              action={
                hasActiveFilters ? (
                  <button type="button" onClick={clearFilters} className="btn-primary btn-sm">
                    Clear filters
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filtered.map((entry) => (
                <ProfessionalDirectoryCard key={entry.user.id} entry={entry} />
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'commissions' && (
        <DiscoverCommissionsTab userId={user?.id} active={tab === 'commissions'} />
      )}
    </div>
  );
}
