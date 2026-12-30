import { useMemo } from 'react';
import { NavLink } from 'react-router-dom';
import { LogOut, X } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { useUnreadBriefNotificationCount } from '../../hooks/useBriefNotifications';
import { useUnreadMessageCount } from '../../hooks/useConversations';
import { useOpenInviteCount } from '../../hooks/useOpenInviteCount';
import { getInitials, getRoleLabel } from '../../lib/utils';

type NavItem = {
  to: string;
  icon: string;
  label: string;
  badge?: string;
  badgeStyle?: string;
};

const WORKSPACE_STATIC: NavItem[] = [
  { to: '/portfolio', icon: '📁', label: 'Portfolio' },
  { to: '/projects/new', icon: '💵', label: 'Post + Commission', badge: 'New', badgeStyle: 'badge-success' },
  { to: '/invites', icon: '✉️', label: 'Invites' },
  { to: '/bids', icon: '💼', label: 'Bids' },
];

const NETWORK_ITEMS_BASE: NavItem[] = [
  { to: '/discover', icon: '🔍', label: 'Discover' },
  { to: '/messages', icon: '💬', label: 'Messages' },
  { to: '/earnings', icon: '📊', label: 'Earnings' },
];

const ACCOUNT_ITEMS: NavItem[] = [
  { to: '/card', icon: '🌐', label: 'My Card' },
  { to: '/billing', icon: '💳', label: 'Billing' },
];

function SidebarLink({
  to,
  icon,
  label,
  badge,
  badgeStyle,
  onNavigate,
}: NavItem & { onNavigate?: () => void }) {
  return (
    <NavLink
      to={to}
      onClick={onNavigate}
      className={({ isActive }) => (isActive ? 'sidebar-link-active' : 'sidebar-link-inactive')}
    >
      <span className="text-base w-5 text-center leading-none" aria-hidden>{icon}</span>
      <span className="flex-1">{label}</span>
      {badge && (
        <span
          className={
            badgeStyle
            ?? 'min-w-[22px] h-[22px] px-1.5 inline-flex items-center justify-center rounded-full bg-brand-orange text-white text-[11px] font-bold'
          }
        >
          {badge}
        </span>
      )}
    </NavLink>
  );
}

type Props = {
  mobileOpen?: boolean;
  onClose?: () => void;
};

export function Sidebar({ mobileOpen = false, onClose }: Props) {
  const { user, signOut } = useAuthStore();
  const unreadMessages = useUnreadMessageCount(user?.id);
  const unreadBriefs = useUnreadBriefNotificationCount(user?.id);
  const openInvites = useOpenInviteCount(user?.id);

  const networkItems = useMemo<NavItem[]>(
    () =>
      NETWORK_ITEMS_BASE.map((item) =>
        item.to === '/messages' && unreadMessages > 0
          ? {
              ...item,
              badge: unreadMessages > 9 ? '9+' : String(unreadMessages),
            }
          : item,
      ),
    [unreadMessages],
  );

  const workspaceItems = useMemo<NavItem[]>(
    () => [
      {
        to: '/dashboard',
        icon: '📐',
        label: 'Project Briefs',
        ...(unreadBriefs > 0
          ? { badge: unreadBriefs > 9 ? '9+' : String(unreadBriefs) }
          : {}),
      },
      ...WORKSPACE_STATIC.map((item) =>
        item.to === '/invites' && openInvites > 0
          ? { ...item, badge: openInvites > 9 ? '9+' : String(openInvites) }
          : item,
      ),
    ],
    [unreadBriefs, openInvites],
  );

  const handleNavigate = () => onClose?.();

  const handleSignOut = () => {
    onClose?.();
    void signOut();
  };

  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close menu"
          className="lg:hidden fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px]"
          onClick={onClose}
        />
      )}

      <aside
        className={[
          'fixed lg:static inset-y-0 left-0 z-50 lg:z-auto',
          'w-[min(18rem,88vw)] lg:w-64 shrink-0 h-full',
          'bg-white border-r border-gray-200 flex flex-col overflow-y-auto',
          'transition-transform duration-200 ease-out lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
        ].join(' ')}
      >
        <div className="lg:hidden flex items-center justify-between px-4 py-3 border-b border-gray-100">
          <span className="text-sm font-semibold text-gray-900">Menu</span>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-gray-500 hover:bg-gray-100"
            aria-label="Close menu"
          >
            <X size={20} />
          </button>
        </div>

        {user && (
          <div className="p-4">
            <div className="rounded-xl bg-[#1c2838] text-white p-4 shadow-sm">
              <div className="flex items-start gap-3">
                <div
                  className="w-11 h-11 rounded-md bg-brand-orange flex items-center justify-center text-white text-sm font-bold shrink-0"
                  aria-hidden
                >
                  {getInitials(user.full_name)}
                </div>
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="text-sm font-bold truncate leading-tight">{user.full_name}</p>
                  <p className="text-xs text-slate-400 truncate mt-0.5">{getRoleLabel(user.role)}</p>
                </div>
              </div>
              <NavLink
                to="/card"
                onClick={handleNavigate}
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-orange hover:bg-brand-orange-dark text-white text-sm font-semibold py-2.5 transition-colors"
              >
                ⚡ Share My Card
              </NavLink>
            </div>
          </div>
        )}

        <nav className="flex-1 px-3 py-2 overflow-y-auto">
          <div className="px-3 mb-2 text-[11px] font-semibold tracking-widest text-gray-400 uppercase">
            Workspace
          </div>
          <div className="space-y-0.5 mb-5">
            {workspaceItems.map((i) => (
              <SidebarLink key={i.to} {...i} onNavigate={handleNavigate} />
            ))}
          </div>

          <div className="px-3 mb-2 text-[11px] font-semibold tracking-widest text-gray-400 uppercase">
            Network
          </div>
          <div className="space-y-0.5 mb-5">
            {networkItems.map((i) => (
              <SidebarLink key={i.to} {...i} onNavigate={handleNavigate} />
            ))}
          </div>

          <div className="px-3 mb-2 text-[11px] font-semibold tracking-widest text-gray-400 uppercase">
            Account
          </div>
          <div className="space-y-0.5">
            {ACCOUNT_ITEMS.map((i) => (
              <SidebarLink key={i.to} {...i} onNavigate={handleNavigate} />
            ))}
          </div>
        </nav>

        <div className="px-3 py-4 border-t border-gray-100">
          <button type="button" onClick={handleSignOut} className="w-full sidebar-link-inactive text-gray-500">
            <LogOut size={18} />
            Sign out
          </button>
        </div>
      </aside>
    </>
  );
}
