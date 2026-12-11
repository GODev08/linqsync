import { Link, NavLink } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { LinqLogo } from '../brand/LinqLogo';
import { useNavbarAuth } from '../../hooks/useNavbarAuth';

const NAV = [
  { to: '/', label: 'Home', end: true },
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/discover', label: 'Discover' },
  { to: '/pricing', label: 'Pricing' },
] as const;

type ActivePage = 'home' | 'dashboard' | 'discover' | 'pricing';

type Props = {
  activePage?: ActivePage;
  shareTo?: string;
  /** Logged-in shell: hamburger opens sidebar; marketing nav hidden */
  variant?: 'marketing' | 'app';
  showMenuButton?: boolean;
  onMenuClick?: () => void;
};

function navClass(active: boolean) {
  return [
    'px-3 lg:px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap',
    active
      ? 'text-white bg-slate-700'
      : 'text-slate-400 hover:text-slate-200',
  ].join(' ');
}

function isForcedActive(activePage: ActivePage | undefined, label: string) {
  if (!activePage) return false;
  const map: Record<ActivePage, string> = {
    home: 'Home',
    dashboard: 'Dashboard',
    discover: 'Discover',
    pricing: 'Pricing',
  };
  return map[activePage] === label;
}

export function AppTopBar({
  activePage,
  shareTo = '/card',
  variant = 'marketing',
  showMenuButton = false,
  onMenuClick,
}: Props) {
  const isApp = variant === 'app';
  const navbarAuth = useNavbarAuth();
  const showShareCard = navbarAuth === 'signed-in';

  return (
    <header className="relative z-50 w-full bg-[#1c2838] border-b border-slate-800/90 h-14 md:h-[60px] shrink-0">
      <div className="h-full px-3 sm:px-6 lg:px-8 flex items-center gap-2 sm:gap-3">
        {showMenuButton && (
          <button
            type="button"
            onClick={onMenuClick}
            className="lg:hidden p-2 -ml-1 rounded-lg text-slate-300 hover:text-white hover:bg-slate-700/60 shrink-0"
            aria-label="Open menu"
          >
            <Menu size={22} />
          </button>
        )}

        <div className={`flex items-center min-w-0 ${isApp ? 'flex-1 lg:flex-none' : 'flex-1'}`}>
          <LinqLogo variant="navbar" linkTo={isApp ? '/dashboard' : '/'} />
        </div>

        {!isApp && (
          <nav
            className="hidden md:flex items-center gap-0.5 shrink-0 overflow-x-auto max-w-[50vw] lg:max-w-none"
            aria-label="Main"
          >
            {NAV.map((item) => {
              const forced = isForcedActive(activePage, item.label);

              if (activePage && forced) {
                return (
                  <span key={item.to} className={navClass(true)}>
                    {item.label}
                  </span>
                );
              }

              if (activePage && !forced) {
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={'end' in item ? item.end : undefined}
                    className={({ isActive }) => navClass(isActive)}
                  >
                    {item.label}
                  </NavLink>
                );
              }

              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={'end' in item ? item.end : undefined}
                  className={({ isActive }) => navClass(isActive)}
                >
                  {item.label}
                </NavLink>
              );
            })}
          </nav>
        )}

        <div className={`flex items-center justify-end min-w-0 ${isApp ? 'shrink-0' : 'flex-1'}`}>
          <Link
            to={showShareCard ? shareTo : '/login'}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-orange hover:bg-brand-orange-dark text-white text-xs sm:text-sm font-semibold px-3 sm:px-4 py-2 sm:py-2.5 whitespace-nowrap transition-colors"
          >
            {showShareCard ? '⚡ Share My Card' : 'Login'}
          </Link>
        </div>
      </div>
    </header>
  );
}
