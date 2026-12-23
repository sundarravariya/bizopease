import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { odooCall } from '../../services/odoo';
import SyncLessons from './MarketplaceSyncLessons';
import SyncTitles, { type TitleFormat } from './MarketplaceSyncTitles';

// Accounts and rules of Marketplace sync: which Flipkart accounts feed Meesho, prices, what happens by itself, and Meesho's fixed details.

interface Rules { titles: TitleFormat[]; supplier: string; off_accounts: number[]; unknown: boolean; price_pct: number | string; price_add: number | string; auto: boolean; auto_min: number | string; auto_max: number | string; details: Record<string, string> }
interface Setup {
  rules: Rules; accounts: { id: number; name: string; on: boolean; seen: number | null; products: number; sold: number; on_meesho: number }[];
  unknown: { products: number; sold: number }; fields: { name: string; label: string; group: string; kind: string; options: [string, string][] }[]; own_brands: string[]; copies: number; label?: { name?: string; address?: string; pincode?: string };
}
const card = { background: 'var(--card)', border: '1px solid var(--line)' } as const;
const box = { background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' } as const;
const input = 'w-full min-w-0 h-11 px-3 rounded-xl text-sm';
const ago = (m: number | null) => m === null ? 'No sync seen since this was added' : m < 10 ? 'PC syncing now' : m < 90 ? `PC last synced ${m} minutes ago` : m < 2880 ? `PC last synced ${Math.round(m / 60)} hours ago` : `PC last synced ${Math.round(m / 1440)} days ago`;

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className="no-min w-[46px] h-7 rounded-full p-[3px] shrink-0 transition-colors duration-150 motion-reduce:transition-none" style={{ background: on ? 'var(--good)' : 'var(--ink-3)' }}>
    <span className="block w-[22px] h-[22px] rounded-full bg-white transition-transform duration-150 motion-reduce:transition-none" style={{ transform: on ? 'translateX(18px)' : 'none' }} /></button>;
}
function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return <section className="rounded-[20px] p-4 sm:p-5 grid gap-4" style={card}><div className="grid gap-0.5"><h2 className="text-[15px] font-medium">{title}</h2>{hint && <p className="text-[13px]" style={{ color: 'var(--ink-3)' }}>{hint}</p>}</div>{children}</section>;
}

