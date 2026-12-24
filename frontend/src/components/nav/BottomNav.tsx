import { NavLink } from 'react-router-dom';
import { navItems } from './navItems';

export default function BottomNav() {
  return (
    <nav aria-label="Main" className="lg:hidden w-full z-50 flex justify-around items-center h-16 bg-surface border-t border-outline-variant/30 shrink-0">
      {navItems().map((item) => (
        <NavLink
          key={item.label}
          to={item.to}
          className={({ isActive }) =>
            `flex flex-col items-center justify-center p-2 flex-1 h-full transition-colors ${
              isActive ? 'text-on-surface bg-surface-container-high' : 'text-outline hover:bg-surface-container-low'
            }`
          }
        >
          <span aria-hidden="true" className="material-symbols-outlined">
            {item.icon}
          </span>
          <span className="font-label text-[10px] uppercase tracking-widest mt-1">{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
