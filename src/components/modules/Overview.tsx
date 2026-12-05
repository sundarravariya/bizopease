import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { odooCall } from '../../services/odoo';
import { useAuth } from '../../context/AuthContext';

// Today / Overview for Flipkart workspaces: one Odoo call (flipkart.overview.get) for every figure.
// Chrome stays neutral; colour sits in the data: mint dispatch, sand sales, peach claims.

interface Ov {
  days: number; from: string; to: string; orders: number; orders_prev: number; units: number; units_prev: number;
  gmv: number; gmv_prev: number; final: number; cancel: number; returns: number; return_rate: number; return_rate_prev: number;
  series: { date: string; orders: number }[]; dispatch: Record<string, number>;
  top: { sku: string; units: number; return_rate: number; margin_pct: number | null }[];
  pricing: { below_cost: number; thin: number; no_cost: number };
  claims: any; price_alerts: { new: number; flagged: number; ok: number; flipkart_changes_30d: number };
  tasks: { id: number; name: string; who: string; deadline: string }[]; unmapped: number; accounts: { id: number; name: string }[];
}

const inr = (n: number) => '₹' + Math.round(n || 0).toLocaleString('en-IN');
const num = (n: number) => Math.round(n || 0).toLocaleString('en-IN');
const delta = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 100) : null);
const fmtDay = (d: string) => new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

const card = 'rounded-[20px] p-5 flex flex-col gap-4 min-w-0';
const cardStyle = { background: 'var(--card)', border: '1px solid var(--line)' } as const;

function Change({ a, b, unit = '%', invert = false, label }: { a: number; b: number; unit?: string; invert?: boolean; label: string }) {
  const d = unit === 'pts' ? Math.round((a - b) * 10) / 10 : delta(a, b);
  if (d === null || (!b && unit !== 'pts')) return <span className="text-xs" style={{ color: 'var(--ink-3)' }}>no earlier data</span>;
  const good = invert ? d <= 0 : d >= 0;
  return <span className="text-xs" style={{ color: good ? 'var(--good)' : 'var(--bad)' }}>{d > 0 ? '+' : ''}{d}{unit === 'pts' ? ' pts' : '%'} {label}</span>;
}

