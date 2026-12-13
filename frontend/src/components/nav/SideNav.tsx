import { NavLink } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useNewResearch } from '../../features/research/useNewResearch';
import StartFresh from '../StartFresh';
import { navItems, type NavItem } from './navItems';

const ROW =
  'group flex items-center gap-3 h-9 w-full shrink-0 whitespace-nowrap overflow-hidden font-label text-xs tracking-wider uppercase transition-colors duration-150 border-l-2';
const ICON = 'material-symbols-outlined text-lg shrink-0';
const ICON_BUTTON =
  'flex items-center justify-center p-1.5 text-outline hover:text-on-surface hover:bg-surface-container-high transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-primary';

/** One destination: a link, or a disabled "Phase 2" placeholder. Icon-only in the rail. */
function Row({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const pad = collapsed ? 'justify-center' : 'px-3';
  if (!item.to) {
    const name = `${item.label}, Phase 2`;
    return (
      <button
        type="button"
        disabled
        aria-label={name}
        title={collapsed ? name : undefined}
        className={`${ROW} ${pad} text-outline-variant border-transparent cursor-not-allowed`}
      >
        <span aria-hidden="true" className={`${ICON} text-outline-variant`}>
          {item.icon}
        </span>
        {!collapsed && (
          <>
            <span>{item.label}</span>
            <span className="ml-auto text-[9px] tracking-widest px-1.5 py-0.5 border border-outline-variant/30 bg-surface-container-lowest">
              Phase 2
            </span>
          </>
        )}
      </button>
    );
  }
  return (
    <NavLink
      to={item.to}
      aria-label={collapsed ? item.label : undefined}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) =>
        `${ROW} ${pad} ${
          isActive
            ? 'text-on-surface bg-surface-container-high border-primary font-bold'
            : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low border-transparent'
        }`
      }
    >
      <span aria-hidden="true" className={`${ICON} text-outline group-hover:text-primary transition-colors`}>
        {item.icon}
      </span>
      {!collapsed && <span>{item.label}</span>}
    </NavLink>
  );
}

/**
 * The app shell's only chrome on desktop (there is no top bar): brand and collapse toggle, New
 * research, the destinations, Start fresh, Settings, and the account. Collapsed, it is a 56 px
 * icon rail with the same controls, each named and with a tooltip.
 */
export default function SideNav({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { user, signOut } = useAuth();
  const newResearch = useNewResearch();
  const items = navItems();
  const settings = items.find((item) => item.to === '/app/settings')!;
  const pad = collapsed ? 'justify-center' : 'px-3';
  const toggleName = collapsed ? 'Expand sidebar' : 'Collapse sidebar';

  return (
    <aside
      aria-label="Sidebar"
      className={`hidden lg:flex flex-col shrink-0 z-40 bg-surface border-r border-outline-variant/30 transition-[width] duration-200 ease-in-out ${
        collapsed ? 'w-14' : 'w-52'
      }`}
    >
      <div className={`flex items-center h-14 shrink-0 ${collapsed ? 'justify-center' : 'justify-between pl-4 pr-2'}`}>
        {!collapsed && <span className="font-headline text-base font-bold tracking-tight text-on-surface">Vantage</span>}
        <button
          type="button"
          onClick={onToggle}
          aria-label={toggleName}
          aria-expanded={!collapsed}
          title={`${toggleName} (Ctrl+B)`}
          className={ICON_BUTTON}
        >
          {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
      </div>

      <div className="px-2 pb-3 shrink-0">
        <button
          type="button"
          onClick={newResearch}
          aria-label={collapsed ? 'New research' : undefined}
          title={collapsed ? 'New research' : undefined}
          className={`flex items-center gap-2 h-9 w-full whitespace-nowrap overflow-hidden ${pad} bg-primary text-on-primary font-label text-xs font-bold tracking-wider uppercase hover:bg-primary/90 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface`}
        >
          <span aria-hidden="true" className={ICON}>
            add
          </span>
          {!collapsed && <span>New research</span>}
        </button>
      </div>

      {/* Scrolls on short windows when open; the rail is short and must not clip its popover. */}
      <nav aria-label="Main" className={`flex flex-col flex-1 min-h-0 gap-1 px-2 ${collapsed ? '' : 'overflow-y-auto'}`}>
        {items
          .filter((item) => item !== settings)
          .map((item) => (
            <Row key={item.label} item={item} collapsed={collapsed} />
          ))}
        <div className="mt-auto flex flex-col gap-1 pt-3 pb-2 border-t border-outline-variant/20">
          <StartFresh
            layout={collapsed ? 'popover' : 'compact'}
            title={collapsed ? 'Start fresh' : undefined}
            className={`${ROW} ${pad} border-transparent text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low`}
          >
            <span aria-hidden="true" className={`${ICON} text-outline group-hover:text-primary transition-colors`}>
              restart_alt
            </span>
            {!collapsed && <span>Start fresh</span>}
          </StartFresh>
          <Row item={settings} collapsed={collapsed} />
        </div>
      </nav>

      <div className={`flex items-center gap-2 h-12 shrink-0 border-t border-outline-variant/30 ${collapsed ? 'justify-center' : 'pl-4 pr-2'}`}>
        {!collapsed && user?.email && (
          <span title={user.email} className="flex-1 min-w-0 truncate font-label text-[11px] text-on-surface-variant">
            {user.email}
          </span>
        )}
        <button type="button" onClick={() => signOut()} aria-label="Sign out" title="Sign out" className={`${ICON_BUTTON} hover:text-error`}>
          <span aria-hidden="true" className="material-symbols-outlined text-lg">
            logout
          </span>
        </button>
      </div>
    </aside>
  );
}