export default function SyncRules({ onChange }: { onChange: () => void }) {
  const [data, setData] = useState<Setup | null>(null);
  const [r, setR] = useState<Rules | null>(null);
  const [state, setState] = useState<'' | 'saving' | 'saved'>('');
  const [error, setError] = useState('');
  useEffect(() => { let on = true; odooCall<Setup>('mp.meesho', 'setup', [], {}).then(d => { if (on) { setData(d); setR(d.rules); } }).catch(e => on && setError(e?.message || 'Could not load')); return () => { on = false; }; }, []);
  if (!data || !r) return <p className="text-sm" role={error ? 'alert' : 'status'} style={{ color: error ? 'var(--bad)' : 'var(--ink-3)' }}>{error || 'Loading'}</p>;

  const set = (v: Partial<Rules>) => { setR({ ...r, ...v }); setState(''); setError(''); };
  const detail = (k: string, v: string) => set({ details: { ...r.details, [k]: v } });
  const changed = JSON.stringify(r) !== JSON.stringify(data.rules);
  const save = async () => {
    setState('saving'); setError('');
    try { const d = await odooCall<Setup>('mp.meesho', 'save_setup', [r], {}); setData(d); setR(d.rules); setState('saved'); onChange(); } catch (e: any) { setState(''); setError(e?.message || 'Not saved'); }
  };
  const forget = async (b: string) => { try { await odooCall('mp.meesho', 'forget_brand', [b], {}); setData({ ...data, own_brands: data.own_brands.filter(x => x !== b) }); } catch (e: any) { setError(e?.message || 'Not removed'); } };
  const num = (k: 'price_pct' | 'price_add' | 'auto_min' | 'auto_max', label: string) => <label className="grid gap-1.5 text-[13px]" style={{ color: 'var(--ink-2)' }}>{label}
    <input inputMode="decimal" value={r[k]} onChange={e => set({ [k]: e.target.value.replace(k.startsWith('auto') ? /\D/g : /[^\d.-]/g, '') })} className={input} style={box} /></label>;
  const sample = Math.max(0, Math.round(300 * (1 + (Number(r.price_pct) || 0) / 100) + (Number(r.price_add) || 0)));
  const groups = [...new Set(data.fields.map(f => f.group))];

  return (
    <div className="grid gap-5">
      <fieldset disabled={state === 'saving'} className="grid gap-5 min-w-0">
        <Section title="Flipkart accounts" hint="Products from every account that is on go to your one Meesho account.">
          <ul className="grid gap-4">
            {data.accounts.filter(a => a.products).map(a => { const on = !r.off_accounts.includes(a.id); return (
              <li key={a.id} className="flex items-center gap-3"><span className="grid gap-0.5 flex-1 min-w-0"><span className="text-sm font-medium">{a.name}</span>
                <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{a.products} products · {a.sold} sold in 30 days · {a.on_meesho} on Meesho</span><span className="text-xs" style={{ color: 'var(--ink-3)' }}>{ago(a.seen)}</span></span>
                <Switch label={`List ${a.name} products on Meesho`} on={on} onChange={v => set({ off_accounts: v ? r.off_accounts.filter(i => i !== a.id) : [...r.off_accounts, a.id] })} /></li>); })}
            {!!data.unknown.products && <li className="flex items-center gap-3"><span className="grid gap-0.5 flex-1 min-w-0"><span className="text-sm font-medium">Account not known</span><span className="text-xs" style={{ color: 'var(--ink-3)' }}>{data.unknown.products} products without a sale yet, so the account cannot be told</span></span>
              <Switch label="List products whose account is not known" on={r.unknown} onChange={v => set({ unknown: v })} /></li>}
          </ul>
          {!!data.copies && <p className="text-xs" style={{ color: 'var(--ink-3)' }}>{data.copies} Shopsy copies and repeated SKUs are joined to their main product, so nothing is listed twice.</p>}
        </Section>
        <Section title="Meesho account" hint="You sign in to Meesho in your own browser. bizopease never sees that password.">
          <label className="grid gap-1.5 text-[13px] sm:max-w-sm" style={{ color: 'var(--ink-2)' }}>Name shown in Meesho Supplier Hub<input value={r.supplier} maxLength={60} placeholder="Robifel Co" onChange={e => set({ supplier: e.target.value })} className={input} style={box} /></label>
        </Section>
        <Section title="Price on Meesho" hint="Starts from the Flipkart price and never goes above the MRP. You can change it on each product.">
          <div className="grid grid-cols-2 gap-3 sm:max-w-sm">{num('price_pct', 'Add or cut %')}{num('price_add', 'Then add or cut ₹')}</div>
          <p className="text-[13px] tabular-nums" style={{ color: 'var(--ink-2)' }}>₹300 on Flipkart becomes ₹{sample.toLocaleString('en-IN')} on Meesho</p>
        </Section>
        <Section title="Preferred titles" hint="AI follows these for new Flipkart and Meesho titles when they fit, and leaves out what it does not know. Leave the product type empty for everything else.">
          <SyncTitles rows={r.titles || []} onChange={titles => set({ titles })} />
        </Section>
        <Section title="Prepare best sellers by itself" hint="Once a day. They wait under To review, and nothing goes to Meesho without your approval.">
          <div className="flex items-center gap-3"><span className="text-sm flex-1">Prepare missing products every day</span><Switch label="Prepare missing products every day" on={r.auto} onChange={v => set({ auto: v })} /></div>
          {r.auto && <div className="grid grid-cols-2 gap-3 sm:max-w-sm">{num('auto_min', 'Sold in 30 days, at least')}{num('auto_max', 'Products a day, at most')}</div>}
        </Section>
        {groups.map((g, gi) => (
          <Section key={g} title={gi ? 'Other details' : g} hint={gi ? 'Used when a product has none of its own.' : 'One set for your Meesho account. Meesho requires all of them for some categories.'}>
            {!gi && !r.details.maker_name && data.label?.name && <div className="grid gap-1.5 justify-items-start"><button type="button" onClick={() => set({ details: { ...r.details, ...Object.fromEntries(['maker', 'packer', 'importer'].flatMap(w => (['name', 'address', 'pincode'] as const).map(k => [`${w}_${k}`, data.label?.[k] || '']))) } })} className="h-10 px-3 rounded-xl text-[13px]" style={card}>Use the address on my product labels</button>
              <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{data.label.name}, {data.label.address}, {data.label.pincode}. Change any that is not right, then save.</span></div>}
            {!gi && r.details.maker_name && <button type="button" onClick={() => set({ details: { ...r.details, ...Object.fromEntries(['packer', 'importer'].flatMap(w => ['name', 'address', 'pincode'].map(k => [`${w}_${k}`, r.details[`maker_${k}`] || '']))) } })} className="justify-self-start h-10 px-3 rounded-xl text-[13px]" style={card}>Use manufacturer for packer and importer</button>}
            <div className={`grid gap-4 ${gi ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>{data.fields.filter(f => f.group === g).map(f => (
              <label key={f.name} className="grid gap-1.5 text-[13px] min-w-0" style={{ color: 'var(--ink-2)' }}>{f.label}
                {f.kind === 'choice' ? <select value={r.details[f.name] || ''} onChange={e => detail(f.name, e.target.value)} className={input} style={box}><option value="">Not set</option>{f.options.map(([o, l]) => <option key={o} value={o}>{l}</option>)}</select>
                  : <input value={r.details[f.name] || ''} inputMode={f.kind === 'text' && f.name !== 'hsn' ? 'text' : 'numeric'} onChange={e => detail(f.name, f.kind === 'pin' ? e.target.value.replace(/\D/g, '').slice(0, 6) : f.kind === 'whole' || f.name === 'hsn' ? e.target.value.replace(/\D/g, '') : e.target.value)} className={input} style={box} />}</label>))}</div>
          </Section>))}
        {!!data.own_brands.length && <Section title="Your brands" hint="Photos of these brands may be copied to Meesho.">
          <ul className="flex flex-wrap gap-2">{data.own_brands.map(b => <li key={b} className="h-10 pl-3 pr-1 rounded-xl text-[13px] inline-flex items-center gap-1" style={card}>{b}<button type="button" onClick={() => forget(b)} className="h-8 px-2 rounded-lg" style={{ color: 'var(--ink-3)' }} aria-label={`Remove ${b}`}>Remove</button></li>)}</ul></Section>}
      </fieldset>
      <SyncLessons />
      {error && <p role="alert" className="text-sm" style={{ color: 'var(--bad)' }}>{error}</p>}
      {(changed || state) && <div role="status" className="fixed inset-x-3 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 z-40 flex items-center gap-3 p-2 pl-4 rounded-2xl shadow-2xl bottom-[calc(env(safe-area-inset-bottom)+84px)] lg:bottom-6" style={{ background: 'var(--ink)', color: 'var(--page)' }}>
        <span className="text-[13px] mr-auto md:min-w-[200px] py-2.5">{state === 'saved' && !changed ? 'Saved' : 'You have changes'}</span>
        {changed && <button type="button" disabled={state === 'saving'} onClick={save} className="h-10 px-4 rounded-xl text-[13px] font-medium inline-flex items-center gap-2 active:scale-[0.97] transition-transform duration-100 motion-reduce:transition-none" style={{ background: 'var(--page)', color: 'var(--ink)' }}>{state === 'saving' && <Loader2 size={15} className="animate-spin motion-reduce:animate-none" />}Save</button>}</div>}
    </div>);
}
