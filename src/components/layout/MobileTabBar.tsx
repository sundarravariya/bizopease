import { NavLink } from 'react-router-dom';
import { ScanLine, ShieldCheck, PackageSearch, ListChecks, Menu } from 'lucide-react';

// Phone navigation: a frosted tab bar for the four things done on the floor, plus the full menu.
// Hidden on large screens (the sidebar is always visible there).
const TABS = [
  { to: '/flipkart/scan', label: 'Scan', icon: ScanLine },
  { to: '/flipkart/claims', label: 'Claims', icon: ShieldCheck },
  { to: '/flipkart/consignments', label: 'Packing', icon: PackageSearch },
  { to: '/tasks', label: 'Tasks', icon: ListChecks },
];

export default function MobileTabBar({ onMenu }: { onMenu: () => void }) {
  return (
    <nav aria-label="Quick navigation"
      className="lg:hidden fixed inset-x-3 z-40 glass rounded-2xl flex items-stretch justify-around px-1"
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 10px)' }}>
      {TABS.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to}
          className={({ isActive }) => `flex-1 min-w-0 flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition-colors active:scale-[0.96] ${isActive ? 'text-[var(--accent-text)]' : 'opacity-70'}`}>
          <Icon size={20} strokeWidth={1.6} />
          <span>{label}</span>
        </NavLink>
      ))}
      <button type="button" onClick={onMenu} className="flex-1 min-w-0 flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium opacity-70 active:scale-[0.96]">
        <Menu size={20} strokeWidth={1.6} />
        <span>Menu</span>
      </button>
    </nav>
  );
}
