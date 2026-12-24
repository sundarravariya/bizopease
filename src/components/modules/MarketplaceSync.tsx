import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useNav } from '../layout/nav';
import { ExternalLink, ImageOff, Loader2, RefreshCcw, Search } from 'lucide-react';
import { odooCall } from '../../services/odoo';
import { PageHeader, Segmented } from '../ui/Page';
import SyncRules from './MarketplaceSyncRules';
import MeeshoFields from './MarketplaceSyncFields';

// Flipkart products (both accounts) that are missing on the one Meesho account:
// pick them, AI prepares each from its live Flipkart page, you approve, Flipkart Sync on the PC saves them as Meesho drafts.

type View = 'missing' | 'review' | 'ready' | 'done' | 'skip' | 'rules';
interface Row {
  id: number; listing_id?: number; name: string; sku: string; fsn: string; account: string; image: string; url: string; units?: number; price: number; mrp: number;
  flipkart_price?: number; margin: number | null; copies?: string[]; like?: { sku: string; account: string; on_meesho: boolean }[];
  state?: string; title?: string; description?: string; photos?: number[]; step?: string; note?: string; ask?: string; category?: string; to_check?: string[]; empty?: string[]; problems?: string[];
}
interface Board { counts: Record<string, number>; rows: Row[]; total: number; supplier: string; ready: boolean; paused?: string; accounts: [number, string][]; working: number; brands: { brand: string; count: number }[] }
const SLUG: Record<View, string> = { missing: 'missing', review: 'review', ready: 'ready', done: 'listed', skip: 'left-out', rules: 'rules' };
const PAGE = 60;
const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const card = { background: 'var(--card)', border: '1px solid var(--line)' } as const;
const field = { background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' } as const;
const btn = 'h-10 px-4 rounded-xl text-[13px] font-medium whitespace-nowrap disabled:opacity-50 active:scale-[0.97] transition-transform duration-100 motion-reduce:transition-none';
const EMPTY: Record<string, string> = {
  missing: 'Nothing is missing here.', review: 'Nothing to review. Pick products under Missing first.', ready: 'Nothing approved yet.',
  done: 'Nothing marked yet. Open Inventory in Meesho and press “Find my products on this page” in Listing Copilot.', skip: 'You have not left any product out.',
};
const call = <T,>(method: string, args: unknown[] = []) => odooCall<T>('mp.meesho', method, args, {});
// The server takes 200 at a time; a bigger selection goes in parts.
const each = async (method: string, ids: (number | undefined)[], ...more: unknown[]) => { for (let i = 0; i < ids.length; i += 100) await call(method, [ids.slice(i, i + 100), ...more]); };

function Photo({ src }: { src: string }) {
  const [bad, setBad] = useState(false);
  return <span className="w-14 h-14 rounded-xl overflow-hidden grid place-items-center shrink-0" style={{ background: '#fff', border: '1px solid var(--line)', color: '#999' }}>
    {src && !bad ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} className="w-full h-full object-contain" /> : <ImageOff size={18} strokeWidth={1.6} aria-hidden />}</span>;
}

