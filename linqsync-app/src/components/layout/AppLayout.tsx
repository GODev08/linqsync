import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { AppTopBar } from './AppTopBar';

export function AppLayout() {
  const location = useLocation();
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.body.style.overflow = navOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [navOpen]);

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden bg-linq-cream">
      <AppTopBar
        variant="app"
        showMenuButton
        onMenuClick={() => setNavOpen(true)}
      />

      <div className="flex flex-1 min-h-0">
        <Sidebar mobileOpen={navOpen} onClose={() => setNavOpen(false)} />
        <main className="flex-1 min-w-0 overflow-y-auto p-4 md:p-6">
          <div className="max-w-7xl mx-auto w-full">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
