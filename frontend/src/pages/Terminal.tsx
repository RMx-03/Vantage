import { useEffect, useLayoutEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useDisplayPreference } from '../lib/displayPreferences';
import { reportModesEnabled } from '../lib/flags';
import SideNav from '../components/nav/SideNav';
import BottomNav from '../components/nav/BottomNav';
import VerificationBanner from '../components/VerificationBanner';

/**
 * Blue/orange swaps the direction tokens app-wide; green/red is the stylesheet default. A layout
 * effect, so the first paint already uses the saved colours. Mounted only with the flag on.
 */
function DirectionTheme() {
  const direction = useDisplayPreference('direction');
  useLayoutEffect(() => {
    if (direction !== 'blueorange') return;
    document.documentElement.dataset.dir = direction;
    return () => {
      delete document.documentElement.dataset.dir;
    };
  }, [direction]);
  return null;
}

export default function Terminal() {
  // Open sidebar or icon rail; a stored false means the rail.
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    if (typeof window === 'undefined') return true;
    try {
      return localStorage.getItem('vantage:sidebar-open') !== 'false';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('vantage:sidebar-open', String(sidebarOpen));
    } catch {
      // ignore storage errors
    }
  }, [sidebarOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // No top bar: the sidebar (desktop) or the bottom bar (mobile) is the only chrome, so pages
  // get the full height.
  return (
    <div className="dark font-body text-on-background selection:bg-primary selection:text-on-primary h-screen overflow-hidden flex flex-col bg-[#0e0e0e]">
      {reportModesEnabled() && <DirectionTheme />}
      <div className="flex-1 flex min-h-0 relative">
        <SideNav collapsed={!sidebarOpen} onToggle={() => setSidebarOpen((prev) => !prev)} />

        {/* A report that fits the screen (data-report-fit) takes main's full height under the banner. */}
        <main className="flex-1 overflow-y-auto [scrollbar-gutter:stable] w-full has-[[data-report-fit]]:flex has-[[data-report-fit]]:flex-col">
          <VerificationBanner />
          {/* One padding wherever the research bar shows, so it never moves when a report opens. */}
          <div className="py-6 md:py-8 has-[[data-workspace-bar]]:py-4 has-[[data-report-fit]]:flex-1 has-[[data-report-fit]]:min-h-0">
            <Outlet />
          </div>
        </main>
      </div>

      <BottomNav />
    </div>
  );
}
