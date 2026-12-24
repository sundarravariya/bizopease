import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle, Check, CircleHelp, Copy, ImagePlus, Loader2, Sparkles, X } from 'lucide-react';
import { useNav } from '../layout/nav';
import { odooCall } from '../../services/odoo';
import { PageHeader, Segmented } from '../ui/Page';
import { syncNote } from './FlipkartOS/KeywordResearch';

// New Flipkart listing from photos. Photos, brand and a short note go in; AI fills every field Flipkart asks for,
// and anything it could not prove is marked "Please confirm". Approving keeps it here: nothing is sent to Flipkart.

type Val = string | string[] | Record<string, number | string>;
interface Field { name: string; label: string; help: string; section: string; in_title?: boolean; max?: number; required: boolean; many: boolean; type: string; allowed: string[]; unit: string; value: Val; from: string; why: string }
interface Listing {
  id: number; name: string; brand: string; vertical: string; notes: string; title_pattern?: string; account_id?: number | false; account?: string; state: string; photos: number[]; filled: boolean; fields: Field[]; missing: string[]; to_check: string[];
  research: null | { searches: string[]; found: number; errors: string[]; keywords: { query: string; volume: number }[]; top: { title: string; price: number; rating: number; ratings: number; path: string }[] };
  search_use?: null | Record<'title' | 'text' | 'missed', { query: string; volume: number }[]>;
  study?: null | { phrase: string; state: string; read: number; total: number; format: string; words: { text: string; share: number }[]; open: { name: string; label: string; share: number }[] };
  settlement: number; margin: number | null; build: { step: string; error: string }; sync_seen: number | false;
  targets?: string[]; other_brand?: string; meesho_state?: string; source?: null | (Source & { gaps: { label: string; theirs: string }[] });
}
interface Source { id: number; url: string; site: string; title: string; same: boolean; brand: string; price: number | ''; mrp: number | ''; rating: number | ''; ratings: number | ''; vertical: string; photos: string[]; facts: number }
interface Options { meesho?: boolean; accounts?: { id: number; name: string; set: boolean }[]; verticals: string[]; brands: string[]; photos_ready: boolean; text_ready: boolean; open: { id: number; name: string }[] }

const card = { background: 'var(--card)', border: '1px solid var(--line)' } as const;
const input = 'w-full min-w-0 h-11 px-3 rounded-xl text-sm focus-visible:outline-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 disabled:opacity-60';
const inputStyle = { background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' } as const;
const press = 'active:scale-[0.97] transition-transform duration-100 motion-reduce:transition-none motion-reduce:active:scale-100';
const primary = { background: 'var(--primary-bg)', color: 'var(--primary-ink)' } as const;
const STEPS = [['copy', 'Copying the photos'], ['photos', 'Reading your photos'], ['research', 'Checking top listings and keywords'], ['fill', 'Filling Flipkart’s fields'], ['meesho', 'Handing over to Meesho']] as const;
const SITE: Record<string, string> = { amazon: 'Amazon', flipkart: 'Flipkart', text: 'Pasted text' };
const FROM: Record<string, string> = { photo: 'From photo', notes: 'From your note', source: 'From the other listing', writing: 'Written by AI', saved: 'Saved for this brand', account: 'Set for this account', standard: 'Standard', you: 'You' };
const LAST = 'new-listing-account';
const inr = (n: number) => '₹' + Math.round(n || 0).toLocaleString('en-IN');
const nice = (v: string) => { const s = v.replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
const countries = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; } })();
const shown = (f: Field, v: string) => { if (f.name === 'country_of_origin' && /^[A-Z]{2}$/.test(v)) { try { return countries?.of(v) || v; } catch { return v; } } return /^[A-Z_]+$/.test(v) && v.length > 3 && !v.startsWith('GST') ? nice(v.toLowerCase()) : v; };
const asText = (v: Val) => (Array.isArray(v) ? v.join('\n') : typeof v === 'object' && v ? `${v.length} × ${v.breadth} × ${v.height} cm, ${v.weight} kg` : String(v ?? ''));
const isEmpty = (v: Val) => v === '' || v == null || (Array.isArray(v) && !v.length);

// Shrunk on the phone first, so a 5 MB camera photo uploads in a moment.
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error(`${file.name} cannot be opened. Use a JPG, PNG or WebP photo.`); });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.88).split(',')[1];
  } finally { URL.revokeObjectURL(url); }
}

export default function NewListing() {
  const { id } = useParams();
  return id ? <Review key={id} id={Number(id)} /> : <Start />;
}

