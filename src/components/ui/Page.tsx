import { useEffect, useRef, useState, type ElementType, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';

// The pieces every screen shares, so all screens read the same way:
//   PageHeader  area label, title, one line of context; ONE main action; everything else in a More menu
//   Segmented   tabs / filters as one scrollable segmented control (never pushes the page sideways)
//   StatCards   the 2-4 figures that matter on this screen
// Colours come from the theme variables, so light and dark both work.

export interface Action { label: string; hint?: string; icon?: ElementType; onClick: () => void; disabled?: boolean; danger?: boolean }

export function MoreMenu({ actions, label = 'More actions' }: { actions: Action[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const place = () => {
    const r = btn.current?.getBoundingClientRect(); if (!r) return;
    const width = Math.min(288, window.innerWidth - 24);
    const left = Math.max(12, Math.min(r.right - width, window.innerWidth - width - 12));
    setPos({ top: r.bottom + 8, left, width });
  };
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', off); window.addEventListener('keydown', esc);
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('mousedown', off); window.removeEventListener('keydown', esc);
      window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open]);
  if (!actions.length) return null;
  return (
    <div className="relative shrink-0" ref={ref}>
      <button ref={btn} type="button" aria-label={label} aria-expanded={open} onClick={() => { place(); setOpen(o => !o); }}
        className="w-11 h-11 rounded-xl grid place-items-center transition-colors hover:bg-[var(--raised)]"
        style={{ background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' }}>
        <MoreHorizontal size={18} strokeWidth={1.6} />
      </button>
      {open && pos && (
        <div role="menu" className="fixed z-[60] rounded-2xl p-2 grid gap-0.5"
          style={{ top: pos.top, left: pos.left, width: pos.width, background: 'var(--card)', border: '1px solid var(--line)', boxShadow: '0 12px 40px rgba(0,0,0,.18)' }}>
          {actions.map(a => (
            <button key={a.label} type="button" role="menuitem" disabled={a.disabled} onClick={() => { setOpen(false); a.onClick(); }}
              className="flex items-start gap-3 px-3 py-2.5 rounded-lg text-left hover:bg-[var(--raised)] disabled:opacity-40">
              {a.icon && <a.icon size={16} strokeWidth={1.6} className="mt-0.5 shrink-0" style={{ color: a.danger ? 'var(--bad)' : 'var(--ink-2)' }} />}
              <span className="grid gap-0.5 min-w-0 whitespace-normal">
                <span className="text-sm" style={{ color: a.danger ? 'var(--bad)' : 'var(--ink)' }}>{a.label}</span>
                {a.hint && <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{a.hint}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, primary, actions = [], children }: {
  eyebrow?: string; title: string; subtitle?: ReactNode;
  primary?: Action & { busy?: boolean }; actions?: Action[]; children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="grid gap-1 min-w-0 flex-1 basis-[280px]">
        {eyebrow && <span className="text-[13px]" style={{ color: 'var(--ink-3)' }}>{eyebrow}</span>}
        <h1 className="text-[26px] sm:text-[32px] leading-tight font-medium tracking-[-0.02em]" style={{ color: 'var(--ink)' }}>{title}</h1>
        {subtitle && <p className="text-sm" style={{ color: 'var(--ink-2)' }}>{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 max-w-full">
        {children}
        {primary && (
          <button type="button" onClick={primary.onClick} disabled={primary.disabled || primary.busy}
            className="inline-flex items-center gap-2 h-11 px-5 rounded-xl text-sm font-medium whitespace-nowrap active:scale-[0.97] transition-transform disabled:opacity-50"
            style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>
            {primary.icon && <primary.icon size={16} strokeWidth={1.6} className={primary.busy ? 'animate-spin' : ''} />}{primary.label}
          </button>
        )}
        <MoreMenu actions={actions} />
      </div>
    </header>
  );
}

export function Segmented<T extends string | number>({ options, value, onChange, label }: {
  options: { value: T; label: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void; label?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex max-w-full overflow-x-auto no-scrollbar rounded-[12px] p-[3px] gap-0.5" style={{ background: 'var(--raised)' }}>
      {options.map(o => (
        <button key={String(o.value)} type="button" role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className="no-min h-9 px-3.5 rounded-[9px] text-[13px] font-medium whitespace-nowrap transition-colors inline-flex items-center gap-1.5"
          style={value === o.value ? { background: 'var(--card)', color: 'var(--ink)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' } : { color: 'var(--ink-2)' }}>
          {o.label}{o.count !== undefined && <span className="font-mono text-[11px]" style={{ color: 'var(--ink-3)' }}>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function StatCards({ items }: { items: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'bad' | 'good' }[] }) {
  return (
    <div className={`grid gap-3 grid-cols-2 ${items.length >= 4 ? 'lg:grid-cols-4' : items.length === 3 ? 'lg:grid-cols-3' : ''}`}>
      {items.map(s => (
        <div key={s.label} className="rounded-2xl p-4 grid gap-0.5 min-w-0" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
          <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{s.label}</span>
          <span className="text-[22px] sm:text-[24px] font-medium tabular-nums tracking-[-0.01em] truncate"
            style={{ color: s.tone === 'bad' ? 'var(--bad)' : s.tone === 'good' ? 'var(--good)' : 'var(--ink)' }}>{s.value}</span>
          {s.sub && <span className="text-xs truncate" style={{ color: 'var(--ink-3)' }}>{s.sub}</span>}
        </div>
      ))}
    </div>
  );
}
