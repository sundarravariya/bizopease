import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, Check, ChevronDown, Copy, Search, X } from 'lucide-react';
import { useNav } from '../../layout/nav';
import { odooCall } from '../../../services/odoo';
import { PageHeader, Segmented } from '../../ui/Page';
import TopProducts from './TopProducts';

// What shoppers search on Flipkart (Seller Hub's Search Trends), kept week by week.
// Flipkart Sync reads it; Odoo stores it; this screen only shows it. "Look up" asks Flipkart about any phrase.

interface Row { query: string; volume: number; change_pct: number; ctr: number; units: string; products: string }
interface Category { id: string; label: string; checked_on: string; weeks: number; updating: boolean }
interface Gap { fsn: string; product_id: number | false; sku: string; title: string; impressions: number; missing: { query: string; impressions: number; ctr: number; words: string[] }[] }
type Tab = 'top' | 'rising' | 'low_competition' | 'missing' | 'lookup';

const PAGE = 50;
const card = { background: 'var(--card)', border: '1px solid var(--line)' } as const;
const num = (n: number) => Math.round(n || 0).toLocaleString('en-IN');
const day = (d: string) => (d ? new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
const press = 'active:scale-[0.97] transition-transform duration-100 motion-reduce:transition-none motion-reduce:active:scale-100';

export function syncNote(minutes: number | false | undefined) {
  if (minutes === undefined || (minutes !== false && minutes < 5)) return '';
  return minutes === false ? 'Flipkart Sync has not connected yet. Update it on one PC to load new data.'
    : `Flipkart Sync was last online ${minutes < 60 ? `${minutes} min` : minutes < 2880 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} days`} ago. New data loads when a PC is on.`;
}

function Change({ pct }: { pct: number }) {
  if (!pct) return <span style={{ color: 'var(--ink-3)' }}>0%</span>;
  const up = pct > 0;
  return <span className="inline-flex items-center gap-0.5 tabular-nums" style={{ color: up ? 'var(--good)' : 'var(--bad)' }}>
    {up ? <ArrowUp size={12} aria-label="up" /> : <ArrowDown size={12} aria-label="down" />}{Math.abs(pct) >= 1000 ? '999+' : Math.round(Math.abs(pct))}%</span>;
}

export default function KeywordResearch() {
  const [view, setView] = useState<'words' | 'products'>('words');
  return (
    <div className="grid gap-5">
      <PageHeader eyebrow="Flipkart" title="Keyword research" subtitle={view === 'words' ? 'What shoppers searched on Flipkart in the last 7 days, saved every week.' : 'How the best sellers of one kind write their titles and details.'} />
      <Segmented<'words' | 'products'> label="Research" value={view} onChange={setView} options={[{ value: 'words', label: 'Searches' }, { value: 'products', label: 'Top products' }]} />
      {view === 'words' ? <Searches /> : <TopProducts />}
    </div>
  );
}

function Searches() {
  const go = useNavigate();
  const { prefix } = useNav();
  const [cats, setCats] = useState<Category[] | null>(null);
  const [cat, setCat] = useState('');
  const [tab, setTab] = useState<Tab>('top');
  const [sort, setSort] = useState('volume');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [gaps, setGaps] = useState<Gap[] | null>(null);
  const [seen, setSeen] = useState<number | false | undefined>(undefined);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState('');
  const [hist, setHist] = useState<{ date: string; volume: number }[] | null>(null);
  const [asked, setAsked] = useState('');       // phrase being looked up on Flipkart
  const [waiting, setWaiting] = useState(false);
  const run = useRef(0);                        // only the newest request may draw
  const look = useRef(0);

  useEffect(() => { const t = window.setTimeout(() => setQ(text.trim()), 250); return () => window.clearTimeout(t); }, [text]);
  useEffect(() => () => { run.current++; look.current++; }, []);

  useEffect(() => {
    let live = true;
    odooCall<{ categories: Category[]; sync_seen: number | false }>('flipkart.research', 'overview', [], {})
      .then(r => { if (!live) return; setCats(r.categories); setSeen(r.sync_seen); setCat(c => c || (r.categories.find(x => x.checked_on) || r.categories[0])?.id || ''); })
      .catch(e => { if (live) { setCats([]); setError(e?.message || 'Could not load'); } });
    return () => { live = false; };
  }, []);

  const load = useCallback(async (offset = 0) => {
    if (tab === 'lookup') return;
    const me = ++run.current;
    if (offset) setMore(true); else { setError(''); setOpen(''); }
    try {
      if (tab === 'missing') {
        const g = await odooCall<Gap[]>('flipkart.research', 'missing', [], {});
        if (me === run.current) setGaps(g);
      } else if (cat) {
        const r = await odooCall<{ rows: Row[]; total: number }>('flipkart.research', 'keywords', [cat], { tab, search: q, sort, limit: PAGE, offset });
        if (me === run.current) { setRows(old => (offset && old ? [...old, ...r.rows] : r.rows)); setTotal(r.total); }
      }
    } catch (e: any) { if (me === run.current) setError(e?.message || 'Could not load'); }
    if (me === run.current) setMore(false);
  }, [tab, cat, q, sort]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setSel(new Set()); }, [tab, cat]);

  const pickTab = (t: Tab) => { if (t === tab) return; look.current++; setWaiting(false); setRows(null); setTab(t); };
  const pickCat = (c: string) => { setRows(null); setCat(c); };

  const lookUp = async () => {
    const phrase = text.trim();
    if (!phrase) return;
    const me = ++look.current; run.current++;
    setTab('lookup'); setAsked(phrase); setRows(null); setError(''); setWaiting(true); setSel(new Set());
    try {
      const id = await odooCall<number>('flipkart.research', 'request', ['search', phrase], {});
      const until = Date.now() + 90000;
      while (me === look.current) {
        const r = await odooCall<{ state: string; rows: Row[]; error: string; sync_seen: number | false }>('flipkart.research', 'job', [id], {});
        if (me !== look.current) return;
        setSeen(r.sync_seen);
        if (r.state === 'done') { setRows(r.rows); setTotal(r.rows.length); break; }
        if (r.state === 'failed') { setError(r.error || 'Flipkart did not answer'); break; }
        if (Date.now() > until) { setError('No answer yet. The search stays in line and is ready when a Flipkart Sync PC is on; look it up again later.'); break; }
        await new Promise(res => window.setTimeout(res, 2500));
      }
    } catch (e: any) { if (me === look.current) setError(e?.message || 'Could not look it up'); }
    if (me === look.current) setWaiting(false);
  };

  const toggle = (k: string) => setSel(s => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const copy = async () => {
    try { await navigator.clipboard.writeText([...sel].join(', ')); setCopied(true); window.setTimeout(() => setCopied(false), 1400); }
    catch { setError('Could not copy. Allow clipboard access and try again.'); }
  };
  const expand = async (query: string) => {
    if (open === query) { setOpen(''); return; }
    setOpen(query); setHist(null);
    try { setHist(await odooCall('flipkart.research', 'history', [cat, query], {})); } catch { setHist([]); }
  };

  const c = cats?.find(x => x.id === cat);
  const note = syncNote(seen);
  const listing = tab === 'missing' ? gaps : rows;

  return (
    <div className={`grid gap-5 ${sel.size ? 'pb-24' : ''}`}>
      {note && <p className="text-[13px]" role="status" style={{ color: 'var(--warn)' }}>{note}</p>}

      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); lookUp(); }}>
        <label className="flex items-center gap-2 h-11 px-3.5 rounded-xl flex-1 min-w-0 focus-within:outline focus-within:outline-2 focus-within:outline-offset-1" style={{ ...card, outlineColor: 'var(--ink)' }}>
          <Search size={16} className="shrink-0" style={{ color: 'var(--ink-3)' }} />
          <input value={text} onChange={e => setText(e.target.value)} maxLength={80} placeholder="Filter, or look up any phrase" aria-label="Keyword" className="no-min flex-1 min-w-0 bg-transparent outline-none text-sm" />
          {text && <button type="button" aria-label="Clear" onClick={() => setText('')} className="no-min w-7 h-7 grid place-items-center" style={{ color: 'var(--ink-3)' }}><X size={15} /></button>}
        </label>
        <button type="submit" disabled={!text.trim() || waiting} className={`h-11 px-4 rounded-xl text-sm font-medium whitespace-nowrap disabled:opacity-40 ${press}`} style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>Look up</button>
      </form>

      <div className="grid gap-3 min-w-0">
        <Segmented<Tab> label="Keyword lists" value={tab} onChange={pickTab} options={[
          { value: 'top', label: 'Most searched' }, { value: 'rising', label: 'Rising' }, { value: 'low_competition', label: 'Low competition' },
          { value: 'missing', label: 'Missing from my listings' }, ...(asked ? [{ value: 'lookup' as Tab, label: `“${asked}”` }] : [])]} />
        {tab !== 'missing' && tab !== 'lookup' && (
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Category" value={cat} onChange={e => pickCat(e.target.value)} className="h-10 px-3 rounded-xl text-[13px]" style={{ ...card, color: 'var(--ink)' }}>
              {(cats || []).map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
            <select aria-label="Sort" value={sort} onChange={e => setSort(e.target.value)} className="h-10 px-3 rounded-xl text-[13px]" style={{ ...card, color: 'var(--ink)' }}>
              <option value="volume">Most searches first</option><option value="opportunity">Best opportunity first</option><option value="change">Fastest rising first</option><option value="ctr">Best click rate first</option>
            </select>
            {c && <span className="text-xs ml-auto" style={{ color: 'var(--ink-3)' }}>{c.updating ? 'Updating' : c.checked_on ? `Updated ${day(c.checked_on)}` : 'Not loaded yet'}{total ? ` · ${num(total)} keywords` : ''}</span>}
          </div>
        )}
        {tab === 'missing' && <p className="text-[13px] max-w-[70ch]" style={{ color: 'var(--ink-2)' }}>These searches already show your product to buyers, but the words in bold are not in its title, features or keywords.</p>}
      </div>

      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4 text-sm" style={{ ...card, color: 'var(--bad)' }}>{error}
        {tab !== 'lookup' && <button type="button" onClick={() => load()} className="no-min h-9 px-3 rounded-lg text-[13px]" style={{ border: '1px solid var(--line)', color: 'var(--ink)' }}>Try again</button>}</div>}

      {!listing && !error ? (
        <div className="rounded-[20px] overflow-hidden" style={card} aria-busy="true">
          <p className="px-4 pt-4 text-[13px]" role="status" style={{ color: 'var(--ink-3)' }}>{waiting ? `Asking Flipkart about “${asked}”. This takes up to 30 seconds.` : 'Loading'}</p>
          {[...Array(6)].map((_, i) => <div key={i} className="px-4 h-14 flex items-center"><span className="h-3 rounded" style={{ width: `${60 - i * 6}%`, background: 'var(--raised)' }} /></div>)}
        </div>
      ) : tab === 'missing' ? (gaps && (
        <div className="grid gap-3">
          {!gaps.length && !error && <p className="rounded-2xl p-8 text-center text-sm" style={{ ...card, color: 'var(--ink-3)' }}>No missing keywords found.</p>}
          {gaps.map(g => (
            <article key={g.fsn} className="rounded-2xl p-4 grid gap-3" style={card}>
              <div className="flex items-start justify-between gap-3">
                <div className="grid gap-0.5 min-w-0"><h2 className="text-sm font-medium break-words">{g.sku || g.fsn}</h2><p className="text-xs line-clamp-2" style={{ color: 'var(--ink-3)' }}>{g.title}</p></div>
                <a href={`https://www.flipkart.com/product/p/itme?pid=${g.fsn}`} target="_blank" rel="noreferrer" className="shrink-0 text-xs underline underline-offset-2" style={{ color: 'var(--ink-2)' }}>View listing</a>
              </div>
              <ul className="grid gap-1.5">
                {g.missing.map(m => (
                  <li key={m.query} className="flex items-baseline justify-between gap-3 text-[13px]">
                    <span className="min-w-0 break-words">{m.query.split(' ').map((w, i) => <span key={i}>{i ? ' ' : ''}{m.words.includes(w) ? <b className="font-semibold">{w}</b> : <span style={{ color: 'var(--ink-2)' }}>{w}</span>}</span>)}</span>
                    <span className="shrink-0 text-xs tabular-nums" style={{ color: 'var(--ink-3)' }}>seen {num(m.impressions)}×</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )) : rows && (
        <div className="rounded-[20px] overflow-hidden" style={card}>
          <div className="hidden md:grid grid-cols-[20px_1fr_110px_90px_90px_110px_24px] gap-4 px-4 h-10 items-center text-xs" style={{ color: 'var(--ink-3)', borderBottom: '1px solid var(--line)' }}>
            <span /><span>Search</span><span className="text-right">Searches a week</span><span className="text-right">Change</span><span className="text-right">Click rate</span><span className="text-right">Products</span><span />
          </div>
          {!rows.length && !error && <p className="p-10 text-center text-sm" style={{ color: 'var(--ink-3)' }}>
            {q && tab !== 'lookup' ? <>Nothing here matches “{q}”. Press Look up to ask Flipkart.</> : c && !c.checked_on && tab !== 'lookup' ? 'This category has not been loaded yet.' : 'Flipkart shows no searches for this.'}</p>}
          {rows.map((r, i) => (
            <div key={r.query} style={{ borderTop: i ? '1px solid var(--line)' : 0, background: sel.has(r.query) ? 'var(--raised)' : undefined }}>
              <div className="grid grid-cols-[20px_1fr_auto] md:grid-cols-[20px_1fr_110px_90px_90px_110px_24px] gap-x-3 md:gap-x-4 items-center px-4 py-3">
                <input type="checkbox" aria-label={`Select ${r.query}`} checked={sel.has(r.query)} onChange={() => toggle(r.query)} className="w-4 h-4 accent-[var(--ink)]" />
                <button type="button" onClick={() => toggle(r.query)} className="no-min text-left text-sm min-w-0 break-words">{r.query}</button>
                <span className="text-right text-sm font-medium tabular-nums">{num(r.volume)}</span>
                <span className="hidden md:block text-right text-[13px]"><Change pct={r.change_pct} /></span>
                <span className="hidden md:block text-right text-[13px] tabular-nums" style={{ color: 'var(--ink-2)' }}>{r.ctr.toFixed(1)}%</span>
                <span className="hidden md:block text-right text-[13px] tabular-nums" style={{ color: 'var(--ink-2)' }}>{r.products || '–'}</span>
                <span className="md:hidden col-start-2 col-span-2 flex flex-wrap items-center gap-x-3 text-xs mt-1" style={{ color: 'var(--ink-3)' }}>
                  <Change pct={r.change_pct} /><span>{r.ctr.toFixed(1)}% click</span>{r.products && <span>{r.products} products</span>}
                  {tab !== 'lookup' && <button type="button" aria-expanded={open === r.query} onClick={() => expand(r.query)} className="no-min ml-auto py-1 underline underline-offset-2">History</button>}</span>
                {tab !== 'lookup' && <button type="button" aria-label={`Weekly history of ${r.query}`} aria-expanded={open === r.query} onClick={() => expand(r.query)} className="no-min hidden md:grid w-7 h-7 place-items-center rounded-lg" style={{ color: 'var(--ink-3)' }}>
                  <ChevronDown size={16} className="transition-transform duration-200 motion-reduce:transition-none" style={{ transform: open === r.query ? 'rotate(180deg)' : undefined }} /></button>}
              </div>
              {open === r.query && (
                <div className="px-4 pb-4 pl-12 text-[13px]" style={{ color: 'var(--ink-2)' }}>
                  {!hist ? 'Loading' : hist.length < 2 ? 'First week saved. The weekly trend shows here from next week.'
                    : <ul className="flex flex-wrap gap-x-5 gap-y-1">{hist.slice(-12).map(h => <li key={h.date} className="tabular-nums"><span style={{ color: 'var(--ink-3)' }}>{day(h.date)}</span> {num(h.volume)}</li>)}</ul>}
                </div>
              )}
            </div>
          ))}
          {tab !== 'lookup' && rows.length < total && (
            <button type="button" disabled={more} onClick={() => load(rows.length)} className="w-full h-12 text-[13px] font-medium disabled:opacity-50" style={{ borderTop: '1px solid var(--line)' }}>{more ? 'Loading' : `Show ${Math.min(PAGE, total - rows.length)} more`}</button>
          )}
        </div>
      )}

      {sel.size > 0 && (
        <div className="fixed inset-x-3 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 z-40 flex items-center gap-2 p-2 pl-4 rounded-2xl shadow-2xl bottom-[calc(env(safe-area-inset-bottom)+84px)] lg:bottom-6" style={{ background: 'var(--ink)', color: 'var(--page)' }}>
          <span className="text-[13px] font-medium mr-auto tabular-nums whitespace-nowrap">{sel.size} selected</span>
          <button type="button" onClick={copy} className={`h-10 px-3.5 rounded-xl text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${press}`} style={{ background: 'var(--page)', color: 'var(--ink)' }}>{copied ? <Check size={15} /> : <Copy size={14} />}{copied ? 'Copied' : 'Copy'}</button>
          <button type="button" onClick={() => go(prefix('/catalog/new'))} className={`h-10 px-3 rounded-xl text-[13px] font-medium whitespace-nowrap ${press}`}>New listing</button>
          <button type="button" aria-label="Clear selection" onClick={() => setSel(new Set())} className="no-min w-10 h-10 grid place-items-center"><X size={16} /></button>
        </div>
      )}
    </div>
  );
}