function Start() {
  const go = useNavigate();
  const { prefix } = useNav();
  const [opt, setOpt] = useState<Options | null>(null);
  const [files, setFiles] = useState<{ file: File; url: string }[]>([]);
  const [f, setF] = useState({ account: '', brand: '', vertical: '', notes: '', sku: '', mrp: '', price: '', cost: '' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const [params, setParams] = useSearchParams();
  const [src, setSrc] = useState<Source | null>(null);
  const [same, setSame] = useState(false);              // the very same product: its facts hold for ours
  const [theirs, setTheirs] = useState(false);          // use its photos
  const [targets, setTargets] = useState<string[] | null>(null);
  const made = useRef(0);                       // kept, so a failed upload can be retried without a second product
  const sent = useRef(new Set<File>());
  const urls = useRef<string[]>([]);
  useEffect(() => { odooCall<Options>('mp.new.listing', 'options', [], {}).then(o => {
    setOpt(o);
    const all = o.accounts || [], last = Number(localStorage.getItem(LAST)), pick = all.length === 1 ? all[0] : all.find(a => a.id === last);
    if (pick) setF(x => ({ ...x, account: x.account || String(pick.id) }));
  }).catch(e => setError(e?.message || 'Could not load')); }, []);
  useEffect(() => () => urls.current.forEach(URL.revokeObjectURL), []);

  const add = (list: FileList | null) => {
    const pics = [...(list || [])].filter(x => x.type.startsWith('image/'));
    if (list?.length && !pics.length) { setError('Choose photos (JPG, PNG or WebP)'); return; }
    setError('');
    const room = 10 - files.length;
    if (pics.length > room) setError('10 photos is the most a listing can have');
    const next = pics.slice(0, Math.max(0, room)).map(file => { const url = URL.createObjectURL(file); urls.current.push(url); return { file, url }; });
    setFiles(x => [...x, ...next]);
  };
  // A listing read by Listing Copilot arrives as ?from=12; one read here is put in the address too, so a reload keeps it.
  const from = params.get('from');
  useEffect(() => {
    if (!from || String(src?.id) === from) return;
    let on = true;
    odooCall<Source>('mp.source', 'get', [Number(from)], {}).then(s => on && setSrc(s)).catch(e => on && setError(e?.message || 'Could not open that listing'));
    return () => { on = false; };
  }, [from]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (src?.vertical && opt?.verticals.includes(src.vertical)) setF(x => ({ ...x, vertical: x.vertical || src.vertical })); }, [src, opt]);
  const take = (s: Source | null) => { setSrc(s); setTheirs(false); setSame(false); setError(''); setParams(s ? { from: String(s.id) } : {}, { replace: true }); };
  const goes = targets || ['flipkart', ...(opt?.meesho ? ['meesho'] : [])];
  const toggle = (t: string) => setTargets(goes.includes(t) ? goes.filter(x => x !== t) : [...goes, t]);
  const copy = !!src && same && theirs && !!src.photos.length;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(x => ({ ...x, [k]: e.target.value }));
  const start = async () => {
    setError('');
    if (Number(f.price) > Number(f.mrp) && f.mrp) { setError('The selling price is higher than the MRP'); return; }
    try {
      setBusy('Saving');
      try { localStorage.setItem(LAST, f.account); } catch { /* only a convenience */ }
      made.current = await odooCall<number>('mp.new.listing', 'create_new', [{ ...f, id: made.current || false, targets: goes, source: src?.id || false, same, use_photos: copy }], {});   // a retry saves what was edited since
      for (const [i, x] of files.entries()) {
        if (sent.current.has(x.file)) continue;
        setBusy(`Uploading photo ${i + 1} of ${files.length}`);
        await odooCall('mp.new.listing', 'add_photo', [made.current, x.file.name, await shrink(x.file)], {});
        sent.current.add(x.file);
      }
      await odooCall('mp.new.listing', 'build', [made.current], {});
      go(prefix(`/catalog/new/${made.current}`), { replace: true });
    } catch (e: any) { setError(e?.message || 'Could not start'); setBusy(''); }
  };
  const accounts = opt?.accounts || [];
  const account = accounts.find(a => String(a.id) === f.account);
  const ready = goes.length && (!accounts.length || account || !goes.includes('flipkart')) && f.brand.trim() && (files.length || f.notes.trim() || copy || (src && same));

  return (
    <div className="grid gap-5 max-w-[760px] w-full mx-auto">
      <PageHeader eyebrow="Catalog" title="New listing" subtitle="Start from your photos or from another listing. AI writes it for your brand and each platform, and you check it. Nothing is sent." />
      {opt && !opt.text_ready && <p className="text-[13px]" style={{ color: 'var(--warn)' }}>No AI is set up yet. Add a key in Settings, AI keys and models.</p>}
      {opt && !!opt.open.length && (
        <label className="flex flex-wrap items-center gap-2 text-[13px]" style={{ color: 'var(--ink-2)' }}>Continue a saved one
          <select value="" onChange={e => e.target.value && go(prefix(`/catalog/new/${e.target.value}`))} className="h-10 px-3 rounded-xl text-[13px] max-w-full" style={inputStyle}>
            <option value="">Choose</option>{opt.open.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      )}

      <fieldset disabled={!!busy} className="grid gap-5 min-w-0">
        <From src={src} onTake={take} same={same} onSame={v => { setSame(v); if (!v) setTheirs(false); }} theirs={theirs} onTheirs={setTheirs} />
        <section className="rounded-[20px] p-4 sm:p-5 grid gap-4" style={{ ...card, ...(over ? { border: '1px solid var(--ink)' } : {}) }}
          onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); if (!busy) add(e.dataTransfer.files); }}>
          <div className="grid gap-0.5"><h2 className="text-[15px] font-medium">{copy ? 'More photos' : 'Your photos'}</h2><p className="text-[13px]" style={{ color: 'var(--ink-3)' }}>{copy ? `The ${src!.photos.length} from the link are added too, after these. ` : ''}Put the main photo first. Include the pack’s label so AI can read size and quantity.</p></div>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
            {files.map((x, i) => (
              <div key={x.url} className="relative aspect-square rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)', background: '#fff' }}>
                <img src={x.url} alt={`Photo ${i + 1}`} className="w-full h-full object-contain" />
                <button type="button" aria-label={`Remove photo ${i + 1}`} disabled={sent.current.has(x.file)} onClick={() => setFiles(l => l.filter(y => y !== x))} className="no-min absolute top-1 right-1 w-8 h-8 rounded-full grid place-items-center disabled:hidden" style={{ background: 'rgba(20,20,20,.72)', color: '#fff' }}><X size={15} /></button>
              </div>
            ))}
            {files.length < 10 && (
              <label className={`aspect-square rounded-xl grid place-items-center content-center gap-1.5 text-[13px] cursor-pointer focus-within:outline focus-within:outline-2 ${press}`} style={{ border: '1.5px dashed var(--ink-3)', color: 'var(--ink-2)' }}>
                <ImagePlus size={22} strokeWidth={1.5} />Add photos
                <input type="file" accept="image/*" multiple className="sr-only" onChange={e => { add(e.target.files); e.target.value = ''; }} />
              </label>
            )}
          </div>
        </section>

        <section className="rounded-[20px] p-4 sm:p-5 grid gap-4" style={card}>
          <h2 className="text-[15px] font-medium">Your product</h2>
          <div className="grid gap-1.5"><span className="text-[13px]" style={{ color: 'var(--ink-2)' }}>List on</span>
            <div className="flex flex-wrap gap-2">{([['flipkart', 'Flipkart'], ['meesho', 'Meesho']] as const).map(([k, l]) => {
              const on = goes.includes(k);
              return <label key={k} className={`h-11 pl-3 pr-4 rounded-xl inline-flex items-center gap-2.5 text-sm cursor-pointer focus-within:outline focus-within:outline-2 ${press}`} style={{ ...inputStyle, borderColor: on ? 'var(--ink)' : 'var(--line)' }}>
                <input type="checkbox" checked={on} onChange={() => toggle(k)} className="w-4 h-4 accent-[var(--ink)]" />{l}</label>; })}</div>
            {!goes.length && <p className="text-xs" style={{ color: 'var(--warn)' }}>Choose at least one.</p>}
            {goes.length === 2 && <p className="text-xs" style={{ color: 'var(--ink-3)' }}>You check Flipkart first. Then Meesho gets its own title, description and details.</p>}</div>
          {!!accounts.length && (
            <div className="grid gap-1.5">
              <Labelled label="Flipkart account"><select value={f.account} onChange={set('account')} className={input} style={inputStyle}><option value="" disabled>Choose</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Labelled>
              {account && <p className="text-xs" style={{ color: account.set ? 'var(--ink-3)' : 'var(--warn)' }}>{account.set ? 'Shipping, package, tax and maker details come from this account’s fixed details. ' : 'No fixed details are set for this account yet. '}
                <button type="button" onClick={() => go(prefix(`/catalog/defaults?account=${account.id}`))} className="no-min underline underline-offset-2">{account.set ? 'Change' : 'Set them once'}</button></p>}
            </div>)}
          <div className="grid sm:grid-cols-2 gap-4">
            <Labelled label="Brand"><input list="nl-brands" value={f.brand} onChange={set('brand')} className={input} style={inputStyle} autoComplete="off" /><datalist id="nl-brands">{opt?.brands.map(b => <option key={b} value={b} />)}</datalist></Labelled>
            <Labelled label="Category"><select value={f.vertical} onChange={set('vertical')} className={input} style={inputStyle}>
              <option value="">{files.length ? 'Let AI suggest it' : 'Choose'}</option>{opt?.verticals.map(v => <option key={v} value={v}>{nice(v)}</option>)}</select></Labelled>
          </div>
          <Labelled label="Note for AI" hint="Facts the photos may not show: size, pack quantity, what is included.">
            <textarea value={f.notes} onChange={set('notes')} rows={3} placeholder="50 ml, pack of 2, brush included" className="w-full p-3 rounded-xl text-sm focus-visible:outline-[var(--ink)] focus-visible:outline focus-visible:outline-2" style={inputStyle} /></Labelled>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Labelled label="SKU"><input value={f.sku} onChange={set('sku')} className={input} style={inputStyle} autoComplete="off" /></Labelled>
            {([['mrp', 'MRP ₹'], ['price', 'Selling price ₹'], ['cost', 'Your cost ₹']] as const).map(([k, l]) =>
              <Labelled key={k} label={l}><input inputMode="decimal" value={f[k]} onChange={e => setF(x => ({ ...x, [k]: e.target.value.replace(/[^\d.]/g, '') }))} className={input} style={inputStyle} /></Labelled>)}
          </div>
        </section>
      </fieldset>

      {error && <p role="alert" className="text-sm" style={{ color: 'var(--bad)' }}>{error}</p>}
      <button type="button" disabled={!ready || !!busy} onClick={start} className={`h-12 rounded-xl text-[15px] font-medium inline-flex items-center justify-center gap-2 disabled:opacity-40 ${press}`} style={primary}>
        {busy ? <><Loader2 size={17} className="animate-spin motion-reduce:animate-none" />{busy}</> : <><Sparkles size={16} strokeWidth={1.6} />Fill with AI</>}</button>
    </div>
  );
}

