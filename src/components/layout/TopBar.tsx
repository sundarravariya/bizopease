import { useEffect, useRef, useState } from 'react';
import ScanButton from '../ui/ScanButton';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Search, Sun, Moon, LogOut, UserCheck, ChevronDown, X, CornerDownLeft } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { companyName } from '../../config/brand';
import { useNav, hereIn, type NavArea } from './nav';

// Desktop: logo, workspace, one pill per area (each opens its menu), search, theme, profile.
// Phone: workspace, search and profile only; the areas live in the bottom bar's "More".

const CODE = /^(FMP[A-Z]\d{8,12}|OD\d{15,21}|[A-Z]{2,5}\d{8,16}|\d{10,20})$/i;

export function Mark() {
  return (
    <span className="w-7 h-7 rounded-lg grid place-items-center" style={{ background: 'var(--ink)' }} aria-hidden="true">
      <svg width="15" height="15" viewBox="0 0 16 16"><path d="M3 4h10M3 8h7M3 12h4" stroke="#e8d47a" strokeWidth="2" strokeLinecap="round" /></svg>
    </span>
  );
}

export default function TopBar() {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { areas, all, prefix } = useNav();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState<string | null>(null);
  const [me, setMe] = useState(false);
  const [search, setSearch] = useState(false);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setOpen(null); setMe(false); setSearch(false); }, [pathname]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch(true); }
      if (e.key === 'Escape') { setOpen(null); setMe(false); setSearch(false); }
    };
    const click = (e: MouseEvent) => { if (barRef.current && !barRef.current.contains(e.target as Node)) { setOpen(null); setMe(false); } };
    window.addEventListener('keydown', key); window.addEventListener('mousedown', click);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('mousedown', click); };
  }, []);
  useEffect(() => { if (search) { setQ(''); setSel(0); setTimeout(() => inputRef.current?.focus(), 30); } }, [search]);

  const areaActive = (a: NavArea) => a.path ? pathname.startsWith(a.path) : a.sections.some(s => s.items.some(i => pathname.startsWith(i.path)));
  const here = hereIn(all, pathname);
  const term = q.trim().toLowerCase();
  const looksLikeCode = CODE.test(q.trim());
  const results = [
    ...(looksLikeCode ? [{ id: '__code', label: `Look up ${q.trim()}`, area: 'Scan & See', path: prefix(`/flipkart/scan?code=${encodeURIComponent(q.trim())}`) }] : []),
    ...all.filter(i => !term || i.label.toLowerCase().includes(term) || i.area.toLowerCase().includes(term)).slice(0, 12),
  ];
  const go = (path: string) => { setSearch(false); navigate(path); };
  const initial = (user?.name || '?').charAt(0).toUpperCase();

  return (
    <>
      <header ref={barRef} className="sticky top-0 z-40" style={{ background: 'var(--header-bg)', borderBottom: '1px solid var(--line)', WebkitBackdropFilter: 'blur(12px)', backdropFilter: 'blur(12px)' }}>
        <div className="mx-auto max-w-[1600px] h-14 px-4 lg:px-6 flex items-center gap-3" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
          <NavLink to={prefix("/dashboard")} className="flex items-center gap-2 shrink-0 min-h-[40px]" aria-label="Home">
            <Mark />
            <span className="hidden sm:block text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>{companyName(user?.company_name)}</span>
          </NavLink>

          <nav aria-label="Main" className="hidden lg:flex items-center gap-1 ml-3 relative">
            {areas.map(a => {
              const active = areaActive(a);
              const cls = `h-9 px-2.5 xl:px-3.5 rounded-[10px] text-[13px] font-medium inline-flex items-center gap-1 transition-colors`;
              const style = active ? { background: 'var(--primary-bg)', color: 'var(--primary-ink)' } : { color: 'var(--ink)' };
              if (a.path) return <NavLink key={a.id} to={a.path} className={`${cls} hover:bg-[var(--raised)]`} style={style}>{a.label}</NavLink>;
              return (
                <div key={a.id} className="relative">
                  <button type="button" aria-expanded={open === a.id} onClick={() => setOpen(o => o === a.id ? null : a.id)}
                    className={`${cls} ${active ? '' : 'hover:bg-[var(--raised)]'}`} style={style}>
                    {a.label}<ChevronDown size={14} strokeWidth={1.6} className={`transition-transform ${open === a.id ? 'rotate-180' : ''}`} />
                  </button>
                  {open === a.id && (
                    <div className="absolute left-0 top-11 z-50 rounded-2xl p-3 grid gap-4" role="menu"
                      style={{ background: 'var(--card)', border: '1px solid var(--line)', boxShadow: '0 12px 40px rgba(0,0,0,.12)', width: a.sections.length > 2 ? 720 : a.sections.length === 2 ? 520 : 280,
                        gridTemplateColumns: `repeat(${Math.min(3, a.sections.length)}, minmax(0, 1fr))` }}>
                      {a.sections.map((s, i) => (
                        <div key={i} className="grid content-start gap-0.5">
                          {s.label && <span className="px-2 pb-1 text-xs" style={{ color: 'var(--ink-3)' }}>{s.label}</span>}
                          {s.items.map(it => (
                            <NavLink key={it.id} to={it.path} role="menuitem"
                              aria-current={here === it.path ? 'page' : undefined}
                              className={`flex items-start gap-2.5 px-2 py-2 rounded-lg text-[13px] transition-colors hover:bg-[var(--raised)] ${here === it.path ? 'bg-[var(--raised)] font-medium' : ''}`}
                              style={{ color: 'var(--ink)' }}>
                              <it.icon size={16} strokeWidth={1.6} className="mt-px shrink-0" style={{ color: 'var(--ink-2)' }} />
                              <span className="grid gap-0.5"><span>{it.label}</span>{it.hint && <span className="text-xs leading-snug" style={{ color: 'var(--ink-3)' }}>{it.hint}</span>}</span>
                            </NavLink>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={() => setSearch(true)} aria-label="Search"
              className="h-9 xl:w-64 px-3 rounded-full inline-flex items-center gap-2 text-[13px] whitespace-nowrap transition-colors hover:bg-[var(--raised)]"
              style={{ border: '1px solid var(--line)', background: 'var(--card)', color: 'var(--ink-3)' }}>
              <Search size={16} strokeWidth={1.6} /><span className="hidden xl:inline flex-1 text-left">AWB, order or screen</span>
              <kbd className="hidden xl:inline text-[11px] px-1.5 rounded" style={{ border: '1px solid var(--line)' }}>Ctrl K</kbd>
            </button>
            <button type="button" onClick={toggleTheme} aria-label={isDark ? 'Light theme' : 'Dark theme'}
              className="w-9 h-9 rounded-full grid place-items-center transition-colors hover:bg-[var(--raised)]" style={{ border: '1px solid var(--line)', background: 'var(--card)', color: 'var(--ink)' }}>
              {isDark ? <Sun size={16} strokeWidth={1.6} /> : <Moon size={16} strokeWidth={1.6} />}
            </button>
            <div className="relative">
              <button type="button" onClick={() => setMe(v => !v)} aria-label="Account" aria-expanded={me}
                className="w-9 h-9 rounded-full grid place-items-center text-[13px] font-semibold" style={{ background: 'var(--accent)', color: 'var(--accent-ink)' }}>{initial}</button>
              {me && (
                <div className="absolute right-0 top-11 z-50 w-60 rounded-2xl p-2 grid gap-0.5" role="menu" style={{ background: 'var(--card)', border: '1px solid var(--line)', boxShadow: '0 12px 40px rgba(0,0,0,.12)' }}>
                  <div className="px-3 py-2"><div className="text-sm font-medium" style={{ color: 'var(--ink)' }}>{user?.name}</div><div className="text-xs" style={{ color: 'var(--ink-3)' }}>{user?.is_admin ? 'Owner' : 'Staff'} · {user?.db}</div></div>
                  <NavLink to={prefix('/settings/profile')} className="flex items-center gap-2 px-3 py-2 rounded-lg text-[13px] hover:bg-[var(--raised)]" style={{ color: 'var(--ink)' }}><UserCheck size={15} strokeWidth={1.6} />My profile</NavLink>
                  <button type="button" onClick={() => logout()} className="flex items-center gap-2 px-3 py-2 rounded-lg text-[13px] text-left hover:bg-[var(--raised)]" style={{ color: 'var(--bad)' }}><LogOut size={15} strokeWidth={1.6} />Sign out</button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {search && (
        <div className="fixed inset-0 z-[80] grid place-items-start justify-center pt-[12vh] px-4" style={{ background: 'rgba(0,0,0,.35)' }} onMouseDown={() => setSearch(false)}>
          <div className="w-full max-w-[560px] rounded-2xl overflow-hidden" style={{ background: 'var(--card)', border: '1px solid var(--line)', boxShadow: '0 24px 60px rgba(0,0,0,.25)' }} onMouseDown={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 px-4 h-14" style={{ borderBottom: '1px solid var(--line)' }}>
              <Search size={18} strokeWidth={1.6} style={{ color: 'var(--ink-3)' }} />
              <input ref={inputRef} value={q} onChange={e => { setQ(e.target.value); setSel(0); }} placeholder="AWB, order ID or a screen"
                onKeyDown={e => {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, results.length - 1)); }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)); }
                  if (e.key === 'Enter' && results[sel]) go(results[sel].path);
                }}
                className="flex-1 bg-transparent outline-none text-[15px]" style={{ color: 'var(--ink)' }} />
              <ScanButton onScan={v => go(`/flipkart/scan?code=${encodeURIComponent(v)}`)} label="Scan an AWB" />
              <button type="button" aria-label="Close search" onClick={() => setSearch(false)} style={{ color: 'var(--ink-3)' }}><X size={18} /></button>
            </div>
            <ul className="max-h-[50vh] overflow-y-auto p-2">
              {results.length === 0 && <li className="px-3 py-6 text-center text-sm" style={{ color: 'var(--ink-3)' }}>Nothing matches</li>}
              {results.map((r, i) => (
                <li key={r.id + i}>
                  <button type="button" onClick={() => go(r.path)} onMouseEnter={() => setSel(i)}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-left text-sm" style={{ background: i === sel ? 'var(--raised)' : 'transparent', color: 'var(--ink)' }}>
                    <span className={r.id === '__code' ? 'font-mono' : ''}>{r.label}</span>
                    <span className="flex items-center gap-2 text-xs" style={{ color: 'var(--ink-3)' }}>{r.area}{i === sel && <CornerDownLeft size={13} />}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
