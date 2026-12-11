import type { ProfessionalCard, User, UserRole } from '../types/database';

export type ProfessionalDirectoryEntry = {
  user: Pick<
    User,
    | 'id'
    | 'full_name'
    | 'role'
    | 'specialty'
    | 'firm_name'
    | 'location'
    | 'bio'
    | 'avatar_url'
    | 'linqsync_handle'
    | 'years_experience'
    | 'is_verified'
  >;
  card: Pick<
    ProfessionalCard,
    'headline' | 'specialties' | 'services' | 'project_types'
  > & { share_token: string | null } | null;
  isDemo?: boolean;
};

export type DirectoryFilters = {
  search: string;
  role: UserRole | 'all';
  location: string;
  verifiedOnly: boolean;
  specialty: string;
};

export type DirectorySort = 'name' | 'verified' | 'experience';

export function normalizeCardRelation(
  raw: ProfessionalCard | ProfessionalCard[] | null | undefined,
): ProfessionalDirectoryEntry['card'] {
  if (!raw) return null;
  const row = Array.isArray(raw) ? raw[0] : raw;
  if (!row) return null;
  return {
    share_token: row.share_token,
    headline: row.headline,
    specialties: row.specialties,
    services: row.services,
    project_types: row.project_types,
  };
}

function haystack(entry: ProfessionalDirectoryEntry): string {
  const { user, card } = entry;
  return [
    user.full_name,
    user.firm_name,
    user.location,
    user.specialty,
    user.bio,
    user.linqsync_handle,
    card?.headline,
    ...(card?.specialties ?? []),
    ...(card?.services ?? []),
    ...(card?.project_types ?? []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function filterAndSortProfessionals(
  entries: ProfessionalDirectoryEntry[],
  filters: DirectoryFilters,
  sort: DirectorySort,
): ProfessionalDirectoryEntry[] {
  const q = filters.search.trim().toLowerCase();
  const loc = filters.location.trim().toLowerCase();
  const spec = filters.specialty.trim().toLowerCase();

  let list = entries.filter((entry) => {
    if (filters.role !== 'all' && entry.user.role !== filters.role) return false;
    if (filters.verifiedOnly && !entry.user.is_verified) return false;
    if (loc && !(entry.user.location ?? '').toLowerCase().includes(loc)) return false;
    if (spec) {
      const tags = [
        entry.user.specialty,
        ...(entry.card?.specialties ?? []),
        ...(entry.card?.services ?? []),
      ]
        .filter(Boolean)
        .map((s) => String(s).toLowerCase());
      if (!tags.some((t) => t.includes(spec))) return false;
    }
    if (q && !haystack(entry).includes(q)) return false;
    return true;
  });

  list = [...list].sort((a, b) => {
    if (sort === 'verified') {
      if (a.user.is_verified !== b.user.is_verified) {
        return a.user.is_verified ? -1 : 1;
      }
    }
    if (sort === 'experience') {
      const ya = a.user.years_experience ?? 0;
      const yb = b.user.years_experience ?? 0;
      if (yb !== ya) return yb - ya;
    }
    return a.user.full_name.localeCompare(b.user.full_name);
  });

  return list;
}

export const DEMO_PROFESSIONALS: ProfessionalDirectoryEntry[] = [
  {
    isDemo: true,
    user: {
      id: 'demo-james',
      full_name: 'James Donovan',
      role: 'civil_engineer',
      specialty: 'Structural Analysis',
      firm_name: 'Donovan Engineering LLC',
      location: 'Austin, TX',
      bio: 'PE with 18 years in commercial and infrastructure.',
      avatar_url: null,
      linqsync_handle: 'jdonovan',
      years_experience: 18,
      is_verified: true,
    },
    card: {
      share_token: 'demo-james',
      headline: 'High-rise & infrastructure · Texas PE',
      specialties: ['Structural Analysis', 'Seismic'],
      services: ['Peer Review', 'Feasibility'],
      project_types: ['Commercial Building', 'Infrastructure'],
    },
  },
  {
    isDemo: true,
    user: {
      id: 'demo-amanda',
      full_name: 'Amanda Reed',
      role: 'developer',
      specialty: 'Mixed-use',
      firm_name: 'Reed Development Group',
      location: 'London, UK',
      bio: null,
      avatar_url: null,
      linqsync_handle: 'areed',
      years_experience: 12,
      is_verified: true,
    },
    card: {
      share_token: null,
      headline: 'Mixed-use and retail repositioning',
      specialties: ['Entitlements', 'Capital stack'],
      services: null,
      project_types: ['Mixed-Use'],
    },
  },
  {
    isDemo: true,
    user: {
      id: 'demo-sandra',
      full_name: 'Sandra Tran',
      role: 'architect',
      specialty: 'Healthcare',
      firm_name: 'Tran Studio',
      location: 'Toronto, ON, Canada',
      bio: 'Licensed architect — clinics and medical office.',
      avatar_url: null,
      linqsync_handle: null,
      years_experience: 9,
      is_verified: false,
    },
    card: {
      share_token: 'demo-sandra',
      headline: 'Healthcare & wellness facilities',
      specialties: ['Healthcare', 'Interior Fit-out'],
      services: ['Design Development', 'CA'],
      project_types: ['Commercial Building'],
    },
  },
  {
    isDemo: true,
    user: {
      id: 'demo-marcus',
      full_name: 'Marcus Webb',
      role: 'general_contractor',
      specialty: 'Ground-up',
      firm_name: 'Webb Construction',
      location: 'Denver, CO',
      bio: null,
      avatar_url: null,
      linqsync_handle: 'mwebb',
      years_experience: 22,
      is_verified: true,
    },
    card: {
      share_token: null,
      headline: 'GC · $5M–$50M commercial',
      specialties: ['Preconstruction', 'Self-perform concrete'],
      services: null,
      project_types: ['Commercial Building', 'Industrial'],
    },
  },
  {
    isDemo: true,
    user: {
      id: 'demo-priya',
      full_name: 'Priya Nair',
      role: 'lender',
      specialty: 'Construction lending',
      firm_name: 'Summit Capital Partners',
      location: 'Singapore',
      bio: 'Regional construction and bridge lending.',
      avatar_url: null,
      linqsync_handle: 'pnair',
      years_experience: 15,
      is_verified: true,
    },
    card: {
      share_token: 'demo-priya',
      headline: 'Construction & bridge loans — APAC',
      specialties: ['Construction lending', 'Bridge'],
      services: ['Underwriting'],
      project_types: ['Land Development', 'Commercial Building'],
    },
  },
  {
    isDemo: true,
    user: {
      id: 'demo-elena',
      full_name: 'Elena Vasquez',
      role: 'real_estate_attorney',
      specialty: 'Zoning',
      firm_name: 'Vasquez Legal',
      location: 'Miami, FL',
      bio: null,
      avatar_url: null,
      linqsync_handle: null,
      years_experience: 11,
      is_verified: false,
    },
    card: {
      share_token: null,
      headline: 'Zoning, land use, and closings',
      specialties: ['Zoning', 'Closings'],
      services: null,
      project_types: null,
    },
  },
];