// Another listing as the starting point: a Flipkart link is read here, Amazon through Listing Copilot, anything else as text.
function From({ src, onTake, same, onSame, theirs, onTheirs }: { src: Source | null; onTake: (s: Source | null) => void; same: boolean; onSame: (v: boolean) => void; theirs: boolean; onTheirs: (v: boolean) => void }) {
  const [link, setLink] = useState('');
  const [text, setText] = useState('');
  const [paste, setPaste] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const amazon = /amazon\.|amzn\./i.test(link);
  const read = async (method: string, arg: string) => {
    setBusy(true); setError('');
    try { onTake(await odooCall<Source>('mp.source', method, [arg], {})); setLink(''); setText(''); } catch (e: any) { setError(e?.message || 'Could not read it'); }
    setBusy(false);
  };
  if (src) return (
    <section className="rounded-[20px] p-4 sm:p-5 grid gap-4" style={card}>
      <div className="flex items-start gap-3">
        {src.photos[0] && <img src={src.photos[0]} alt="" referrerPolicy="no-referrer" className="w-16 h-16 rounded-xl object-contain shrink-0" style={{ background: '#fff', border: '1px solid var(--line)' }} />}
        <div className="grid gap-0.5 min-w-0 flex-1"><span className="text-xs" style={{ color: 'var(--ink-3)' }}>Starting from {src.site === 'text' ? 'pasted text' : SITE[src.site]}{src.brand && `, brand ${src.brand}`}</span>
          {src.url ? <a href={src.url} target="_blank" rel="noreferrer" className="text-sm font-medium leading-snug line-clamp-2 hover:underline underline-offset-2">{src.title}</a> : <span className="text-sm font-medium leading-snug line-clamp-2">{src.title}</span>}
          <span className="text-xs tabular-nums" style={{ color: 'var(--ink-3)' }}>{[src.price && inr(src.price), src.rating && `${src.rating}★${src.ratings ? ` from ${src.ratings.toLocaleString('en-IN')}` : ''}`, `${src.facts} details read`, src.photos.length && `${src.photos.length} photos`].filter(Boolean).join(' · ')}</span></div>
        <button type="button" aria-label="Start without this listing" onClick={() => onTake(null)} className="no-min w-9 h-9 rounded-lg grid place-items-center shrink-0 -mt-1 -mr-1"><X size={17} strokeWidth={1.6} /></button>
      </div>
      <div className="grid gap-1.5"><span className="text-[13px]" style={{ color: 'var(--ink-2)' }}>What you sell is</span>
        <div className="justify-self-start max-w-full"><Segmented label="What you sell is" value={same ? 'same' : 'like'} onChange={v => onSame(v === 'same')} options={[{ value: 'like', label: 'Something similar' }, { value: 'same', label: 'The same product' }]} /></div>
        <p className="text-xs" style={{ color: 'var(--ink-3)' }}>{same ? 'Its size, contents and details are used for yours. Its brand and wording are not.' : 'Only your photos and note count as facts. This listing shows what buyers want to know.'}</p></div>
      {same && !!src.photos.length && <div className="grid gap-2">
        <span className="text-[13px]" style={{ color: 'var(--ink-2)' }}>Photos</span>
        <div className="justify-self-start max-w-full"><Segmented label="Photos" value={theirs ? 'theirs' : 'own'} onChange={v => onTheirs(v === 'theirs')} options={[{ value: 'own', label: 'My own photos' }, { value: 'theirs', label: `Use these ${src.photos.length}` }]} /></div>
        {theirs && <><div className="flex gap-2 overflow-x-auto no-scrollbar">{src.photos.map(p => <img key={p} src={p} alt="" referrerPolicy="no-referrer" loading="lazy" className="w-16 h-16 rounded-xl object-contain shrink-0" style={{ background: '#fff', border: '1px solid var(--line)' }} />)}</div>
          <p className="text-xs" style={{ color: 'var(--warn)' }}>Only if these photos are yours or you may use them. A seller can get a listing with their photos taken down, and photos showing another brand are refused.</p></>}
      </div>}
    </section>);
  return (
    <section className="rounded-[20px] p-4 sm:p-5 grid gap-3" style={card}>
      <div className="grid gap-0.5"><h2 className="text-[15px] font-medium">Start from another listing</h2><p className="text-[13px]" style={{ color: 'var(--ink-3)' }}>Optional. AI writes a better one for your brand.</p></div>
      {!paste ? <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (link.trim() && !amazon) read('read_link', link.trim()); }}>
        <input value={link} onChange={e => { setLink(e.target.value); setError(''); }} inputMode="url" placeholder="Flipkart or Amazon product link" aria-label="Product link" autoComplete="off" className={`${input} flex-1 basis-[220px]`} style={inputStyle} />
        {amazon ? <a href={/^https:\/\//i.test(link.trim()) ? link.trim() : `https://${link.trim()}`} target="_blank" rel="noreferrer" className={`h-11 px-4 rounded-xl text-[13px] font-medium inline-flex items-center ${press}`} style={primary}>Open on Amazon</a>
          : <button type="submit" disabled={!link.trim() || busy} className={`h-11 px-4 rounded-xl text-[13px] font-medium inline-flex items-center gap-2 disabled:opacity-40 ${press}`} style={primary}>{busy && <Loader2 size={15} className="animate-spin motion-reduce:animate-none" />}{busy ? 'Reading' : 'Read it'}</button>}
      </form> : <div className="grid gap-2">
        <textarea value={text} onChange={e => { setText(e.target.value); setError(''); }} rows={6} aria-label="Text of the listing" placeholder={'Product name on the first line\nThen its features and details'} className="w-full p-3 rounded-xl text-sm" style={inputStyle} />
        <button type="button" disabled={text.trim().length < 30 || busy} onClick={() => read('save_text', text)} className={`justify-self-start h-11 px-4 rounded-xl text-[13px] font-medium disabled:opacity-40 ${press}`} style={primary}>{busy ? 'Reading' : 'Use this text'}</button></div>}
      {amazon && !paste && <p className="text-[13px]" style={{ color: 'var(--ink-2)' }}>Amazon shows its pages only to you, not to bizopease. Open it on the computer, then press “List in my brand” in Listing Copilot. It brings you back here.</p>}
      {error && <p role="alert" className="text-[13px]" style={{ color: 'var(--bad)' }}>{error}</p>}
      <button type="button" onClick={() => { setPaste(!paste); setError(''); }} className="no-min justify-self-start text-[13px] underline underline-offset-4 py-1" style={{ color: 'var(--ink-2)' }}>{paste ? 'Use a link instead' : 'Paste the text of a listing instead'}</button>
    </section>);
}

