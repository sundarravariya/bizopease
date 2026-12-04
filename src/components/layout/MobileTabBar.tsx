import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { LayoutDashboard, ScanLine, ShieldCheck, PackageSearch, ListChecks, MoreHorizontal, X, Sun, Moon, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useNav } from './nav';

// Phone navigation: Today, Scan, Claims, Packing and More (every other screen, grouped by area).
// Light and dark follow the theme; the active tab is the one butter pill.

export default function MobileTabBar() {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { areas, prefix } = useNav();
  const { pathname } = useLocation();
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [pathname]);

  const tabs = [
    user?.is_admin ? { to: prefix('/dashboard'), label: 'Today', icon: LayoutDashboard } : { to: prefix('/tasks'), label: 'Tasks', icon: ListChecks },
    { to: prefix('/flipkart/scan'), label: 'Scan', icon: ScanLine },
    { to: prefix('/flipkart/claims'), label: 'Claims', icon: ShieldCheck },
    { to: prefix('/flipkart/consignments'), label: 'Packing', icon: PackageSearch },
  ];

  return (
    <>
      <nav aria-label="Quick navigation" className="lg:hidden fixed inset-x-0 bottom-0 z-40 grid grid-cols-5"
        style={{ background: 'var(--header-bg)', WebkitBackdropFilter: 'blur(16px)', backdropFilter: 'blur(16px)', borderTop: '1px solid var(--line)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
        {tabs.map(({ to, label, icon: Icon }) => (
          <NavLink key={label} to={to} className="flex flex-col items-center gap-1 pt-2 pb-2 text-[11px] font-medium" style={{ color: 'var(--ink-2)' }}>
            {({ isActive }) => (
              <>
                <span className="w-[52px] h-[30px] rounded-full grid place-items-center transition-colors" style={isActive ? { background: 'var(--accent)', color: 'var(--accent-ink)' } : {}}>
                  <Icon size={20} strokeWidth={1.6} />
                </span>
                <span style={isActive ? { color: 'var(--ink)' } : {}}>{label}</span>
              </>
            )}
          </NavLink>
        ))}
        <button type="button" onClick={() => setMore(true)} className="flex flex-col items-center gap-1 pt-2 pb-2 text-[11px] font-medium" style={{ color: 'var(--ink-2)' }}>
          <span className="w-[52px] h-[30px] rounded-full grid place-items-center"><MoreHorizontal size={20} strokeWidth={1.6} /></span>More
        </button>
      </nav>

      {more && (
        <div className="lg:hidden fixed inset-0 z-[70] flex flex-col" style={{ background: 'var(--page)' }} role="dialog" aria-label="All screens">
          <div className="flex items-center justify-between px-4 h-14" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
            <h2 className="text-[22px] font-semibold" style={{ color: 'var(--ink)' }}>All screens</h2>
            <button type="button" aria-label="Close" onClick={() => setMore(false)} className="w-10 h-10 rounded-full grid place-items-center" style={{ background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' }}><X size={18} /></button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 pb-8 grid content-start gap-5">
            {areas.filter(a => a.sections.length).map(a => (
              <section key={a.id} className="grid gap-1.5">
                <h3 className="px-1 text-[13px]" style={{ color: 'var(--ink-3)' }}>{a.label}</h3>
                <ul className="rounded-2xl overflow-hidden" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
                  {a.sections.flatMap(s => s.items).map((it, i) => (
                    <li key={it.id} style={{ borderTop: i ? '1px solid var(--line)' : 0 }}>
                      <NavLink to={it.path} className="flex items-center gap-3 min-h-[52px] px-4 text-[15px]" style={{ color: 'var(--ink)' }}>
                        <it.icon size={18} strokeWidth={1.6} style={{ color: 'var(--ink-2)' }} />{it.label}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <ul className="rounded-2xl overflow-hidden" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
              <li><button type="button" onClick={toggleTheme} className="w-full flex items-center gap-3 min-h-[52px] px-4 text-[15px] text-left" style={{ color: 'var(--ink)' }}>
                {isDark ? <Sun size={18} strokeWidth={1.6} /> : <Moon size={18} strokeWidth={1.6} />}{isDark ? 'Light theme' : 'Dark theme'}</button></li>
              <li style={{ borderTop: '1px solid var(--line)' }}><button type="button" onClick={() => logout()} className="w-full flex items-center gap-3 min-h-[52px] px-4 text-[15px] text-left" style={{ color: 'var(--bad)' }}>
                <LogOut size={18} strokeWidth={1.6} />Sign out · {user?.name}</button></li>
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
