import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { odooCall } from '../../services/odoo';
import { PageHeader, Segmented } from '../ui/Page';

// Details that never change for a Flipkart account. Set once here, saved on the server, used by every new listing.

type Pack = Record<string, string | number>;
type Data = Record<string, string | Pack>;
interface Spec { name: string; label: string; group: string; kind: 'choice' | 'whole' | 'number' | 'text' | 'long' | 'words' | 'package'; options: [string, string][] }
interface Account { id: number; name: string; data: Data }

const input = 'w-full min-w-0 h-11 px-3 rounded-xl text-sm focus-visible:outline-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 disabled:opacity-60';
const box = { background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' } as const;
const PACK = [['length', 'Length cm'], ['breadth', 'Breadth cm'], ['height', 'Height cm'], ['weight', 'Weight kg']] as const;
const HINT: Record<string, string> = {
  Selling: 'You can still change any of these on a single listing.',
  Tax: 'Used until a category has its own. The HSN and tax code you approve for a category are kept for it.',
  Meesho: 'Meesho asks for these separately, and requires all of them for some categories such as nail polish.',
};
const names = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; } })();
const word = (f: Spec, code: string, text: string) => { if (f.name !== 'country_of_origin') return text; try { return names?.of(code) || text; } catch { return text; } };
const same = (a: Data, b: Data) => { const flat = (d: Data) => JSON.stringify(Object.keys(d).sort().filter(k => d[k] !== '').map(k => [k, typeof d[k] === 'object' ? PACK.map(([p]) => String((d[k] as Pack)[p] ?? '')) : String(d[k])])); return flat(a) === flat(b); };