function Labelled({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="grid gap-1.5 min-w-0 content-start"><span className="text-[13px]" style={{ color: 'var(--ink-2)' }}>{label}</span>{children}{hint && <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{hint}</span>}</label>;
}

function Review({ id }: { id: number }) {
  const go = useNavigate();
  const { prefix } = useNav();
  const [d, setD] = useState<Listing | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [verticals, setVerticals] = useState<string[]>([]);
  const [accounts, setAccounts] = useState<NonNullable<Options['accounts']>>([]);
  const [busy, setBusy] = useState(false);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const alive = useRef(true);
  const queue = useRef<Promise<unknown>>(Promise.resolve());     // saves run one after another, so none overwrites a newer one
  const call = useCallback(<T,>(m: string, args: any[] = []) => odooCall<T>('mp.new.listing', m, [id, ...args], {}), [id]);
  const step = d?.build.step || '';

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    call<Listing>('open').then(r => alive.current && setD(r)).catch(e => alive.current && setError(e?.message || 'Could not open'));
    odooCall<Options>('mp.new.listing', 'options', [], {}).then(o => { if (alive.current) { setVerticals(o.verticals); setAccounts(o.accounts || []); } }).catch(() => {});
  }, [call]);

  // While AI works: ask every 2.5 s, and load the result once when it stops. A dropped connection just tries again.
  useEffect(() => {
    if (!step) return;
    const t = window.setInterval(async () => {
      try {
        const s = await call<Listing['build']>('status');
        if (!alive.current) return;
        if (!s.step) { const r = await call<Listing>('open'); if (alive.current) setD(r); }
        else if (s.step !== step) setD(x => x && { ...x, build: s });
      } catch { /* try again on the next tick */ }
    }, 2500);
    return () => window.clearInterval(t);
  }, [step, call]);

  const save = useCallback((vals: Record<string, Val>) => {
    const p = queue.current.then(() => call<Listing>('save', [vals])).then(r => { if (alive.current) { setD(r); setError(''); } return r; });
    queue.current = p.catch(() => {});
    return p;
  }, [call]);
  const act = async (fn: () => Promise<Listing | void>) => {
    setBusy(true); setError(''); setNote('');
    try { await queue.current; const r = await fn(); if (r && alive.current) setD(r); } catch (e: any) { if (alive.current) setError(e?.message || 'Could not do that'); }
    if (alive.current) setBusy(false);
  };
  const fill = (again: boolean) => act(async () => { const s = await call<Listing['build']>('build', [again]); setD(x => x && { ...x, build: s }); });
  const category = (v: string) => act(async () => { await call('set_category', [v]); return call<Listing>('open'); });
  const addPhotos = (list: FileList | null) => { const files = [...(list || [])]; if (files.length) act(async () => {
    try { for (const x of files) await call('add_photo', [x.name, await shrink(x)]); }
    finally { const r = await call<Listing>('open'); if (alive.current) setD(r); }      // show the ones that did upload
  }); };
  const approve = () => act(async () => {
    if (document.querySelector('[data-unsaved]')) throw new Error('One change was not saved. Fix the field marked in red first.');
    return call<Listing>('approve');
  });
  const meesho = () => act(async () => {
    const made = await odooCall<number[]>('mp.catalog', 'create_drafts', [[id], ['meesho']], {});
    if (alive.current) setNote(made.length ? 'Saved as a Meesho draft. Open the product in Catalog to edit it.' : 'This product already has a Meesho listing in Catalog.');
  });

  const open = useMemo(() => new Set([...(d?.missing || []), ...(d?.to_check || [])]), [d]);
  const sections = useMemo(() => {
    const m = new Map<string, Field[]>();
    for (const f of d?.fields || []) if (!onlyOpen || open.has(f.label)) m.set(f.section, [...(m.get(f.section) || []), f]);
    const rank = (n: string) => { const i = SECTIONS.indexOf(n); return i < 0 ? SECTIONS.length : i; };
    return [...m].sort((a, b) => rank(a[0]) - rank(b[0]));
  }, [d, onlyOpen, open]);

  if (!d) return <div className="grid gap-4"><PageHeader eyebrow="Catalog" title="New listing" />{error ? <p role="alert" className="text-sm" style={{ color: 'var(--bad)' }}>{error}</p> : <p className="text-sm" role="status" style={{ color: 'var(--ink-3)' }}>Loading</p>}</div>;

  const onlyMeesho = !!d.targets?.length && !d.targets.includes('flipkart');
  const steps = STEPS.filter(([k]) => k === step || (k === 'copy' ? false : k === 'meesho' ? onlyMeesho : k === 'photos' || !onlyMeesho));
  const at = steps.findIndex(([k]) => k === step);
  const approved = d.state === 'queued';
  const left = open.size;
  const val = (n: string) => d.fields.find(f => f.name === n)?.value ?? '';
  const price = Number(val('flipkart_selling_price')) || 0;
  const locked = !!step || busy;
  const working = !!step && !d.filled;          // first fill: nothing to show yet
  const nextField = () => {
    const f = sections.flatMap(([, x]) => x).find(x => open.has(x.label));
    const el = f && document.getElementById(`f-${f.name}`);
    if (!el) { setOnlyOpen(true); return; }
    el.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    (el.matches('input,select,textarea') ? el : el.querySelector<HTMLElement>('input'))?.focus({ preventScroll: true });
  };

  return (
    <div className="grid gap-5 pb-24">
      <PageHeader eyebrow="New listing" title={d.name} actions={[
        { label: 'Fill again with AI', hint: 'Keeps everything you typed or confirmed', icon: Sparkles, onClick: () => fill(false), disabled: locked },
        { label: 'Read photos and top listings again', icon: ImagePlus, onClick: () => fill(true), disabled: locked },
        { label: 'Save as Meesho draft', hint: 'Copies the text, price and photos', onClick: meesho, disabled: locked || !d.filled },
        { label: 'Fixed details per account', onClick: () => go(prefix(`/catalog/defaults${d.account_id ? `?account=${d.account_id}` : ''}`)) },
        { label: 'Start another listing', onClick: () => go(prefix('/catalog/new')) }]} />

      {step && (
        <section role="status" aria-live="polite" className="rounded-[20px] p-5 grid gap-3" style={card}>
          <ol className="grid gap-2.5">{steps.map(([k, l], i) => (
            <li key={k} className="flex items-center gap-3 text-sm" style={{ color: i === at ? 'var(--ink)' : 'var(--ink-3)' }}>
              {i < at ? <Check size={17} style={{ color: 'var(--good)' }} /> : i === at ? <Loader2 size={17} className="animate-spin motion-reduce:animate-none" /> : <span className="w-[17px] h-[17px] rounded-full" style={{ border: '1.5px solid var(--line)' }} />}{l}</li>))}</ol>
          <p className="text-[13px]" style={{ color: 'var(--ink-3)' }}>Usually 1 to 3 minutes. You can leave this page; it keeps going.</p>
        </section>
      )}
      {!step && d.build.error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-sm" style={{ ...card, color: 'var(--bad)' }}><span className="min-w-0 break-words">{d.build.error}</span>
        <button type="button" disabled={busy} onClick={() => fill(false)} className={`h-10 px-4 rounded-xl text-[13px] font-medium ${press}`} style={primary}>Try again</button></div>}
      {error && <p role="alert" className="text-sm" style={{ color: 'var(--bad)' }}>{error}</p>}
      {note && <p role="status" className="text-sm" style={{ color: 'var(--good)' }}>{note}</p>}
      {!onlyMeesho && !d.fields.length && syncNote(d.sync_seen) && <p className="text-[13px]" style={{ color: 'var(--warn)' }}>{syncNote(d.sync_seen)}</p>}

      <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)] items-start">
        <aside className="grid gap-5 min-w-0 lg:sticky lg:top-20">
          <section className="rounded-[20px] p-4 grid gap-3" style={card}>
            <div className="grid grid-cols-4 lg:grid-cols-3 gap-2">
              {d.photos.map((p, i) => <div key={p} className="relative aspect-square rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)', background: '#fff' }}>
                <img src={`/web/image/${p}/256x256`} alt={`Photo ${i + 1}`} loading="lazy" className="w-full h-full object-contain" />
                {!approved && <button type="button" aria-label={`Remove photo ${i + 1}`} disabled={locked} onClick={() => act(async () => { await call('remove_photo', [p]); return call<Listing>('open'); })} className="no-min absolute top-1 right-1 w-7 h-7 rounded-full grid place-items-center disabled:hidden" style={{ background: 'rgba(20,20,20,.72)', color: '#fff' }}><X size={13} /></button>}</div>)}
              {d.photos.length < 10 && <label className="aspect-square rounded-xl grid place-items-center cursor-pointer focus-within:outline focus-within:outline-2" aria-label="Add photos" style={{ border: '1.5px dashed var(--ink-3)', color: 'var(--ink-2)', opacity: locked ? 0.4 : 1 }}><ImagePlus size={19} strokeWidth={1.5} />
                <input type="file" accept="image/*" multiple disabled={locked} className="sr-only" onChange={e => { addPhotos(e.target.files); e.target.value = ''; }} /></label>}
            </div>
            {!!accounts.length && <Labelled label="Flipkart account"><select value={d.account_id || ''} disabled={locked} onChange={e => { const v = Number(e.target.value); act(() => call<Listing>('set_account', [v])); }} className={input} style={inputStyle}>
              <option value="" disabled>Choose</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Labelled>}
            <Labelled label="Category"><select value={d.vertical} disabled={locked} onChange={e => category(e.target.value)} className={input} style={inputStyle}>
              <option value="" disabled>Choose</option>{[...new Set([d.vertical, ...verticals])].filter(Boolean).map(v => <option key={v} value={v}>{nice(v)}</option>)}</select></Labelled>
            {d.filled && <dl className="grid gap-1.5 text-[13px] pt-1">
              <div className="flex justify-between gap-3"><dt style={{ color: 'var(--ink-3)' }}>Expected settlement</dt><dd className="tabular-nums font-medium">{d.settlement ? `about ${inr(d.settlement)}` : 'Not known'}</dd></div>
              {d.margin !== null && !!d.settlement && <div className="flex justify-between gap-3"><dt style={{ color: 'var(--ink-3)' }}>After your cost</dt><dd className="tabular-nums font-medium" style={{ color: d.margin < 0 ? 'var(--bad)' : 'var(--good)' }}>{d.margin < 0 ? '−' : ''}{inr(Math.abs(d.margin))}</dd></div>}
              {!!price && !!d.settlement && <p className="text-xs" style={{ color: 'var(--ink-3)' }}>Estimate from your own listings at a similar price.</p>}
            </dl>}
          </section>
          {d.research && (
            <details className="rounded-[20px] p-4 group" style={card}>
              <summary className="text-sm font-medium cursor-pointer">Keywords and top listings</summary>
              <div className="grid gap-4 pt-3 text-[13px]">
                {d.research.keywords.length ? <ul className="grid gap-1">{d.research.keywords.slice(0, 12).map(k => <li key={k.query} className="flex justify-between gap-3"><span className="min-w-0 break-words">{k.query}</span><span className="tabular-nums" style={{ color: 'var(--ink-3)' }}>{k.volume.toLocaleString('en-IN')}</span></li>)}</ul>
                  : <p style={{ color: 'var(--ink-3)' }}>No saved keywords match this product yet.</p>}
                <ul className="grid gap-2">{d.research.top.map(t => <li key={t.path}><a href={`https://www.flipkart.com${t.path}`} target="_blank" rel="noreferrer" className="hover:underline underline-offset-2">{t.title}</a>
                  <span className="block text-xs" style={{ color: 'var(--ink-3)' }}>{inr(t.price)}{t.rating ? ` · ${t.rating}★ from ${t.ratings.toLocaleString('en-IN')}` : ''}</span></li>)}</ul>
              </div>
            </details>
          )}
        </aside>

        <div className="grid gap-5 min-w-0">
          {!!d.other_brand && !step && <p role="alert" className="rounded-[20px] p-4 text-sm" style={{ ...card, color: 'var(--warn)' }}>The photos show the brand {d.other_brand}, not {d.brand}. Replace those photos before you list it, or it can be refused.</p>}
          {!step && (onlyMeesho || d.targets?.includes('meesho') && approved) && <div className="rounded-[20px] p-4 flex flex-wrap items-center gap-3 text-sm" style={card}><span className="flex-1 basis-[240px]">{d.meesho_state ? 'Meesho has its own title, description and details. Check them there.' : 'The Meesho version is not started yet.'}</span>
            {d.meesho_state ? <Link to={prefix(d.meesho_state === 'queued' ? '/meesho/ready' : '/meesho/review')} className={`h-10 px-4 rounded-xl text-[13px] font-medium inline-flex items-center ${press}`} style={primary}>Open Meesho</Link>
              : <button type="button" disabled={busy} onClick={() => fill(false)} className={`h-10 px-4 rounded-xl text-[13px] font-medium ${press}`} style={primary}>Start it</button>}</div>}
          {!onlyMeesho && !working && !!d.source?.gaps.length && <details className="rounded-[20px] p-4 sm:p-5" style={card}><summary className="text-sm font-medium cursor-pointer">{SITE[d.source.site]} listing says {d.source.gaps.length} {d.source.gaps.length === 1 ? 'thing' : 'things'} yours does not</summary>
            <dl className="grid gap-2 pt-3 text-[13px]">{d.source.gaps.map(g => <div key={g.label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3"><dt style={{ color: 'var(--ink-3)' }}>{g.label}</dt><dd className="break-words">{g.theirs}</dd></div>)}</dl>
            <p className="text-xs pt-3" style={{ color: 'var(--ink-3)' }}>Add the ones that are true for your product. Buyers compare these.</p></details>}
          {!onlyMeesho && !working && d.filled && !!d.fields.length && <Found d={d} />}
          {!onlyMeesho && !d.fields.length && !step && <p className="rounded-[20px] p-8 text-center text-sm" style={{ ...card, color: 'var(--ink-3)' }}>{d.vertical ? 'Flipkart’s fields for this category have not arrived yet. Flipkart Sync brings them when a PC is on.' : 'Choose a category to see Flipkart’s fields.'}</p>}
          {!onlyMeesho && !!d.fields.length && !working && <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]"><span style={{ color: 'var(--ink-2)' }}>{left ? `${d.missing.length} to fill, ${d.to_check.length} to confirm` : 'Everything needed is filled'}</span>
            {(left > 0 || onlyOpen) && <label className="inline-flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} className="w-4 h-4 accent-[var(--ink)]" />Show only these</label>}</div>}
          {onlyOpen && !sections.length && <p className="rounded-[20px] p-8 text-center text-sm" style={{ ...card, color: 'var(--ink-3)' }}>Nothing left to fill or confirm.</p>}
          {!onlyMeesho && !working && <TitlePreview pattern={d.title_pattern || ''} fields={d.fields} />}
          {!onlyMeesho && !working && sections.map(([name, fields]) => (
            <section key={name} className="rounded-[20px] p-4 sm:p-5 grid sm:grid-cols-2 gap-5 items-start" style={card}>
              <h2 className="text-[15px] font-medium sm:col-span-2">{name}</h2>
              {fields.map(f => <FieldRow key={f.name} f={f} locked={!!step} save={save} missing={d.missing.includes(f.label)} />)}
            </section>
          ))}
        </div>
      </div>

      {!onlyMeesho && !!d.fields.length && !step && (
        <div className="fixed inset-x-3 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 z-40 flex items-center gap-3 p-2 pl-4 rounded-2xl shadow-2xl bottom-[calc(env(safe-area-inset-bottom)+84px)] lg:bottom-6" style={{ background: 'var(--ink)', color: 'var(--page)' }}>
          <span className="text-[13px] mr-auto md:min-w-[220px]">{approved ? 'Approved. Not sent to Flipkart yet.' : left ? `${left} ${left === 1 ? 'field' : 'fields'} left` : 'Ready to approve'}</span>
          {approved ? <Check size={18} className="mr-3" /> : left ? <button type="button" onClick={nextField} className={`h-10 px-4 rounded-xl text-[13px] font-medium ${press}`} style={{ background: 'var(--page)', color: 'var(--ink)' }}>Next field</button>
            : <button type="button" disabled={busy} onClick={approve} className={`h-10 px-4 rounded-xl text-[13px] font-medium disabled:opacity-50 ${press}`} style={{ background: 'var(--page)', color: 'var(--ink)' }}>Approve</button>}
        </div>
      )}
    </div>
  );
}

// What the product is first, then price, stock and tax; Flipkart's optional extras come last.
const SECTIONS = ['Identifying Attributes', 'General', 'In the Box', 'Price details', 'Listing information', 'Inventory details', 'Package details', 'Tax details', 'Manufacturing Details', 'Status Details'];
const PACK = [['length', 'Length cm'], ['breadth', 'Breadth cm'], ['height', 'Height cm'], ['weight', 'Weight kg']] as const;

// One Flipkart field. Saves by itself when you leave it; "Looks right" confirms what AI was not sure about.
// The title Flipkart will make: its own pattern for this category, filled with the values below. Parts without a value drop out.
// Can shoppers find it, and does it say what the best sellers say?
function Found({ d }: { d: Listing }) {
  const u = d.search_use, s = d.study;
  const all = u ? u.title.length + u.text.length + u.missed.length : 0;
  if (!all && !s) return null;
  const line = (label: string, list: { query: string; volume: number }[], tone: string) => !!list.length && <div className="grid sm:grid-cols-[140px_minmax(0,1fr)] gap-x-4 gap-y-1"><dt style={{ color: 'var(--ink-3)' }}>{label}</dt>
    <dd className="flex flex-wrap gap-x-4 gap-y-1">{list.map(k => <span key={k.query} style={{ color: tone }}>{k.query} <span className="tabular-nums" style={{ color: 'var(--ink-3)' }}>{k.volume.toLocaleString('en-IN')}</span></span>)}</dd></div>;
  const goTo = (n: string) => { const e = document.getElementById(`f-${n}`); e?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); e?.focus({ preventScroll: true }); };
  return (
    <section className="rounded-[20px] p-4 sm:p-5 grid gap-4 text-[13px]" style={card}>
      {!!all && u && <div className="grid gap-3"><h2 className="text-sm font-medium">{u.title.length ? `The title answers ${u.title.length} of ${all} searches` : 'No common search is in the title'}</h2>
        <dl className="grid gap-2">{line('In the title', u.title, 'var(--ink)')}{line('In the text', u.text, 'var(--ink-2)')}{line('Not used', u.missed, 'var(--ink-3)')}</dl>
        {!!u.missed.length && <p className="text-xs" style={{ color: 'var(--ink-3)' }}>Numbers are searches a week. Use a search only when it is true for your product.</p>}</div>}
      {s && <div className="grid gap-2"><h2 className="text-sm font-medium">Top {s.phrase} listings</h2>
        {s.format && <p style={{ color: 'var(--ink-2)' }}>Usual title order: {s.format}</p>}
        {s.state !== 'done' && <p role="status" style={{ color: 'var(--ink-3)' }}>{s.read} of {s.total} product pages read. Fill again later to use all of them.</p>}
        {!!s.open.length && <div className="flex flex-wrap items-center gap-2"><span style={{ color: 'var(--ink-2)' }}>They fill these, yours are empty</span>
          {s.open.map(o => <button key={o.name} type="button" onClick={() => goTo(o.name)} className={`h-9 px-3 rounded-lg ${press}`} style={{ border: '1px solid var(--line)' }}>{o.label} <span className="tabular-nums" style={{ color: 'var(--ink-3)' }}>{o.share}%</span></button>)}</div>}</div>}
    </section>
  );
}

function titleFrom(pattern: string, fields: Field[]) {
  const say = (n: string) => { const f = fields.find(x => x.name === n); return f ? asText(f.value).split('\n').join(', ').trim() : ''; };
  return pattern
    .replace(/(?:pack|set) of:?\s*\{\{(\w+)\}\}/gi, (m, n) => (Number(say(n)) > 1 ? m : ''))       // Flipkart leaves out "Pack of 1"
    .replace(/\{\{(\w+)\}\}(\s(?:mm|cm|m|A|W|V|ml|l|g|kg|mAh)\b)?/g, (_m, n, unit) => (say(n) ? say(n) + (unit || '') : ''))
    .replace(/compatible with\s*(?=[,)])/gi, '').replace(/\(\s*(?:,\s*)+/g, '(').replace(/,\s*(?=[,)])/g, '').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').trim();
}

