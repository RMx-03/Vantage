import { NavLink } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Logo, LogoMark } from '../ui';
import { SETTINGS, navItems, type NavItem } from './navItems';

const ICON_BUTTON =
  'flex items-center justify-center p-1.5 text-outline hover:text-on-surface hover:bg-surface-container-high transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-primary';

/** One destination, icon-only in the rail. */
function Row({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  return (
    <NavLink
      to={item.to}
      aria-label={collapsed ? item.label : undefined}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) =>
        `group flex items-center gap-3 h-9 w-full shrink-0 whitespace-nowrap overflow-hidden font-label text-xs tracking-wider uppercase transition-colors duration-150 border-l-2 ${
          collapsed ? 'justify-center' : 'px-3'
        } ${
          isActive
            ? 'text-on-surface bg-surface-container-high border-primary font-bold'
            : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low border-transparent'
        }`
      }
    >
      <span aria-hidden="true" className="material-symbols-outlined text-lg shrink-0 text-outline group-hover:text-primary transition-colors">
        {item.icon}
      </span>
      {!collapsed && <span>{item.label}</span>}
    </NavLink>
  );
}

/**
 * The app shell's only chrome on desktop (there is no top bar): brand and collapse toggle, the
 * destinations, and the account. Collapsed, it is a 56 px icon rail with the same controls, each
 * named and with a tooltip.
 */
export default function SideNav({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { user, signOut } = useAuth();
  const toggleName = collapsed ? 'Expand sidebar' : 'Collapse sidebar';

  return (
    <aside
      aria-label="Sidebar"
      className={`hidden lg:flex flex-col shrink-0 z-40 bg-surface border-r border-outline-variant/30 transition-[width] duration-200 ease-in-out ${
        collapsed ? 'w-14' : 'w-52'
      }`}
    >
      <div className={`flex items-center shrink-0 ${collapsed ? 'flex-col gap-2 pt-4 pb-2' : 'h-14 justify-between pl-4 pr-2'}`}>
        {collapsed ? <LogoMark className="h-4 text-on-surface" /> : <Logo className="text-base text-on-surface" />}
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

      <nav aria-label="Main" className="flex flex-col flex-1 min-h-0 gap-1 px-2 overflow-y-auto">
        {navItems()
          .filter((item) => item !== SETTINGS)
          .map((item) => (
            <Row key={item.label} item={item} collapsed={collapsed} />
          ))}
        <div className="mt-auto pt-3 pb-2 border-t border-outline-variant/20">
          <Row item={SETTINGS} collapsed={collapsed} />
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