export default function ListingDefaults() {
  const [params, setParams] = useSearchParams();
  const [spec, setSpec] = useState<Spec[]>([]);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [edit, setEdit] = useState<Record<number, Data>>({});      // per account, so switching keeps what was typed
  const [state, setState] = useState<'' | 'saving' | 'saved'>('');
  const [error, setError] = useState('');

  useEffect(() => {
    let on = true;
    odooCall<{ fields: Spec[]; accounts: Account[] }>('mp.new.listing', 'account_defaults', [], {})
      .then(r => { if (on) { setSpec(r.fields); setAccounts(r.accounts); } }).catch(e => on && setError(e?.message || 'Could not load'));
    return () => { on = false; };
  }, []);

  const account = accounts?.find(a => a.id === Number(params.get('account'))) || accounts?.[0];
  const data: Data = account ? edit[account.id] ?? account.data : {};
  const changed = !!account && !same(data, account.data);
  const groups = useMemo(() => [...new Set(spec.map(f => f.group))].map(g => [g, spec.filter(f => f.group === g)] as const), [spec]);
  const others = (accounts || []).filter(a => a.id !== account?.id && Object.keys(a.data).length);
  const put = (next: Data) => { if (account) { setEdit(x => ({ ...x, [account.id]: next })); setState(''); setError(''); } };
  const set = (k: string, v: string | Pack) => put({ ...data, [k]: v });

  const save = async () => {
    if (!account) return;
    setState('saving'); setError('');
    try {
      const kept = await odooCall<Data>('mp.new.listing', 'save_account_defaults', [account.id, data], {});
      setAccounts(l => (l || []).map(a => (a.id === account.id ? { ...a, data: kept } : a)));
      setEdit(x => { const n = { ...x }; delete n[account.id]; return n; });
      setState('saved');
    } catch (e: any) { setState(''); setError(e?.message || 'Not saved'); }
  };

  return (
    <div className="grid gap-5 max-w-[860px] w-full mx-auto pb-24">
      <PageHeader eyebrow="Catalog" title="Fixed listing details" subtitle="Set once per Flipkart account. Every new listing starts with these." />
      {!accounts && !error && <p role="status" className="text-sm" style={{ color: 'var(--ink-3)' }}>Loading</p>}
      {accounts && !account && <p className="text-sm" style={{ color: 'var(--ink-3)' }}>No Flipkart account is set up yet.</p>}
      {account && <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented label="Flipkart account" value={account.id} onChange={v => { setParams({ account: String(v) }, { replace: true }); setState(''); setError(''); }}
            options={accounts!.map(a => ({ value: a.id, label: edit[a.id] && !same(edit[a.id], a.data) ? `${a.name} (not saved)` : a.name }))} />
          {!!others.length && <select value="" disabled={state === 'saving'} aria-label="Copy from another account" onChange={e => { const a = others.find(x => x.id === Number(e.target.value)); if (a) put({ ...a.data }); }} className="h-10 px-3 rounded-xl text-[13px] max-w-full" style={box}>
            <option value="">Copy from another account</option>{others.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
        </div>
        <fieldset disabled={state === 'saving'} className="grid gap-5 min-w-0">
          {groups.map(([group, fields]) => (
            <section key={group} className="rounded-[20px] p-4 sm:p-5 grid sm:grid-cols-2 gap-4 items-start" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
              <div className="sm:col-span-2 grid gap-0.5"><h2 className="text-[15px] font-medium">{group}</h2>{HINT[group] && <p className="text-[13px]" style={{ color: 'var(--ink-3)' }}>{HINT[group]}</p>}</div>
              {group === 'Meesho' && ['name', 'address', 'pincode'].some(k => data[`maker_${k}`]) && <button type="button" onClick={() => put({ ...data, ...Object.fromEntries(['packer', 'importer'].flatMap(w => ['name', 'address', 'pincode'].map(k => [`${w}_${k}`, data[`maker_${k}`] ?? '']))) })} className="sm:col-span-2 justify-self-start h-10 px-3 rounded-xl text-[13px]" style={box}>Use manufacturer for packer and importer</button>}
              {fields.map(f => {
                const v = data[f.name];
                if (f.kind === 'package') {
                  const size = (typeof v === 'object' && v ? v : {}) as Pack;
                  return <div key={f.name} role="group" aria-label={f.label} className="sm:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3">{PACK.map(([k, l]) => (
                    <label key={k} className="grid gap-1.5 text-[13px]" style={{ color: 'var(--ink-2)' }}>{l}<input inputMode="decimal" value={size[k] ?? ''} onChange={e => set(f.name, { ...size, [k]: e.target.value.replace(/[^\d.]/g, '') })} className={input} style={box} /></label>))}</div>;
                }
                const text = typeof v === 'string' ? v : '';
                return (
                  <label key={f.name} className={`grid gap-1.5 text-[13px] min-w-0 ${f.kind === 'long' ? 'sm:col-span-2' : ''}`} style={{ color: 'var(--ink-2)' }}>{f.label}
                    {f.kind === 'choice' ? <select value={text} onChange={e => set(f.name, e.target.value)} className={input} style={box}><option value="">Not set</option>{f.options.map(([o, l]) => <option key={o} value={o}>{word(f, o, l)}</option>)}</select>
                      : f.kind === 'long' ? <textarea rows={2} value={text} onChange={e => set(f.name, e.target.value)} className="w-full p-3 rounded-xl text-sm focus-visible:outline-[var(--ink)] focus-visible:outline focus-visible:outline-2" style={box} />
                        : <input value={text} inputMode={f.kind === 'words' ? 'text' : f.kind === 'number' ? 'decimal' : 'numeric'} onChange={e => set(f.name, f.kind === 'words' ? e.target.value : e.target.value.replace(f.kind === 'number' ? /[^\d.]/g : /\D/g, '').slice(0, f.name.endsWith('_pincode') ? 6 : undefined))} className={input} style={box} />}
                  </label>);
              })}
            </section>))}
        </fieldset>
      </>}
      {error && <p role="alert" className="text-sm" style={{ color: 'var(--bad)' }}>{error}</p>}
      {account && (changed || state) && (
        <div role="status" className="fixed inset-x-3 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 z-40 flex items-center gap-3 p-2 pl-4 rounded-2xl shadow-2xl bottom-[calc(env(safe-area-inset-bottom)+84px)] lg:bottom-6" style={{ background: 'var(--ink)', color: 'var(--page)' }}>
          <span className="text-[13px] mr-auto md:min-w-[220px] py-2.5">{state === 'saved' && !changed ? `Saved for ${account.name}` : `Changes for ${account.name}`}</span>
          {changed && <button type="button" disabled={state === 'saving'} onClick={save} className="h-10 px-4 rounded-xl text-[13px] font-medium inline-flex items-center gap-2 disabled:opacity-60 active:scale-[0.97] transition-transform duration-100 motion-reduce:transition-none" style={{ background: 'var(--page)', color: 'var(--ink)' }}>{state === 'saving' && <Loader2 size={15} className="animate-spin motion-reduce:animate-none" />}Save</button>}
        </div>)}
    </div>
  );
}
