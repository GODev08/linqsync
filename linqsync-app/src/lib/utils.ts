import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
}

export function formatDate(date: string | Date, options?: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...options,
  }).format(new Date(date));
}

export function formatRelativeTime(date: string | Date): string {
  const now = new Date();
  const d = new Date(date);
  const diff = now.getTime() - d.getTime();
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;
  return formatDate(date);
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export function truncate(text: string, length: number): string {
  if (text.length <= length) return text;
  return text.slice(0, length) + '…';
}

export function getInitials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((n) => n[0])
    .join('')
    .toUpperCase();
}

export function getRoleLabel(role: string): string {
  const labels: Record<string, string> = {
    civil_engineer: 'Civil Engineer',
    architect: 'Architect',
    structural_engineer: 'Structural Engineer',
    general_contractor: 'General Contractor',
    subcontractor: 'Subcontractor',
    investor: 'Investor',
    developer: 'Developer',
    lender: 'Lender',
    mortgage_broker: 'Mortgage Broker',
    real_estate_attorney: 'Real Estate Attorney',
    project_manager: 'Project Manager',
    surveyor: 'Surveyor',
    appraiser: 'Appraiser',
    home_owner: 'Home Owner',
    other: 'Other',
  };
  return labels[role] ?? role;
}

/** Display role from enum value or free text */
export function formatInvitedRole(role: string): string {
  return getRoleLabel(role) !== role ? getRoleLabel(role) : role;
}

export function getBidStatusColor(status: string): string {
  const colors: Record<string, string> = {
    submitted: 'badge-gray',
    under_review: 'badge-warning',
    shortlisted: 'badge-primary',
    accepted: 'badge-success',
    rejected: 'badge-error',
    withdrawn: 'badge-gray',
  };
  return colors[status] ?? 'badge-gray';
}

export function getInviteStatusColor(status: string): string {
  const colors: Record<string, string> = {
    pending: 'badge-warning',
    viewed: 'badge-primary',
    accepted: 'badge-success',
    declined: 'badge-error',
    expired: 'badge-gray',
  };
  return colors[status] ?? 'badge-gray';
}

export function getSubscriptionStatusColor(status: string): string {
  const colors: Record<string, string> = {
    active: 'badge-success',
    trialing: 'badge-primary',
    past_due: 'badge-warning',
    canceled: 'badge-error',
    unpaid: 'badge-error',
  };
  return colors[status] ?? 'badge-gray';
}

export function copyToClipboard(text: string): Promise<void> {
  return navigator.clipboard.writeText(text);
}

const LEGACY_MARKETING_DOMAIN = 'https://linqsync.com';
const DEFAULT_DEPLOY_URL = 'https://linqsync-nine.vercel.app';

/** Origin for shareable URLs (card, referral). Uses the current host in the browser when env is unset or still points at linqsync.com. */
export function getAppOrigin(): string {
  const fromEnv = import.meta.env.VITE_APP_URL?.trim()?.replace(/\/$/, '');

  if (typeof window !== 'undefined' && window.location?.origin) {
    if (!fromEnv || fromEnv === LEGACY_MARKETING_DOMAIN) {
      return window.location.origin;
    }
    return fromEnv;
  }

  return fromEnv || DEFAULT_DEPLOY_URL;
}

export function getReferralLink(code: string): string {
  return `${getAppOrigin()}/join?ref=${code}`;
}

export function getShareCardLink(token: string): string {
  return `${getAppOrigin()}/card/${token}`;
}
