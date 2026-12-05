import { useCallback, useEffect, useMemo, useState } from 'react';
import ScanButton from '../ui/ScanButton';
import { odooCall } from '../../services/odoo';
import { Search, Sparkles, X, Check, ExternalLink, FolderInput } from 'lucide-react';

// Catalog: one product, every marketplace. Products come from Flipkart's listing file and from the new-products
// folder on the listing PC. "List elsewhere" suggests products selling on Flipkart that are missing on another
// marketplace, with the expected margin there; pick one or many and drafts are created. Drafts are written with AI,
// reviewed here, then approved; the PC app submits them once that marketplace's connector is switched on.

const MPS: [string, string][] = [['flipkart', 'Flipkart'], ['meesho', 'Meesho'], ['myntra', 'Myntra'], ['snapdeal', 'Snapdeal'], ['amazon', 'Amazon'], ['shopify', 'Shopify']];
const MP = Object.fromEntries(MPS);
const STATE: Record<string, [string, string]> = {
  draft: ['Draft', 'var(--ink-3)'], review: ['Ready to review', 'var(--warn)'], queued: ['Approved', 'var(--accent-text)'],
  submitted: ['Submitted', 'var(--ink-2)'], live: ['Live', 'var(--good)'], rejected: ['Rejected', 'var(--bad)'], inactive: ['Inactive', 'var(--ink-3)'],
};
const inr = (n: number | null | undefined) => n === null || n === undefined ? '–' : '₹' + Math.round(n).toLocaleString('en-IN');
const box = { background: 'var(--card)', border: '1px solid var(--line)' } as const;
const field = 'w-full h-10 px-3 rounded-[10px] text-sm outline-none';
const fieldStyle = { background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' } as const;

function Pill({ s }: { s: string }) {
  const [l, c] = STATE[s] || [s, 'var(--ink-3)'];
  return <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full" style={{ background: c }} />{l}</span>;
}

export default function Catalog() {
  const [tab, setTab] = useState<'products' | 'review' | 'elsewhere' | 'settings'>('products');
  const [ov, setOv] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<any>(null);
  const [mpTab, setMpTab] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState('meesho');
  const [sugg, setSugg] = useState<any[]>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [settings, setSettings] = useState<any>(null);
  const [ai, setAi] = useState<any>(null);
  const [aiForm, setAiForm] = useState({ url: '', key: '', model: '' });

  const loadOv = useCallback(() => odooCall('mp.catalog', 'overview', [], {}).then((o: any) => { setOv(o); setSettings(o.settings); }).catch(e => setMsg({ ok: false, t: e?.message })), []);
  const loadRows = useCallback(() => odooCall<any>('mp.catalog', 'products_for_ui', [q, false, 120, 0], {}).then(r => { setRows(r.rows); setTotal(r.total); }), [q]);
  useEffect(() => { loadOv(); odooCall('mp.catalog', 'ai_status', [], {}).then(setAi).catch(() => {}); }, [loadOv]);
  useEffect(() => { const t = setTimeout(loadRows, 250); return () => clearTimeout(t); }, [loadRows]);
  useEffect(() => { if (tab === 'elsewhere') { setSugg([]); setPicked(new Set()); odooCall<any[]>('mp.catalog', 'suggestions', [target], {}).then(setSugg).catch(e => setMsg({ ok: false, t: e?.message })); } }, [tab, target]);

  const review = useMemo(() => rows.filter(r => Object.values(r.listings).some((l: any) => ['draft', 'review'].includes(l.state))), [rows]);
  const openProduct = async (id: number, mp = '') => {
    const d = await odooCall<any>('mp.catalog', 'product_detail', [id], {});
    setOpen(d); setMpTab(mp || d.listings.find((l: any) => ['review', 'draft'].includes(l.state))?.marketplace || d.listings[0]?.marketplace || '');
  };
  const listing = open?.listings.find((l: any) => l.marketplace === mpTab);
  const setL = (k: string, v: any) => setOpen((o: any) => ({ ...o, listings: o.listings.map((l: any) => l.marketplace === mpTab ? { ...l, [k]: v } : l) }));

  const act = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ ok: true, t: ok }); } catch (e: any) { setMsg({ ok: false, t: e?.message || 'Failed' }); }
    setBusy(false);
  };
  const saveListing = () => act(() => odooCall('mp.catalog', 'save_listing', [listing.id, { title: listing.title, bullets: listing.bullets, description: listing.description, keywords: listing.keywords, price: Number(listing.price) || 0, mrp: Number(listing.mrp) || 0 }], {}).then(() => openProduct(open.id, mpTab)), 'Saved');
  const aiDraft = () => act(() => odooCall('mp.catalog', 'ai_draft', [[listing.id]], {}).then(() => openProduct(open.id, mpTab)), 'Drafted with AI. Read it before approving');
  const approve = () => act(() => odooCall('mp.catalog', 'save_listing', [listing.id, { title: listing.title, bullets: listing.bullets, description: listing.description, keywords: listing.keywords, price: Number(listing.price) || 0 }], {})
    .then(() => odooCall('mp.catalog', 'set_state', [[listing.id], 'queued'], {})).then(() => { openProduct(open.id, mpTab); loadRows(); loadOv(); }), 'Approved. It is submitted when the marketplace connector is on');
  const addMp = (m: string) => act(() => odooCall('mp.catalog', 'create_drafts', [[open.id], [m]], {}).then(() => openProduct(open.id, m)), `${MP[m]} draft created`);

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1"><h1 className="text-[32px] font-medium tracking-[-0.02em]">Catalog</h1>
          <p className="text-sm" style={{ color: 'var(--ink-2)' }}>{ov ? `${ov.products.toLocaleString('en-IN')} products · ${ov.new_products} new from the folder · ${ov.to_review} drafts to review` : 'Loading'}</p></div>
        <div className="flex gap-2">
          <button type="button" onClick={() => act(() => odooCall('mp.catalog', 'import_flipkart', [], {}).then(() => { loadOv(); loadRows(); }), 'Flipkart listings brought in')} disabled={busy}
            className="h-10 px-4 rounded-xl inline-flex items-center gap-2 text-[13px] font-medium" style={{ border: '1px solid var(--line)', background: 'var(--card)' }}><FolderInput size={15} strokeWidth={1.6} />Refresh from Flipkart</button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        {MPS.map(([k, l]) => {
          const b = ov?.by_marketplace?.[k] || {};
          const on = settings?.enabled?.includes(k);
          return (
            <div key={k} className="rounded-2xl p-4 grid gap-1" style={box}>
              <span className="flex items-center justify-between text-[13px]">{l}<span className="text-[11px]" style={{ color: on ? 'var(--good)' : 'var(--ink-3)' }}>{on ? 'On' : 'Off'}</span></span>
              <span className="text-2xl font-medium tabular-nums">{(b.live || 0).toLocaleString('en-IN')}</span>
              <span className="text-xs" style={{ color: 'var(--ink-3)' }}>live · {(b.draft || 0) + (b.review || 0)} drafts{b.queued ? ` · ${b.queued} approved` : ''}</span>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {([['products', 'Products'], ['review', `To review${ov?.to_review ? ' ' + ov.to_review : ''}`], ['elsewhere', 'List elsewhere'], ['settings', 'Settings']] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className="h-8 px-3 rounded-lg text-[13px] font-medium"
              style={tab === k ? { background: 'var(--primary-bg)', color: 'var(--primary-ink)' } : { color: 'var(--ink-2)' }}>{l}</button>
          ))}
        </div>
        {(tab === 'products' || tab === 'review') && (
          <label className="flex items-center gap-2 h-10 px-3 rounded-xl min-w-[260px]" style={box}><Search size={16} strokeWidth={1.6} style={{ color: 'var(--ink-3)' }} />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Name, SKU or FSN" aria-label="Search products" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
            <ScanButton className="!w-8 !h-8 -mr-1.5" size={16} onScan={setQ} label="Scan product barcode" /></label>
        )}
      </div>
      {msg && !open && <p className="text-sm" style={{ color: msg.ok ? 'var(--good)' : 'var(--bad)' }}>{msg.t}</p>}

      {(tab === 'products' || tab === 'review') && (
        <div className="rounded-[20px] overflow-hidden" style={box}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-[13px]">
              <thead><tr className="text-left text-xs" style={{ color: 'var(--ink-3)' }}><th className="font-normal px-4 py-3">Product</th>{MPS.map(([k, l]) => <th key={k} className="font-normal">{l}</th>)}</tr></thead>
              <tbody>
                {(tab === 'review' ? review : rows).map(r => (
                  <tr key={r.id} onClick={() => openProduct(r.id)} className="cursor-pointer hover:bg-[var(--raised)]" style={{ borderTop: '1px solid var(--line)' }}>
                    <td className="px-4 py-2.5"><span className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-lg overflow-hidden shrink-0" style={{ background: '#fff', border: '1px solid var(--line)' }}>{r.image && <img src={r.image} alt="" className="w-full h-full object-contain" referrerPolicy="no-referrer" loading="lazy" />}</span>
                      <span className="grid min-w-0"><span className="font-mono text-xs truncate">{r.sku || r.fsn}</span><span className="text-xs truncate max-w-[340px]" style={{ color: 'var(--ink-3)' }}>{r.name}{r.variants ? ` · ${r.variants} variants` : ''}</span></span></span></td>
                    {MPS.map(([k]) => <td key={k}>{r.listings[k] ? <Pill s={r.listings[k].state} /> : <span style={{ color: 'var(--ink-3)' }}>–</span>}</td>)}
                  </tr>
                ))}
                {(tab === 'review' ? review : rows).length === 0 && <tr><td colSpan={7} className="py-10 text-center" style={{ color: 'var(--ink-3)' }}>{tab === 'review' ? 'No drafts waiting. New product folders and List elsewhere create them' : 'No products match'}</td></tr>}
              </tbody>
            </table>
          </div>
          {tab === 'products' && <div className="px-4 py-3 text-xs" style={{ color: 'var(--ink-3)', borderTop: '1px solid var(--line)' }}>{rows.length} of {total.toLocaleString('en-IN')}</div>}
        </div>
      )}

      {tab === 'elsewhere' && (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px]" style={{ color: 'var(--ink-2)' }}>Selling on Flipkart, not yet on</span>
            <div role="group" className="flex rounded-[10px] p-[3px]" style={{ background: 'var(--raised)' }}>
              {MPS.filter(([k]) => k !== 'flipkart').map(([k, l]) => (
                <button key={k} type="button" onClick={() => setTarget(k)} className="h-8 px-3 rounded-lg text-xs font-medium"
                  style={target === k ? { background: 'var(--card)', color: 'var(--ink)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' } : { color: 'var(--ink-2)' }}>{l}</button>
              ))}
            </div>
            <span className="flex-1" />
            <button type="button" disabled={!picked.size || busy} onClick={() => act(() => odooCall('mp.catalog', 'create_drafts', [[...picked], [target]], {}).then(() => { setPicked(new Set()); setTab('review'); loadRows(); loadOv(); }), `${picked.size} ${MP[target]} drafts created`)}
              className="h-10 px-4 rounded-xl text-[13px] font-medium disabled:opacity-40" style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>List {picked.size || ''} on {MP[target]}</button>
          </div>
          <p className="text-xs" style={{ color: 'var(--ink-3)' }}>Expected settlement uses the {MP[target]} fees in Settings; margin needs a cost price. Sorted by units × margin, last 30 days.</p>
          <div className="rounded-[20px] overflow-hidden" style={box}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-[13px]">
                <thead><tr className="text-left text-xs" style={{ color: 'var(--ink-3)' }}>
                  <th className="px-4 py-3 w-10"><input type="checkbox" aria-label="Select all" checked={!!sugg.length && picked.size === sugg.length} onChange={e => setPicked(e.target.checked ? new Set(sugg.map(s => s.id)) : new Set())} /></th>
                  <th className="font-normal">Product</th><th className="font-normal text-right">Units, 30 days</th><th className="font-normal text-right">Return rate</th><th className="font-normal text-right">Price</th><th className="font-normal text-right">Expected settlement</th><th className="font-normal text-right pr-4">Margin</th></tr></thead>
                <tbody>
                  {sugg.map(s => (
                    <tr key={s.id} style={{ borderTop: '1px solid var(--line)' }}>
                      <td className="px-4 py-2.5"><input type="checkbox" aria-label={`Select ${s.sku}`} checked={picked.has(s.id)} onChange={e => setPicked(p => { const n = new Set(p); e.target.checked ? n.add(s.id) : n.delete(s.id); return n; })} /></td>
                      <td><button type="button" onClick={() => openProduct(s.id)} className="grid text-left"><span className="font-mono text-xs">{s.sku || s.fsn}</span><span className="text-xs truncate max-w-[300px]" style={{ color: 'var(--ink-3)' }}>{s.name}</span></button></td>
                      <td className="text-right font-mono">{s.units}</td><td className="text-right font-mono">{s.return_rate}%</td><td className="text-right font-mono">{inr(s.price)}</td>
                      <td className="text-right font-mono">{inr(s.settlement)}</td>
                      <td className="text-right font-mono pr-4" style={{ color: s.margin !== null && s.margin < 0 ? 'var(--bad)' : undefined }}>{s.has_cost ? `${inr(s.margin)} · ${s.margin_pct}%` : 'add cost'}</td>
                    </tr>
                  ))}
                  {!sugg.length && <tr><td colSpan={7} className="py-10 text-center" style={{ color: 'var(--ink-3)' }}>Loading suggestions</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'settings' && settings && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-[20px] p-5 grid gap-4" style={box}>
            <h2 className="text-[17px] font-medium">Marketplaces and fees</h2>
            <p className="text-xs -mt-2" style={{ color: 'var(--ink-3)' }}>Used for the expected settlement on other marketplaces. Flipkart uses its own settlement calculator. Check each marketplace's rate card for your category.</p>
            <div className="grid gap-2">
              {MPS.map(([k, l]) => (
                <div key={k} className="grid grid-cols-[110px_repeat(3,minmax(0,1fr))] gap-2 items-center">
                  <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={settings.enabled.includes(k)} onChange={e => setSettings((s: any) => ({ ...s, enabled: e.target.checked ? [...s.enabled, k] : s.enabled.filter((x: string) => x !== k) }))} />{l}</label>
                  {(['commission_pct', 'fixed', 'shipping'] as const).map(f => (
                    <label key={f} className="grid gap-0.5 text-[11px]" style={{ color: 'var(--ink-3)' }}>{f === 'commission_pct' ? 'Commission %' : f === 'fixed' ? 'Fixed ₹' : 'Shipping ₹'}
                      <input type="number" value={settings.fees[k]?.[f] ?? 0} onChange={e => setSettings((s: any) => ({ ...s, fees: { ...s.fees, [k]: { ...s.fees[k], [f]: Number(e.target.value) } } }))} className="h-9 px-2 rounded-lg text-[13px]" style={fieldStyle} /></label>
                  ))}
                </div>
              ))}
            </div>
            <label className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>Target margin %
              <input type="number" value={settings.target_margin_pct} onChange={e => setSettings((s: any) => ({ ...s, target_margin_pct: Number(e.target.value) }))} className={field} style={fieldStyle} /></label>
            <button type="button" disabled={busy} onClick={() => act(() => odooCall('mp.catalog', 'set_settings', [settings], {}).then(loadOv), 'Settings saved')} className="justify-self-start h-10 px-4 rounded-xl text-[13px] font-medium" style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>Save</button>
          </section>
          <section className="rounded-[20px] p-5 grid gap-4 content-start" style={box}>
            <h2 className="text-[17px] font-medium">AI for listings and claims</h2>
            <p className="text-sm" style={{ color: 'var(--ink-2)' }}>{ai?.ready ? `Using ${ai.model} at ${ai.provider.replace(/^https?:\/\//, '').split('/')[0]}.` : 'No AI key yet.'} Any OpenAI-compatible service works: Groq (api.groq.com/openai/v1/chat/completions), Google AI Studio (generativelanguage.googleapis.com/v1beta/openai/chat/completions) or OpenRouter.</p>
            <label className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>Chat completions URL<input value={aiForm.url} onChange={e => setAiForm(f => ({ ...f, url: e.target.value }))} placeholder={ai?.provider || 'https://api.groq.com/openai/v1/chat/completions'} className={field} style={fieldStyle} /></label>
            <label className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>API key<input type="password" value={aiForm.key} onChange={e => setAiForm(f => ({ ...f, key: e.target.value }))} placeholder={ai?.ready ? 'Saved; type to replace' : 'Paste the key'} className={field} style={fieldStyle} autoComplete="off" /></label>
            <label className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>Model<input value={aiForm.model} onChange={e => setAiForm(f => ({ ...f, model: e.target.value }))} placeholder={ai?.model || 'llama-3.3-70b-versatile'} className={field} style={fieldStyle} /></label>
            <button type="button" disabled={busy} onClick={() => act(() => odooCall('mp.catalog', 'set_ai', [aiForm.url, aiForm.key, aiForm.model], {}).then(r => { setAi(r); setAiForm({ url: '', key: '', model: '' }); }), 'AI settings saved')} className="justify-self-start h-10 px-4 rounded-xl text-[13px] font-medium" style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>Save AI settings</button>
          </section>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-[60] flex justify-end" style={{ background: 'rgba(0,0,0,.3)' }} onClick={() => setOpen(null)}>
          <div onClick={e => e.stopPropagation()} className="h-full w-full sm:max-w-[640px] overflow-y-auto" style={{ background: 'var(--page)', borderLeft: '1px solid var(--line)' }}>
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-3" style={{ background: 'var(--page)', borderBottom: '1px solid var(--line)' }}>
              <div className="min-w-0"><div className="font-mono text-sm truncate">{open.sku || open.fsn}</div><div className="text-xs truncate" style={{ color: 'var(--ink-3)' }}>{open.name}</div></div>
              <button type="button" aria-label="Close" onClick={() => setOpen(null)} className="w-9 h-9 rounded-lg grid place-items-center"><X size={18} /></button>
            </div>
            <div className="p-5 grid gap-5">
              {open.images.length > 0 && (
                <div className="flex gap-2 overflow-x-auto">{open.images.map((im: any) => <img key={im.id} src={`/web/image/${im.id}/160x160`} alt={im.name} className="w-20 h-20 rounded-xl object-cover shrink-0" style={{ border: '1px solid var(--line)' }} />)}</div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[13px]">
                {[['MRP', inr(open.mrp)], ['Cost', open.cost ? inr(open.cost) : 'not set'], ['Variants', open.variants.length || '–'], ['Folder', open.folder ? open.folder.split(/[\\/]/).pop() : '–']].map(([k, v]) => (
                  <div key={String(k)} className="rounded-xl p-3 grid" style={box}><span className="text-xs" style={{ color: 'var(--ink-3)' }}>{k}</span><span className="truncate">{v}</span></div>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {open.listings.map((l: any) => (
                  <button key={l.id} type="button" onClick={() => setMpTab(l.marketplace)} className="h-9 px-3 rounded-lg text-[13px] inline-flex items-center gap-2"
                    style={mpTab === l.marketplace ? { background: 'var(--primary-bg)', color: 'var(--primary-ink)' } : box}>{MP[l.marketplace]}<Pill s={l.state} /></button>
                ))}
                {MPS.filter(([k]) => !open.listings.some((l: any) => l.marketplace === k)).map(([k, l]) => (
                  <button key={k} type="button" disabled={busy} onClick={() => addMp(k)} className="h-9 px-3 rounded-lg text-[13px]" style={{ border: '1px dashed var(--line)', color: 'var(--ink-2)' }}>+ {l}</button>
                ))}
              </div>
              {listing && (
                <section className="grid gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: 'var(--ink-3)' }}>
                    <span>Expected settlement {inr(listing.settlement_est)} · margin {open.cost ? inr(listing.margin_est) : 'needs a cost price'}</span>
                    {listing.url && <a href={listing.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1">Open on {MP[listing.marketplace]}<ExternalLink size={12} /></a>}
                  </div>
                  {listing.reject_reason && <p className="text-sm" style={{ color: 'var(--bad)' }}>Rejected: {listing.reject_reason}</p>}
                  {listing.ai_error && <p className="text-xs" style={{ color: 'var(--bad)' }}>AI: {listing.ai_error}</p>}
                  <label className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>Title · {(listing.title || '').length} characters
                    <input value={listing.title} onChange={e => setL('title', e.target.value)} className={field} style={fieldStyle} /></label>
                  <label className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>Key features, one per line
                    <textarea rows={5} value={listing.bullets} onChange={e => setL('bullets', e.target.value)} className="w-full px-3 py-2 rounded-[10px] text-sm leading-relaxed" style={fieldStyle} /></label>
                  <label className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>Description
                    <textarea rows={5} value={listing.description} onChange={e => setL('description', e.target.value)} className="w-full px-3 py-2 rounded-[10px] text-sm leading-relaxed" style={fieldStyle} /></label>
                  <label className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>Search keywords
                    <input value={listing.keywords} onChange={e => setL('keywords', e.target.value)} className={field} style={fieldStyle} /></label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>Selling price<input type="number" value={listing.price} onChange={e => setL('price', e.target.value)} className={field} style={fieldStyle} /></label>
                    <label className="grid gap-1 text-xs" style={{ color: 'var(--ink-3)' }}>MRP<input type="number" value={listing.mrp} onChange={e => setL('mrp', e.target.value)} className={field} style={fieldStyle} /></label>
                  </div>
                  {msg && <p className="text-sm" style={{ color: msg.ok ? 'var(--good)' : 'var(--bad)' }}>{msg.t}</p>}
                  {listing.state !== 'live' && (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={busy} onClick={approve} className="h-11 px-5 rounded-xl inline-flex items-center gap-2 text-sm font-medium disabled:opacity-40" style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}><Check size={16} />Approve</button>
                      <button type="button" disabled={busy || !ai?.ready} onClick={aiDraft} className="h-11 px-4 rounded-xl inline-flex items-center gap-2 text-sm disabled:opacity-40" style={box}><Sparkles size={16} strokeWidth={1.6} />{busy ? 'Working' : 'Write with AI'}</button>
                      <button type="button" disabled={busy} onClick={saveListing} className="h-11 px-4 rounded-xl text-sm" style={box}>Save</button>
                    </div>
                  )}
                </section>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