function Editor({ row, onSaved }: { row: Row; onSaved: (r: Row) => void }) {
  const [v, setV] = useState({ title: row.title || '', description: row.description || '', price: String(row.price || ''), mrp: String(row.mrp || '') });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (vals: Record<string, unknown>) => {
    setBusy(true); setError('');
    try { onSaved(await call<Row>('edit', [row.listing_id, vals])); } catch (e: any) { setError(e?.message || 'Not saved'); }
    setBusy(false);
  };
  const changed = v.title !== (row.title || '') || v.description !== (row.description || '') || Number(v.price) !== row.price || Number(v.mrp) !== row.mrp;
  return (
    <div className="grid gap-3 pt-3">
      {!!row.photos?.length && <div className="grid gap-1.5"><span className="text-xs" style={{ color: 'var(--ink-3)' }}>Front photo first. Press another to make it the front.</span>
        <div className="flex gap-2 overflow-x-auto no-scrollbar py-0.5">{row.photos.map((p, i) => (
          <button key={p} type="button" disabled={busy || i === 0} onClick={() => send({ front: p })} aria-label={i ? `Make photo ${i + 1} the front photo` : 'Front photo'} className="w-20 h-20 rounded-xl overflow-hidden shrink-0 bg-white"
            style={{ border: i ? '1px solid var(--line)' : '2px solid var(--ink)' }}><img src={`/web/image/${p}/160x160`} alt="" className="w-full h-full object-contain" /></button>))}</div></div>}
      <label className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}><span className="flex justify-between"><span>Product name</span><span className="tabular-nums">{v.title.length}/100</span></span>
        <input value={v.title} maxLength={100} onChange={e => setV({ ...v, title: e.target.value })} className="h-11 px-3 rounded-xl text-sm" style={field} /></label>
      <label className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>Description
        <textarea rows={Math.min(22, Math.max(6, v.description.split('\n').reduce((n, x) => n + 1 + Math.floor(x.length / 95), 0)))} maxLength={1400} value={v.description} onChange={e => setV({ ...v, description: e.target.value })} className="p-3 rounded-xl text-sm leading-relaxed" style={field} /></label>
      <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
        {(['price', 'mrp'] as const).map(k => <label key={k} className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>{k === 'price' ? 'Meesho price ₹' : 'MRP ₹'}
          <input inputMode="decimal" value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value.replace(/[^\d.]/g, '') })} className="h-11 px-3 rounded-xl text-sm" style={field} /></label>)}
      </div>
      {error && <p role="alert" className="text-sm" style={{ color: 'var(--bad)' }}>{error}</p>}
      <button type="button" disabled={!changed || busy} onClick={() => send({ title: v.title.trim(), description: v.description.trim(), price: Number(v.price) || 0, mrp: Number(v.mrp) || 0 })} className={`${btn} justify-self-start`} style={card}>{busy ? 'Saving' : changed ? 'Save changes' : 'Saved'}</button>
    </div>);
}

