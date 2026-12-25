import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { useDisplayPreference } from '../lib/displayPreferences';
import { reportModesEnabled } from '../lib/flags';
import { historyIndex } from '../lib/historyIndex';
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

/** `main` scrolls, not the window: a page opens at its top, and Back or Forward where it was left. */
function useMainScroll() {
  const main = useRef<HTMLElement>(null);
  const { key, pathname } = useLocation();
  const navigationType = useNavigationType();
  const positions = useRef(new Map<string, number>());
  const shown = useRef({ key, pathname });
  useLayoutEffect(() => {
    const el = main.current;
    if (!el || shown.current.key === key) return;
    const samePage = shown.current.pathname === pathname;
    shown.current = { key, pathname };
    if (samePage) positions.current.set(key, el.scrollTop);
    else el.scrollTop = navigationType === 'POP' ? (positions.current.get(key) ?? 0) : 0;
  }, [key, pathname, navigationType]);
  const save = () => positions.current.set(shown.current.key, main.current?.scrollTop ?? 0);
  // On a click too, before it can navigate: the browser reports a scroll a moment after it happens.
  return { ref: main, onScroll: save, onClickCapture: save };
}

export default function Terminal() {
  const mainScroll = useMainScroll();
  // A page's Back button never goes further back than this.
  const [enteredAt] = useState(historyIndex);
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

        {/* A report that fits the screen (data-report-fit), the research home and the Workbench list
            (data-home-fit) take main's full height under the banner; a window too short for lists scrolls. */}
        <main
          {...mainScroll}
          className="flex-1 overflow-y-auto [scrollbar-gutter:stable] w-full has-[[data-report-fit]]:flex has-[[data-report-fit]]:flex-col has-[[data-home-fit]]:flex has-[[data-home-fit]]:flex-col"
        >
          <VerificationBanner />
          {/* One padding for every page, so the path at its top never moves. */}
          <div className="py-4 has-[[data-report-fit]]:flex-1 has-[[data-report-fit]]:min-h-0 has-[[data-home-fit]]:flex-1 has-[[data-home-fit]]:min-h-[36rem]">
            <Outlet context={enteredAt} />
          </div>
        </main>
      </div>

      <BottomNav />
    </div>
  );
}