export default function Overview() {
  const { user } = useAuth();
  const p = (x: string) => `/${user?.db || 'robifel'}${x}`;
  const [days, setDays] = useState(30);
  const [acc, setAcc] = useState<number | false>(false);
  const [d, setD] = useState<Ov | null>(null);
  const [err, setErr] = useState('');
  const [hover, setHover] = useState<number | null>(null);

  const load = useCallback(() => {
    setErr('');
    odooCall<Ov>('flipkart.overview', 'get', [days, acc], {}).then(setD).catch(e => setErr(e?.message || 'Could not load'));
  }, [days, acc]);
  useEffect(() => { load(); }, [load]);

  const max = useMemo(() => Math.max(1, ...(d?.series || []).map(s => s.orders)), [d]);
  const peak = useMemo(() => (d?.series || []).reduce((m, s, i, a) => (s.orders > a[m].orders ? i : m), 0), [d]);
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  const dsp = d?.dispatch || {};
  const printed = dsp['Labels printed'] || 0, ready = dsp['Ready to dispatch'] || 0, toPack = dsp['To pack'] || 0;
  const claims = d?.claims || {};
  const claimable = (claims.new?.count || 0) + (claims.draft?.count || 0);
  const claimValue = (claims.new?.value || 0) + (claims.draft?.value || 0);
  const shown = hover ?? peak;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-1">
          <h1 className="text-[34px] md:text-[44px] leading-[1.05] font-medium tracking-[-0.02em]" style={{ color: 'var(--ink)' }}>Overview</h1>
          <p className="text-sm" style={{ color: 'var(--ink-2)' }}>{today}{d ? ` · ${d.accounts.length} Flipkart account${d.accounts.length === 1 ? '' : 's'}` : ''}</p>
        </div>
        <div className="flex flex-wrap gap-2 max-w-full">
          <div role="group" aria-label="Account" className="flex max-w-full overflow-x-auto no-scrollbar rounded-[10px] p-[3px]" style={{ background: 'var(--raised)' }}>
            {[{ id: false as number | false, name: 'All' }, ...(d?.accounts || [])].map(a => (
              <button key={String(a.id)} type="button" onClick={() => setAcc(a.id)} className="no-min shrink-0 whitespace-nowrap h-8 px-3 rounded-lg text-xs font-medium transition-colors"
                style={acc === a.id ? { background: 'var(--card)', color: 'var(--ink)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' } : { color: 'var(--ink-2)' }}>{a.name}</button>
            ))}
          </div>
          <div role="group" aria-label="Period" className="flex rounded-[10px] p-[3px]" style={{ background: 'var(--raised)' }}>
            {[7, 30, 90].map(n => (
              <button key={n} type="button" onClick={() => setDays(n)} className="h-8 px-3 rounded-lg text-xs font-medium"
                style={days === n ? { background: 'var(--card)', color: 'var(--ink)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' } : { color: 'var(--ink-2)' }}>{n} days</button>
            ))}
          </div>
        </div>
      </div>

      {err && <p className="text-sm" style={{ color: 'var(--bad)' }}>{err}</p>}

      <div className="grid gap-4 grid-cols-1 md:grid-cols-2 xl:grid-cols-4">
        <section className={`${card} md:col-span-2`} style={cardStyle}>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><h2 className="text-[17px] font-medium">Orders and sales</h2>
            <span className="text-xs whitespace-nowrap" style={{ color: 'var(--ink-3)' }}>{d ? `${fmtDay(d.from)} – ${fmtDay(d.to)}` : ''}</span></div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[['Orders', num(d?.orders || 0), <Change key="o" a={d?.orders || 0} b={d?.orders_prev || 0} label="vs before" />],
              ['Units sold', num(d?.units || 0), <Change key="u" a={d?.units || 0} b={d?.units_prev || 0} label="vs before" />],
              ['Gross sales', inr(d?.gmv || 0), <Change key="g" a={d?.gmv || 0} b={d?.gmv_prev || 0} label="vs before" />],
              ['Return rate', `${d?.return_rate ?? 0}%`, <Change key="r" a={d?.return_rate || 0} b={d?.return_rate_prev || 0} unit="pts" invert label="vs before" />]].map(([k, v, c]) => (
              <div key={String(k)} className="grid gap-0.5"><span className="text-xs" style={{ color: 'var(--ink-3)' }}>{k}</span>
                <span className="text-[clamp(17px,5.2vw,24px)] font-medium tracking-[-0.01em] tabular-nums truncate">{v}</span>{c}</div>
            ))}
          </div>
          <div className="relative">
            <svg viewBox={`0 0 ${(d?.series.length || 30) * 30} 200`} preserveAspectRatio="none" className="w-full h-[200px]" role="img" aria-label="Units sold per day">
              <defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--raised)" /><line x1="0" y1="0" x2="0" y2="6" stroke="var(--ink-3)" strokeOpacity=".35" strokeWidth="2" /></pattern></defs>
              {(d?.series || []).map((s, i) => {
                const h = Math.max(2, Math.round((s.orders / max) * 180));
                return <rect key={s.date} x={i * 30 + 4} y={190 - h} width={22} height={h} rx={5} fill={i === shown ? 'var(--ink)' : 'url(#hatch)'}
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />;
              })}
            </svg>
            {d && d.series[shown] && (
              <span className="absolute top-0 text-xs px-2.5 py-1 rounded-full pointer-events-none whitespace-nowrap" style={{ left: `min(${Math.round((shown / d.series.length) * 100)}%, calc(100% - 190px))`, background: 'var(--ink)', color: 'var(--page)' }}>
                {fmtDay(d.series[shown].date)} · {d.series[shown].orders} units sold</span>
            )}
          </div>
        </section>

        <section className={card} style={cardStyle}>
          <div className="flex items-center justify-between"><h2 className="text-[17px] font-medium">Sales after returns</h2></div>
          <span className="text-[40px] leading-none font-medium tracking-[-0.03em] tabular-nums">{inr(d?.final || 0)}</span>
          <p className="text-[13px] -mt-2" style={{ color: 'var(--ink-2)' }}>What stayed sold in the last {days} days</p>
          {[['Gross sales', d?.gmv || 0, 'var(--mint)'], ['Cancelled', -(d?.cancel || 0), 'var(--sand)'], ['Returned', -(d?.returns || 0), 'var(--peach)']].map(([k, v, c]) => (
            <div key={String(k)} className="grid gap-1.5">
              <div className="flex justify-between text-[13px]"><span>{k}</span><b className="font-medium tabular-nums">{(v as number) < 0 ? '−' : ''}{inr(Math.abs(v as number))}</b></div>
              <div className="h-2 rounded" style={{ background: 'var(--raised)' }}><div className="h-2 rounded" style={{ width: `${Math.min(100, Math.abs(v as number) / Math.max(1, d?.gmv || 1) * 100)}%`, background: c as string }} /></div>
            </div>
          ))}
          <Link to={p('/flipkart/sales-dashboard')} className="mt-auto text-[13px]" style={{ color: 'var(--ink-2)' }}>Sales dashboard →</Link>
        </section>

        <section className="rounded-[20px] p-5 flex flex-col gap-3" style={{ background: '#1c1b19', color: '#f4f1e8' }}>
          <span className="self-start text-xs px-2.5 py-1 rounded-full" style={{ background: 'rgba(232,212,122,.16)', color: '#e8d47a' }}>Pricing watch</span>
          {d && d.price_alerts.flagged ? (<>
            <span className="text-[52px] leading-none font-medium tracking-[-0.03em]">{d.price_alerts.flagged}</span>
            <p className="text-[17px] leading-snug">prices Flipkart changed on its own need a look</p>
            <p className="text-[13px] leading-relaxed" style={{ color: '#b9b4a8' }}>{d.pricing.below_cost} listings settle below cost. {num(d.pricing.no_cost)} still have no cost price.</p>
            <Link to={p('/flipkart/price-watch')} className="mt-auto self-start h-9 px-3.5 rounded-[10px] grid place-items-center text-[13px] font-medium" style={{ background: '#e8d47a', color: '#1c1b19' }}>Review price changes</Link>
          </>) : (<>
            <span className="text-[52px] leading-none font-medium tracking-[-0.03em]">{d?.pricing.below_cost ?? '–'}</span>
            <p className="text-[17px] leading-snug">listings settle below what they cost you</p>
            <p className="text-[13px] leading-relaxed" style={{ color: '#b9b4a8' }}>{d?.pricing.thin ?? 0} earn under 10% after fees. {num(d?.pricing.no_cost || 0)} products have no cost price, so their margin is unknown.</p>
            <Link to={p('/flipkart/listings')} className="mt-auto self-start h-9 px-3.5 rounded-[10px] grid place-items-center text-[13px] font-medium" style={{ background: '#e8d47a', color: '#1c1b19' }}>Review prices</Link>
          </>)}
        </section>

        <section className={card} style={cardStyle}>
          <div className="flex items-center justify-between"><h2 className="text-[17px] font-medium">Dispatch, last 3 days</h2></div>
          <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2">
            {[['To pack', toPack, 'var(--raised)'], ['Labels printed', printed, 'var(--mint)'], ['Ready to dispatch', ready, 'var(--raised)']].map(([k, v, bg]) => (
              <div key={String(k)} className="rounded-xl p-3 flex items-baseline gap-2 min-[360px]:grid min-[360px]:gap-0.5" style={{ background: bg as string }}><span className="font-mono text-[24px] font-medium">{num(v as number)}</span><span className="text-xs" style={{ color: 'var(--ink-2)' }}>{k}</span></div>
            ))}
          </div>
          <Link to={p('/flipkart/labels')} className="mt-auto self-start h-9 px-3.5 rounded-[10px] grid place-items-center text-[13px] font-medium" style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>Shipping labels</Link>
        </section>

        <section className={card} style={cardStyle}>
          <div className="flex items-center justify-between"><h2 className="text-[17px] font-medium">SPF claims</h2><span className="text-xs" style={{ color: 'var(--ink-3)' }}>135-day window</span></div>
          <span className="text-[36px] leading-none font-medium tracking-[-0.02em] tabular-nums">{inr(claimValue)}</span>
          <p className="text-[13px] -mt-2" style={{ color: 'var(--ink-2)' }}>{num(claimable)} returns you can still claim on · {num(claims.due_15_days || 0)} due in 15 days</p>
          <div className="flex h-6 rounded-md overflow-hidden" aria-hidden="true">
            <span style={{ flex: Math.max(1, claimable), background: 'var(--ink)' }} />
            <span style={{ flex: Math.max(1, (claims.queued?.count || 0) + (claims.submitted?.count || 0)), background: 'var(--accent)' }} />
            <span style={{ flex: Math.max(1, claims.approved?.count || 0), background: '#9cc5a6' }} />
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: 'var(--ink-2)' }}>
            <span>{num(claimable)} to check</span><span>{num((claims.queued?.count || 0) + (claims.submitted?.count || 0))} with Flipkart</span><span>{num(claims.approved?.count || 0)} approved · {inr(claims.approved?.approved || 0)}</span>
          </div>
          <Link to={p('/flipkart/claims')} className="mt-auto self-start h-9 px-3.5 rounded-[10px] grid place-items-center text-[13px] font-medium" style={{ border: '1px solid var(--line)' }}>Scan returns</Link>
        </section>

        <section className={`${card} md:col-span-2`} style={cardStyle}>
          <div className="flex items-center justify-between"><h2 className="text-[17px] font-medium">Needs you</h2><Link to={p('/tasks')} className="text-[13px]" style={{ color: 'var(--ink-2)' }}>Tasks →</Link></div>
          <ul className="grid">
            {[
              d?.price_alerts.flagged ? { t: `${d.price_alerts.flagged} prices changed by Flipkart`, m: 'Check coupons that take your share', to: '/flipkart/price-watch', bad: true } : null,
              d?.unmapped ? { t: `${num(d.unmapped)} FSNs without a product`, m: 'Map them so stock and margins count', to: '/flipkart/unmapped-fsns' } : null,
              claims.due_15_days ? { t: `${num(claims.due_15_days)} claims due in 15 days`, m: 'Scan and photograph them', to: '/flipkart/claims', bad: true } : null,
              d?.pricing.no_cost ? { t: `Add cost prices for ${num(d.pricing.no_cost)} listings`, m: 'Margins and suggestions need them', to: '/flipkart/listings' } : null,
              ...(d?.tasks || []).map(t => ({ t: t.name, m: `${t.who || 'Unassigned'}${t.deadline ? ' · due ' + fmtDay(t.deadline.slice(0, 10)) : ''}`, to: '/tasks' })),
            ].filter(Boolean).slice(0, 7).map((x: any, i) => (
              <li key={i} style={{ borderTop: i ? '1px solid var(--line)' : 0 }}>
                <Link to={p(x.to)} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="grid gap-0.5"><span className="text-sm">{x.t}</span><span className="text-xs" style={{ color: 'var(--ink-3)' }}>{x.m}</span></span>
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: x.bad ? 'var(--bad)' : 'var(--ink-3)' }} />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className={`${card} md:col-span-2 xl:col-span-4`} style={cardStyle}>
          <div className="flex items-center justify-between"><h2 className="text-[17px] font-medium">Top SKUs</h2><Link to={p('/catalog')} className="text-[13px]" style={{ color: 'var(--ink-2)' }}>Catalog →</Link></div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-[13px]">
              <thead><tr className="text-left text-xs" style={{ color: 'var(--ink-3)' }}><th className="font-normal py-2">SKU</th><th className="font-normal text-right">Units</th><th className="font-normal text-right">Return rate</th><th className="font-normal text-right">Margin</th></tr></thead>
              <tbody>
                {(d?.top || []).map(t => (
                  <tr key={t.sku} style={{ borderTop: '1px solid var(--line)' }}>
                    <td className="py-2.5 font-mono text-xs">{t.sku}</td><td className="text-right font-mono">{num(t.units)}</td>
                    <td className="text-right font-mono">{t.return_rate}%</td>
                    <td className="text-right font-mono" style={{ color: t.margin_pct !== null && t.margin_pct < 0 ? 'var(--bad)' : undefined }}>{t.margin_pct === null || t.margin_pct === 0 ? '–' : `${t.margin_pct}%`}</td>
                  </tr>
                ))}
                {d && !d.top.length && <tr><td colSpan={4} className="py-6 text-center" style={{ color: 'var(--ink-3)' }}>No sales in this period yet</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