export default function MarketplaceSync() {
  const { view: slug } = useParams();
  const navigate = useNavigate();
  const { prefix } = useNav();
  const known = (Object.keys(SLUG) as View[]).find(k => SLUG[k] === slug);
  const view: View = known || 'missing';
  const [account, setAccount] = useState(0);
  const [sold, setSold] = useState(false);
  const [q, setQ] = useState('');
  const [size, setSize] = useState(PAGE);
  const [data, setData] = useState<Board | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [fresh, setFresh] = useState(false);          // the rows shown belong to the chosen tab and filters
  const turn = useRef(0);

  const load = useCallback(async () => {
    const me = ++turn.current;
    try {
      const d = await call<Board>('board', [view === 'rules' ? 'missing' : view, q, sold, account, view === 'rules' ? 1 : size]);
      if (me === turn.current) { setData(d); setFresh(true); setMsg(m => (m?.ok === false ? null : m)); }
    } catch (e: any) { if (me === turn.current) { setMsg({ ok: false, t: e?.message || 'Could not load' }); setFresh(true); } }
  }, [view, q, sold, account, size]);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);
  const working = data?.working || 0;
  useEffect(() => { if (!working || view === 'rules') return; const t = setInterval(() => { if (!document.hidden) load(); }, 5000); return () => clearInterval(t); }, [working, load, view]);

  const reset = () => { setPicked(new Set()); setOpen(null); setSize(PAGE); setFresh(false); };
  const go = (v: View) => { if (v !== view) navigate(prefix(`/meesho/${SLUG[v]}`)); };
  // The menu and the tabs both change the step: start it clean either way.
  const was = useRef(view);
  if (was.current !== view) { was.current = view; reset(); setMsg(null); }
  const act = async (name: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(name); setMsg(null);
    try { await fn(); setPicked(new Set()); setOpen(null); await load(); setMsg({ ok: true, t: done }); } catch (e: any) { setMsg({ ok: false, t: e?.message || 'That did not work' }); }
    setBusy('');
  };

  if (!known) return <Navigate to={prefix('/meesho/missing')} replace />;
  const rows = fresh ? data?.rows || [] : [];
  const waiting = (r: Row) => r.step === 'waiting' || r.step === 'working';
  const can = (r: Row) => !waiting(r);
  const ids = [...picked];
  const lids = rows.filter(r => picked.has(r.id) && r.listing_id).map(r => r.listing_id);
  const n = picked.size, things = `${n} ${n === 1 ? 'product' : 'products'}`;
  const c = data?.counts || {};
  const choices = rows.filter(can);
  const all = !!choices.length && choices.every(r => picked.has(r.id));
  const unready = rows.some(r => picked.has(r.id) && !['done', ''].includes(r.step || ''));

  return (
    <div className="grid gap-5 max-w-[1080px] w-full mx-auto pb-28">
      <PageHeader title="Meesho" subtitle={data?.supplier ? `Seller account: ${data.supplier}` : 'One Meesho account for the products of both Flipkart accounts'}
        actions={[{ label: 'Refresh from Flipkart', hint: 'Bring in listings added since the last daily check', icon: RefreshCcw, disabled: !!busy, onClick: () => act('refresh', () => call('refresh'), 'Flipkart listings are up to date') }]} />
      <Segmented label="Step" value={view} onChange={go} options={[
        { value: 'missing', label: 'Missing on Meesho', count: c.missing }, { value: 'review', label: 'To review', count: c.review }, { value: 'ready', label: 'Ready for Meesho', count: c.ready },
        { value: 'done', label: 'On Meesho', count: c.done }, { value: 'skip', label: 'Left out', count: c.skip }, { value: 'rules', label: 'Accounts and rules' }]} />

      {msg && <p role={msg.ok ? 'status' : 'alert'} className="text-sm" style={{ color: msg.ok ? 'var(--good)' : 'var(--bad)' }}>{msg.t}</p>}
      {view === 'rules' ? <SyncRules onChange={load} /> : <>
        {data && !data.ready && <div className="rounded-2xl p-4 flex flex-wrap items-center gap-3 text-sm" style={card}><span className="flex-1 basis-[240px]">Add your manufacturer, packer and importer details once. Meesho requires them.</span>
          <button type="button" onClick={() => go('rules')} className={btn} style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>Add details</button></div>}
        {data?.brands.map(b => (
          <div key={b.brand} className="rounded-2xl p-4 flex flex-wrap items-center gap-3 text-sm" style={card}>
            <span className="flex-1 basis-[260px] grid gap-0.5"><span className="font-medium">Is {b.brand} your brand?</span><span className="text-[13px]" style={{ color: 'var(--ink-3)' }}>{b.count} {b.count === 1 ? 'product waits' : 'products wait'}. Only photos of brands you own or may sell under are copied to Meesho.</span></span>
            <button type="button" disabled={!!busy} onClick={() => act('brand', () => call('answer_brand', [b.brand, true]), `${b.brand} is remembered as yours`)} className={btn} style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>Yes, use its photos</button>
            <button type="button" disabled={!!busy} onClick={() => act('brand', () => call('answer_brand', [b.brand, false]), `${b.brand} products are under Left out`)} className={btn} style={card}>No, leave them out</button>
          </div>))}
        {!!working && !!data?.paused && <p role="status" className="text-sm" style={{ color: 'var(--ink-2)' }}>The AI is busy or its limit is used up. {working === 1 ? '1 product continues by itself' : `${working} products continue by themselves`} at {new Date(data.paused.replace(' ', 'T') + 'Z').toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.</p>}
        {!!working && !data?.paused && <p role="status" className="text-sm flex items-center gap-2" style={{ color: 'var(--ink-2)' }}><Loader2 size={15} className="animate-spin motion-reduce:animate-none" />Preparing {working} {working === 1 ? 'product' : 'products'}. You can leave this page.</p>}

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 h-11 px-3 rounded-xl flex-1 basis-[220px] min-w-0" style={card}><Search size={16} strokeWidth={1.6} style={{ color: 'var(--ink-3)' }} /><input value={q} onChange={e => { setQ(e.target.value); setPicked(new Set()); setSize(PAGE); }} placeholder="Name, SKU or FSN" aria-label="Search products" className="flex-1 min-w-0 bg-transparent outline-none text-sm" /></label>
          <select aria-label="Flipkart account" value={account} onChange={e => { reset(); setAccount(Number(e.target.value)); }} className="h-11 px-3 rounded-xl text-[13px]" style={field}><option value={0}>Both accounts</option>{data?.accounts.map(([i, l]) => <option key={i} value={i}>{l}</option>)}<option value={-1}>Account not known</option></select>
          {view === 'missing' && <select aria-label="Which products" value={sold ? 1 : 0} onChange={e => { reset(); setSold(e.target.value === '1'); }} className="h-11 px-3 rounded-xl text-[13px]" style={field}><option value={0}>All, best sellers first</option><option value={1}>Sold in 30 days</option></select>}
        </div>

        {view === 'ready' && !!rows.length && <p className="text-sm" style={{ color: 'var(--ink-2)' }}>Flipkart Sync on your PC saves these as Meesho drafts by itself, or press Save drafts now on its Meesho tab. Each one leaves this list when its draft is saved. You submit it in Meesho.</p>}
        <section className="rounded-[20px] overflow-hidden" style={card} aria-busy={!fresh}>
          {!!choices.length && view !== 'done' && <label className="flex items-center gap-3 px-4 h-12 text-[13px] cursor-pointer" style={{ color: 'var(--ink-2)', borderBottom: '1px solid var(--line)' }}>
            <input type="checkbox" className="w-[18px] h-[18px]" checked={all} onChange={() => setPicked(all ? new Set() : new Set(choices.map(r => r.id)))} />Select these {choices.length}</label>}
          {!fresh && <p className="p-6 text-sm" style={{ color: 'var(--ink-3)' }}>Loading</p>}
          {fresh && !rows.length && <p className="p-6 text-sm" style={{ color: 'var(--ink-3)' }}>{q ? 'No product matches your search.' : EMPTY[view]}</p>}
          <ul>{rows.map((r, i) => (
            <li key={r.id} className="p-4" style={{ borderTop: i ? '1px solid var(--line)' : undefined }}>
              <div className="flex items-start gap-3">
                {view !== 'done' && <input type="checkbox" aria-label={`Select ${r.sku || r.name}`} className="w-[18px] h-[18px] mt-[19px] shrink-0" disabled={!can(r)} checked={picked.has(r.id)} onChange={() => setPicked(p => { const x = new Set(p); x.has(r.id) ? x.delete(r.id) : x.add(r.id); return x; })} />}
                <Photo key={r.image} src={r.image} />
                <div className="grid gap-1 min-w-0 flex-1">
                  <span className="text-sm font-medium leading-snug line-clamp-2">{(view !== 'missing' && r.title) || r.name}</span>
                  <span className="text-xs break-words" style={{ color: 'var(--ink-3)' }}>{[r.sku || r.fsn, r.account || 'Account not known', r.copies?.length ? `${r.copies.length} more ${r.copies.length === 1 ? 'listing' : 'listings'} of it` : ''].filter(Boolean).join(' · ')}</span>
                  {r.like?.map(l => <span key={l.sku} className="text-xs" style={{ color: 'var(--warn)' }}>May be the same as {l.sku}{l.account && ` (${l.account})`}{l.on_meesho && ', already picked for Meesho'}</span>)}
                  {waiting(r) && <span className="text-xs" style={{ color: 'var(--ink-2)' }}>{r.step === 'working' ? 'Preparing now' : data?.paused ? 'Waiting for the AI' : 'Waiting its turn'}</span>}
                  {r.step === 'brand' && <span className="text-xs" style={{ color: 'var(--warn)' }}>Waiting for your answer about {r.ask}</span>}
                  {!!r.problems?.length && view !== 'missing' && <span className="text-xs" style={{ color: 'var(--warn)' }}>Meesho’s form did not take {r.problems.slice(0, 3).join('; ')}</span>}
                  {r.note && view === 'review' && <span className="text-xs" style={{ color: r.step === 'failed' ? 'var(--bad)' : 'var(--warn)' }}>{r.note}</span>}
                </div>
                <div className="grid gap-0.5 text-right shrink-0 tabular-nums">
                  <span className="text-sm font-medium">{inr(r.price)}</span>
                  {!!r.flipkart_price && r.flipkart_price !== r.price && <span className="text-xs" style={{ color: 'var(--ink-3)' }}>Flipkart {inr(r.flipkart_price)}</span>}
                  {r.margin !== null && <span className="text-xs" style={{ color: r.margin < 0 ? 'var(--bad)' : 'var(--ink-3)' }}>Margin {inr(r.margin)}</span>}
                  {!!r.units && <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{r.units.toLocaleString('en-IN')} sold</span>}
                  {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="text-xs inline-flex items-center gap-1 justify-end py-1" style={{ color: 'var(--ink-2)' }}>Flipkart<ExternalLink size={12} aria-hidden /></a>}
                </div>
              </div>
              {view === 'review' && can(r) && r.step !== 'brand' && <div className="pl-[30px]">
                <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} className="h-9 mt-1 text-[13px] underline underline-offset-4" style={{ color: 'var(--ink-2)' }}>{open === r.id ? 'Close' : 'Check and edit'}</button>
                {!!(r.category || r.to_check?.length || r.empty?.length) && <p className="text-xs pb-1" style={{ color: 'var(--ink-3)' }}>{[r.category, r.to_check?.length ? `${r.to_check.length} to check` : '', r.empty?.length ? `${r.empty.length} empty: ${r.empty.slice(0, 4).join(', ')}` : ''].filter(Boolean).join(' · ')}</p>}
                {open === r.id && !!r.listing_id && <MeeshoFields listingId={r.listing_id} onSaved={(x, moved) => { if (moved) { setOpen(null); load(); } else setData(d => d && { ...d, rows: d.rows.map(y => (y.id === r.id ? { ...y, to_check: x.to_check, empty: x.empty } : y)) }); }} />}
                {open === r.id && <Editor key={`${r.id}-${r.photos?.[0]}`} row={r} onSaved={x => setData(d => d && { ...d, rows: d.rows.map(y => (y.id === r.id ? { ...y, ...x, image: x.photos?.length ? `/web/image/${x.photos[0]}/160x160` : y.image, account: y.account } : y)) })} />}</div>}
            </li>))}</ul>
        </section>
        {fresh && data && data.total > rows.length && <button type="button" onClick={() => setSize(s => s + PAGE * 2)} className={`${btn} justify-self-center`} style={card}>{`Show more (${rows.length} of ${data.total})`}</button>}
        {view === 'missing' && c.missing > 0 && <p className="text-xs" style={{ color: 'var(--ink-3)' }}>Margin is an estimate from the Meesho fees in Catalog, Products, Settings, and needs a cost price. Shopsy copies are counted with their main listing.</p>}
      </>}

      {!!n && view !== 'rules' && (
        <div role="region" aria-label="Selected products" className="fixed inset-x-3 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 z-40 flex flex-wrap items-center gap-2 p-2 pl-4 rounded-2xl shadow-2xl bottom-[calc(env(safe-area-inset-bottom)+84px)] lg:bottom-6" style={{ background: 'var(--ink)', color: 'var(--page)' }}>
          <span className="text-[13px] mr-auto pr-3 py-2.5">{n} selected</span>
          {(view === 'missing' ? [
            ['Prepare for Meesho', () => each('prepare', ids), `${things} sent to be prepared. They appear under To review`],
            ['Already there', () => each('mark', ids, 'live'), `${things} marked as on Meesho`],
            ['Leave out', () => each('mark', ids, 'inactive'), `${things} left out`]]
            : view === 'review' ? [
              ...(unready ? [] : [['Approve', () => each('approve', lids), `${things} ready for Meesho`]]),
              ['Prepare again', () => each('prepare', ids), `${things} sent to be prepared again`],
              ['Leave out', () => each('mark', ids, 'inactive'), `${things} left out`]]
              : view === 'ready' ? [['Back to review', () => each('reopen', lids), `${things} back under To review`], ['Already there', () => each('mark', ids, 'live'), `${things} marked as on Meesho`]]
                : [['Put back', () => each('mark', ids, 'missing'), `${things} back under Missing`]]
          ).map(([label, fn, done], i) => (
            <button key={label as string} type="button" disabled={!!busy} onClick={() => act(label as string, fn as () => Promise<unknown>, done as string)} className={`${btn} inline-flex items-center gap-2`}
              style={i ? { border: '1px solid color-mix(in srgb, var(--page) 35%, transparent)' } : { background: 'var(--page)', color: 'var(--ink)' }}>{busy === label && <Loader2 size={14} className="animate-spin motion-reduce:animate-none" />}{label as string}</button>))}
        </div>)}
    </div>);
}
