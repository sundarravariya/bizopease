import { useCallback, useEffect, useRef, useState } from 'react';
import { odooCall } from '../../../services/odoo';

// How we write our own listings, per category: counted once over our 100 best sellers and 40 newest listings.
// Flipkart Sync has saved their details; nothing is read from other sellers.

interface Study { id: number; phrase: string; state: 'reading' | 'done' | 'failed'; error: string; total: number; read: number; checked_on: string }
interface Summary {
  top: number; new: number; read: number; length: number; with_count: number; with_size: number; price: number[]; over_keywords?: number; under_keywords?: number;
  words: { text: string; share: number }[]; fresh: { text: string; share: number; before: number }[];
  fields: { label: string; share: number; new_share: number | null; values: { text: string; share: number }[] }[];
  examples: { title: string; price: number; sold: number; fsn: string; sku: string }[];
}
interface Report extends Study { format: string; summary: Partial<Summary> }

const card = { background: 'var(--card)', border: '1px solid var(--line)' } as const;
const press = 'active:scale-[0.97] transition-transform duration-100 motion-reduce:transition-none motion-reduce:active:scale-100';
const inr = (n: number) => '₹' + Math.round(n || 0).toLocaleString('en-IN');
const call = <T,>(method: string, args: unknown[] = []) => odooCall<T>('mp.top.study', method, args, {});
const when = (s: string) => new Date(s.replace(' ', 'T') + 'Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const say = (s: Study) => s.state === 'done' ? `${s.total} listings, ${when(s.checked_on)}` : `Details of ${s.read} of ${s.total}`;

export default function OurListings() {
  const [list, setList] = useState<Study[] | null>(null);
  const [open, setOpen] = useState(0);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const want = useRef(0);

  const show = useCallback(async (id: number) => {
    want.current = id; setOpen(id);
    try { const r = await call<Report>('report', [id]); if (want.current === id) setReport(r); }
    catch (e: any) { if (want.current === id) setError(e?.message || 'Could not load'); }
  }, []);
  const load = useCallback(async () => {
    try {
      const b = await call<{ studies: Study[] }>('board');
      setList(b.studies); setError('');
      const id = want.current || b.studies.find(s => s.total)?.id || 0;
      if (id) show(id);
    } catch (e: any) { setList(l => l || []); setError(e?.message || 'Could not load'); }
  }, [show]);
  useEffect(() => { want.current = 0; load(); return () => { want.current = -1; }; }, [load]);
  const run = async (method: string, args: unknown[]) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await call(method, args); await load(); } catch (e: any) { setError(e?.message || 'Could not count the listings'); }
    setBusy(false);
  };

  const d = report && report.id === open ? report.summary : null;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] max-w-[70ch]" style={{ color: 'var(--ink-2)' }}>Titles are counted once from your best sellers and newest listings, details from a few best sellers. AI uses this as a preference and writes fresh wording for each product.</p>
        {list && (list.length ? !!open && <button type="button" disabled={busy} onClick={() => run('ask', [list.find(s => s.id === open)?.phrase, true])} className={`h-10 px-4 rounded-xl text-[13px] disabled:opacity-40 ${press}`} style={card}>{busy ? 'Counting' : 'Count this one again'}</button>
          : <button type="button" disabled={busy} onClick={() => run('study_all', [])} className={`h-11 px-4 rounded-xl text-sm font-medium disabled:opacity-40 ${press}`} style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>{busy ? 'Counting' : 'Study my listings'}</button>)}
      </div>
      {error && <p role="alert" className="rounded-2xl p-4 text-sm" style={{ ...card, color: 'var(--bad)' }}>{error}</p>}

      {!list ? <p role="status" className="text-sm" style={{ color: 'var(--ink-3)' }}>Loading</p> : !!list.length && (
        <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)] items-start">
          <ul className="rounded-[20px] overflow-hidden" style={card}>
            {list.map((s, i) => <li key={s.id} style={{ borderTop: i ? '1px solid var(--line)' : 0 }}>
              <button type="button" aria-current={open === s.id || undefined} onClick={() => { setReport(null); show(s.id); }} className="w-full text-left px-4 py-3 grid gap-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ink)]" style={{ background: open === s.id ? 'var(--raised)' : undefined }}>
                <span className="text-sm font-medium">{s.phrase}</span><span className="text-xs tabular-nums" style={{ color: s.state === 'failed' ? 'var(--bad)' : 'var(--ink-3)' }}>{say(s)}</span></button></li>)}
          </ul>
          {open && !report ? <p role="status" className="text-sm p-4" style={{ color: 'var(--ink-3)' }}>Loading</p>
            : d?.top ? <Result r={report!} d={d as Summary} /> : report && <p className="rounded-[20px] p-8 text-center text-sm" style={{ ...card, color: 'var(--ink-3)' }}>Nothing counted yet.</p>}
        </div>)}
    </div>
  );
}