function TitlePreview({ pattern, fields }: { pattern: string; fields: Field[] }) {
  const parts = fields.filter(f => f.in_title);
  const title = titleFrom(pattern, fields);
  if (!pattern || !title) return null;
  return (
    <section aria-label="Flipkart title" className="rounded-[20px] p-4 sm:p-5 grid gap-1.5" style={card}>
      <div className="flex items-baseline justify-between gap-3 text-[13px]"><h2 className="font-medium" style={{ color: 'var(--title)' }}>Flipkart title</h2><span className="tabular-nums shrink-0" style={{ color: 'var(--ink-3)' }}>{title.length} characters</span></div>
      <p className="text-[17px] leading-snug break-words">{title}</p>
      <p className="text-[13px]" style={{ color: 'var(--ink-3)' }}>In this category Flipkart makes it from {parts.map(f => f.label).join(', ')}.{pattern.includes('{{brand}}') ? '' : ' It adds the brand in front.'}</p>
    </section>
  );
}

function FieldRow({ f, locked, save, missing }: { f: Field; locked: boolean; save: (v: Record<string, Val>) => Promise<Listing>; missing: boolean }) {
  const pack = f.type === 'ENTITY';
  const saved = pack ? JSON.stringify(f.value || {}) : asText(f.value);
  const [text, setText] = useState(saved);
  const [state, setState] = useState<'' | 'saving' | 'saved'>('');
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const [help, setHelp] = useState(false);
  const base = useRef(saved);
  useEffect(() => { setText(t => (t === base.current ? saved : t)); base.current = saved; }, [saved]);   // never overwrite typing in progress

  const commit = async (next: string, force = false) => {
    if (next === base.current && !force) return;
    setState('saving'); setErr('');
    try {
      const v: Val = pack ? JSON.parse(next) : f.many ? next.split('\n').map(x => x.trim()).filter(Boolean) : next.trim();
      if (pack && PACK.some(([k]) => !(Number((v as any)[k]) > 0))) { setState(''); setErr('Enter all four sizes'); return; }
      const now = (await save({ [f.name]: v })).fields.find(x => x.name === f.name)?.value ?? '';
      const kept = pack ? JSON.stringify(now || {}) : asText(now);
      base.current = kept; setText(t => (t === next ? kept : t));      // show it as saved: "1,200" becomes 1200
      setState('saved'); window.setTimeout(() => setState(s => (s === 'saved' ? '' : s)), 1400);
    } catch (e: any) { setState(''); setErr(e?.message || 'Not saved'); }
  };
  const copy = () => navigator.clipboard?.writeText(f.many ? asText(f.value).split('\n').join(', ') : asText(f.value)).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1200); }).catch(() => setErr('Could not copy'));
  const check = f.from === 'check';
  const long = !!f.max && !f.many && !pack && text.length > f.max;
  const style = { ...inputStyle, ...(f.in_title ? { border: '1px solid var(--title)' } : {}), ...(missing || check ? { border: '1px solid var(--warn)' } : {}) };
  const id = `f-${f.name}`;
  const lines = text ? text.split('\n').filter(Boolean) : [];
  const size = pack ? (() => { try { return JSON.parse(text || '{}'); } catch { return {}; } })() : null;

  return (
    <div className={`grid gap-1.5 min-w-0 ${pack || f.many || f.type === 'LONG_TEXT' || f.name === 'description' ? 'sm:col-span-2' : ''}`}>
      <div className="flex items-center justify-between gap-3 min-h-8">
        <span className="flex items-center min-w-0">
          <label htmlFor={id} className="text-[13px] font-medium" style={f.in_title ? { color: 'var(--title)' } : undefined}>{f.label}{f.in_title && <span className="font-normal"> · in title</span>}{f.required && <span className="font-normal" style={{ color: 'var(--ink-3)' }}> · required</span>}</label>
          {f.help && <button type="button" onClick={() => setHelp(h => !h)} aria-expanded={help} aria-label={`What is ${f.label}?`} className="no-min w-8 h-8 grid place-items-center rounded-lg shrink-0" style={{ color: 'var(--ink-3)' }}><CircleHelp size={14} /></button>}
        </span>
        <span className="flex items-center gap-1 shrink-0 text-xs" style={{ color: 'var(--ink-3)' }} aria-live="polite">
          {state === 'saving' ? 'Saving' : state === 'saved' ? 'Saved' : check ? '' : FROM[f.from] || ''}
          {!isEmpty(f.value) && <button type="button" onClick={copy} aria-label={`Copy ${f.label}`} className="no-min w-8 h-8 grid place-items-center rounded-lg">{copied ? <Check size={14} style={{ color: 'var(--good)' }} /> : <Copy size={13} />}</button>}
        </span>
      </div>
      {help && <p className="text-[13px] break-words" style={{ color: 'var(--ink-2)' }}>{f.help}</p>}
      {pack ? (
        <div id={id} role="group" aria-label={f.label} className="grid grid-cols-2 sm:grid-cols-4 gap-2" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) commit(text); }}>
          {PACK.map(([k, l]) => <label key={k} className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>{l}<input inputMode="decimal" disabled={locked} value={size[k] ?? ''} onChange={e => setText(JSON.stringify({ ...size, [k]: e.target.value.replace(/[^\d.]/g, '') }))} className={input} style={style} /></label>)}
        </div>
      ) : f.allowed.length && f.many ? (
        <div className="grid gap-2">
          {!!lines.length && <div className="flex flex-wrap gap-1.5">{lines.map(v => <button key={v} type="button" disabled={locked} aria-label={`Remove ${v}`} onClick={() => { const n = lines.filter(x => x !== v).join('\n'); setText(n); commit(n); }} className="no-min h-8 pl-3 pr-2 rounded-full text-[13px] inline-flex items-center gap-1" style={{ background: 'var(--raised)' }}>{v}<X size={13} /></button>)}</div>}
          <select id={id} value="" disabled={locked} onChange={e => { const n = [...lines, e.target.value].join('\n'); setText(n); commit(n); }} className={input} style={style}><option value="">Add</option>{f.allowed.filter(a => !lines.includes(a)).map(a => <option key={a} value={a}>{shown(f, a)}</option>)}</select>
        </div>
      ) : f.allowed.length ? (
        <select id={id} value={text} disabled={locked} onChange={e => { setText(e.target.value); commit(e.target.value); }} className={input} style={style}><option value="">Choose</option>{f.allowed.map(a => <option key={a} value={a}>{shown(f, a)}</option>)}</select>
      ) : f.many || f.type === 'LONG_TEXT' || f.name === 'description' ? (
        <textarea id={id} value={text} disabled={locked} onChange={e => setText(e.target.value)} onBlur={() => commit(text)} rows={Math.min(10, Math.max(2, f.name === 'description' ? Math.ceil(text.length / 70) : lines.length + 1))} className="w-full p-3 rounded-xl text-sm focus-visible:outline-[var(--ink)] focus-visible:outline focus-visible:outline-2" style={style} />
      ) : (
        <input id={id} value={text} disabled={locked} inputMode={/INTEGER|NUMBER|DECIMAL/.test(f.type) ? 'decimal' : undefined} onChange={e => setText(e.target.value)} onBlur={() => commit(text)} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }} className={input} style={style} />
      )}
      {!!f.max && f.max <= 200 && !f.many && !f.allowed.length && <span className="text-xs tabular-nums" style={{ color: long ? 'var(--bad)' : 'var(--ink-3)' }}>{long ? `${text.length - f.max} characters too long. Flipkart takes ${f.max}.` : `${text.length} of ${f.max} characters`}</span>}
      {f.many && !f.allowed.length && <span className="text-xs" style={{ color: 'var(--ink-3)' }}>One per line</span>}
      {check && <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]" style={{ color: 'var(--warn)' }}><span className="inline-flex items-center gap-1.5"><AlertCircle size={14} />{f.why || 'Please confirm. AI could not prove this.'}</span>
        <button type="button" disabled={locked || state === 'saving'} onClick={() => commit(text, true)} className={`h-9 px-3 rounded-lg text-[13px] font-medium ${press}`} style={{ border: '1px solid var(--line)', color: 'var(--ink)' }}>Looks right</button></div>}
      {err && <p role="alert" data-unsaved className="text-[13px]" style={{ color: 'var(--bad)' }}>{err}</p>}
    </div>
  );
}
