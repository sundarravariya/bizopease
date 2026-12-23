import { useEffect, useState } from 'react';
import { odooCall } from '../../services/odoo';

// The product's Meesho category and attributes. Lists only offer what Meesho accepts; nothing else can be saved.

interface Field { id: string; label: string; help: string; required: boolean; kind: string; long: boolean; options: string[]; value: string; state: string; why: string }
interface Details { source?: [string, string][]; category: number; path: string[]; categories: [number, string][]; fields: Field[] }
const box = { background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' } as const;
const input = 'w-full min-w-0 h-11 px-3 rounded-xl text-sm';
const call = <T,>(m: string, a: unknown[]) => odooCall<T>('mp.meesho', m, a, {});

// Brands and phone models run into thousands: type to search Meesho's list, then choose.
function LongList({ field, category, value, onPick }: { field: Field; category: number; value: string; onPick: (v: string) => void }) {
  const [q, setQ] = useState<string | null>(null);
  const [hits, setHits] = useState<string[] | null>(null);
  useEffect(() => {
    if (!q || q.trim().length < 2) { setHits(null); return; }
    let on = true;
    const t = setTimeout(() => call<string[]>('options', [category, field.id, q]).then(r => on && setHits(r)).catch(() => on && setHits([])), 250);
    return () => { on = false; clearTimeout(t); };
  }, [q, category, field.id]);
  return <div className="grid gap-1.5">
    <input value={q ?? value} placeholder="Type to search the list" aria-label={field.label} onFocus={() => setQ('')} onBlur={() => setTimeout(() => setQ(null), 150)} onChange={e => setQ(e.target.value)} className={input} style={box} />
    {q !== null && hits && <ul className="rounded-xl overflow-y-auto max-h-48" style={box}>{hits.map(h => <li key={h}><button type="button" onMouseDown={e => e.preventDefault()} onClick={e => { onPick(h); setQ(null); (e.currentTarget.closest('div')?.querySelector('input') as HTMLInputElement | null)?.blur(); }} className="w-full text-left px-3 h-10 text-sm">{h}</button></li>)}
      {!hits.length && <li className="px-3 py-2.5 text-[13px]" style={{ color: 'var(--ink-3)' }}>Not in Meesho’s list</li>}</ul>}
  </div>;
}

export default function MeeshoFields({ listingId, onSaved }: { listingId: number; onSaved: (row: any, moved?: boolean) => void }) {
  const [d, setD] = useState<Details | null>(null);
  const [v, setV] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [spread, setSpread] = useState(0);
  useEffect(() => { let on = true; call<Details>('details', [listingId]).then(r => on && setD(r)).catch(e => on && setError(e?.message || 'Could not load the attributes')); return () => { on = false; }; }, [listingId]);
  if (!d) return <p className="text-sm" role={error ? 'alert' : 'status'} style={{ color: error ? 'var(--bad)' : 'var(--ink-3)' }}>{error || 'Loading attributes'}</p>;

  const run = async (fn: () => Promise<any>, moved?: boolean) => {
    setBusy(true); setError(''); setSpread(0);
    try { const row = await fn(); setSpread(row?.spread || 0); if (!moved) { setD(await call<Details>('details', [listingId])); setV({}); } onSaved(row, moved); } catch (e: any) { setError(e?.message || 'Not saved'); }
    setBusy(false);
  };
  const checks = d.fields.filter(f => f.state === 'check' && !(f.id in v));
  return (
    <div className="grid gap-4 pt-2">
      <label className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>Meesho category
        <select value={d.category || ''} disabled={busy} onChange={e => run(() => call('set_category', [listingId, Number(e.target.value)]), true)} className={input} style={box}>{!d.category && <option value="">Choose</option>}{d.categories.map(([i, l]) => <option key={i} value={i}>{l}</option>)}</select>
        <span>Changing it lets AI choose the attributes again.</span></label>
      {!!d.fields.length && <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">{d.fields.map(f => {
        const value = v[f.id] ?? f.value, set = (x: string) => setV({ ...v, [f.id]: x }), said = !(f.id in v);
        return (
          <div key={f.id} className="grid gap-1 text-xs min-w-0 content-start" style={{ color: 'var(--ink-3)' }}>
            <span title={f.help || undefined}>{f.label}{f.required && ' *'}</span>
            {f.kind === 'DROPDOWN' ? f.long ? <LongList field={f} category={d.category} value={value} onPick={set} />
              : <select aria-label={f.label} value={value} onChange={e => set(e.target.value)} className={input} style={box}><option value="">Not chosen</option>{f.options.map(o => <option key={o}>{o}</option>)}</select>
              : <input aria-label={f.label} value={value} inputMode={f.kind === 'NUMBER' ? 'decimal' : 'text'} onChange={e => set(e.target.value)} className={input} style={box} />}
            {said && f.state === 'check' && <span className="flex items-center gap-2" style={{ color: 'var(--warn)' }}><span className="flex-1">{f.why || 'Please check'}</span><button type="button" onClick={() => set(f.value)} className="h-8 px-2 underline underline-offset-4" style={{ color: 'var(--ink)' }} aria-label={`${f.label} is right`}>Right</button></span>}
            {said && f.state === 'ai' && <span>{f.why || 'Chosen by AI'}</span>}
            {said && !f.value && f.required && <span style={{ color: 'var(--bad)' }}>Meesho requires this</span>}
          </div>);
      })}</div>}
      {!!d.source?.length && <details className="rounded-xl" style={box}><summary className="px-3 py-2.5 text-[13px] cursor-pointer">What Flipkart has for this product</summary>
        <dl className="grid sm:grid-cols-2 gap-x-4 gap-y-2 px-3 pb-3 text-[13px]">{d.source.map(([k, x]) => <div key={k} className="min-w-0"><dt className="text-xs" style={{ color: 'var(--ink-3)' }}>{k}</dt><dd className="break-words">{x}</dd></div>)}</dl></details>}
      {error && <p role="alert" className="text-sm" style={{ color: 'var(--bad)' }}>{error}</p>}
      {!!d.fields.length && <div className="flex flex-wrap items-center gap-3"><button type="button" disabled={busy || !Object.keys(v).length} onClick={() => run(() => call('set_fields', [listingId, v]))} className="h-10 px-4 rounded-xl text-[13px] font-medium disabled:opacity-50" style={box}>{busy ? 'Saving' : 'Save attributes'}</button>
        {!!spread && <span role="status" className="text-xs" style={{ color: 'var(--good)' }}>Also used for {spread} similar {spread === 1 ? 'product' : 'products'} in review</span>}
        {!!checks.length && <span className="text-xs" style={{ color: 'var(--warn)' }}>{checks.length} to check</span>}</div>}
    </div>);
}