function Result({ r, d }: { r: Report; d: Summary }) {
  return (
    <div className="grid gap-4 min-w-0">
      <section className="rounded-[20px] p-4 sm:p-5 grid gap-4" style={card}>
        <div className="grid gap-1"><h2 className="text-sm font-medium">Titles</h2>
          {r.format && <div><p className="text-xs" style={{ color: 'var(--ink-3)' }}>Preferred order</p><p className="text-base break-words">{r.format}</p></div>}
          <p className="text-[13px]" style={{ color: 'var(--ink-2)' }}>About {d.length} characters without the brand. {d.with_count}% name a count and {d.with_size}% a size.{d.price.length ? ` Half of them sell for ${inr(d.price[0])} to ${inr(d.price[2])}.` : ''}</p>
          {!!d.over_keywords && <p className="text-[13px]" style={{ color: 'var(--warn)' }}>{d.over_keywords}% have more than 5 search keywords. Flipkart counts only the first 5.</p>}
          {!!d.under_keywords && <p className="text-[13px]" style={{ color: 'var(--warn)' }}>{d.under_keywords}% have fewer than 5 search keywords.</p>}</div>
        <ul className="grid sm:grid-cols-2 gap-x-8 gap-y-2 text-[13px]" aria-label="Words in the titles">
          {d.words.slice(0, 16).map(w => <li key={w.text} className="grid grid-cols-[minmax(0,1fr)_72px_36px] items-center gap-3"><span className="break-words">{w.text}</span>
            <span className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--raised)' }} aria-hidden><span className="block h-full rounded-full" style={{ width: `${w.share}%`, background: 'var(--ink-2)' }} /></span>
            <span className="text-right tabular-nums" style={{ color: 'var(--ink-3)' }}>{w.share}%</span></li>)}
        </ul>
        {!!d.fresh.length && <p className="text-[13px]" style={{ color: 'var(--ink-2)' }}>More common in the {d.new} newest: {d.fresh.map(f => `${f.text} (${f.share}%, was ${f.before}%)`).join(', ')}.</p>}
      </section>
      <section className="rounded-[20px] overflow-hidden" style={card}>
        <div className="px-4 sm:px-5 pt-4 pb-3 grid gap-0.5"><h2 className="text-sm font-medium">Details we fill</h2><p className="text-[13px]" style={{ color: 'var(--ink-3)' }}>{r.state === 'done' ? `From ${d.read} listings` : `From ${d.read} of ${r.total} listings. The rest arrive with Flipkart Sync.`}</p></div>
        {!d.fields.length && <p className="px-5 pb-5 text-[13px]" style={{ color: 'var(--ink-3)' }}>The details arrive with Flipkart Sync.</p>}
        {d.fields.map(f => <div key={f.label} className="grid grid-cols-[minmax(0,1fr)_44px] sm:grid-cols-[minmax(0,2fr)_44px_minmax(0,3fr)] gap-x-4 gap-y-1 px-4 sm:px-5 py-3 text-[13px]" style={{ borderTop: '1px solid var(--line)' }}>
          <span className="font-medium break-words">{f.label}</span><span className="text-right tabular-nums">{f.share}%</span>
          <span className="col-span-2 sm:col-span-1 break-words min-w-0" style={{ color: 'var(--ink-2)' }}>{f.values.map(v => v.text).join(' · ')}</span></div>)}
      </section>
      <section className="rounded-[20px] p-4 sm:p-5 grid gap-3" style={card}><h2 className="text-sm font-medium">Best sellers</h2>
        <ol className="grid gap-3 text-[13px]">{d.examples.map(x => <li key={x.fsn}><a href={`https://www.flipkart.com/product/p/itme?pid=${x.fsn}`} target="_blank" rel="noreferrer" className="hover:underline underline-offset-2 break-words">{x.title}</a>
          <span className="block text-xs tabular-nums" style={{ color: 'var(--ink-3)' }}>{x.sku}{x.sold ? ` · ${x.sold.toLocaleString('en-IN')} sold` : ''}{x.price ? ` · ${inr(x.price)}` : ''}</span></li>)}</ol></section>
    </div>
  );
}
