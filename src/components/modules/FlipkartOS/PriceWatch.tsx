import { useCallback, useEffect, useMemo, useState } from 'react';
import { odooCall } from '../../../services/odoo';
import { askAgent } from '../../../services/agent';
import { ExternalLink, RefreshCw, Search, Copy, Check, ArrowDown, ArrowUp, X } from 'lucide-react';

// Price changes: every settlement change from the listing file, checked by Flipkart Sync.
// You changed the price -> fine. Price unchanged -> Flipkart fees -> fine. Flipkart's system changed it -> needs a look,
// with the offers the buyer page shows (coupons, special price) so you can see whether your share is being taken.
// Filter by account, drops or rises, sort by size; select many and mark them done, fine, or stop checking them.

interface Alert { id: number; fsn: string; sku: string; name: string; listing_id: string; account: string; diff: number;
  old_settlement: number; new_settlement: number; change_pct: number; old_price: number; new_price: number; channel: string;
  source: string; offers: string; seller_share: number; state: string; detected_on: string; note: string }
interface Summary { new: number; ok: number; flagged: number; resolved: number; skipped: number; flipkart_changes_30d: number; accounts: { id: number; name: string }[] }

const TABS = [['flagged', 'Changed by Flipkart'], ['new', 'Not checked yet'], ['ok', 'Fine'], ['resolved', 'Done'], ['skipped', 'Not checking']] as const;
const SORTS = [['newest', 'Newest first'], ['drop', 'Biggest drop first'], ['rise', 'Biggest rise first'], ['size', 'Biggest change first']] as const;
const inr = (n: number) => '₹' + (Math.round((n || 0) * 100) / 100).toLocaleString('en-IN');

export default function PriceWatch() {
  const [tab, setTab] = useState<string>('flagged');
  const [account, setAccount] = useState<string>('');            // '' all, 'none' unknown, else id
  const [dir, setDir] = useState<'' | 'down' | 'up'>('');
  const [sort, setSort] = useState<string>('newest');
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Alert[]>([]);
  const [total, setTotal] = useState(0);
  const [sum, setSum] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const [acting, setActing] = useState(false);
  const [msg, setMsg] = useState('');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState('');

  useEffect(() => { const t = window.setTimeout(() => setQ(query.trim()), 300); return () => window.clearTimeout(t); }, [query]);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const acc = account === 'none' ? 'none' : account ? Number(account) : null;
      const [r, s] = await Promise.all([
        odooCall<{ total: number; rows: Alert[] }>('flipkart.price.alert', 'list_for_ui', [[tab]], { account_id: acc, direction: dir || null, sort, query: q || null }),
        odooCall<Summary>('flipkart.price.alert', 'summary', [], {}),
      ]);
      setRows(r?.rows || []); setTotal(r?.total || 0); setSum(s);
    } catch (e: any) { setMsg(e?.message || 'Could not load'); }
    setBusy(false);
  }, [tab, account, dir, sort, q]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setSel(new Set()); }, [tab, account, dir, sort, q]);

  const act = async (method: string, ids: number[], done: string) => {
    if (!ids.length) return;
    setActing(true);
    try { await odooCall('flipkart.price.alert', method, [ids], {}); setMsg(done); setSel(new Set()); await load(); }
    catch (e: any) { setMsg(e?.message || 'Could not update'); }
    setActing(false);
  };
  const checkNow = async () => {
    setMsg('Flipkart Sync is checking the price history now; this takes a few minutes');
    try { await askAgent('run', { task: 'price_check' }); } catch (e: any) { setMsg(e?.message || 'Could not reach Flipkart Sync'); }
  };
  const copy = (fsn: string) => { navigator.clipboard?.writeText(fsn).then(() => { setCopied(fsn); window.setTimeout(() => setCopied(''), 1200); }).catch(() => {}); };

  const allOn = rows.length > 0 && rows.every(r => sel.has(r.id));
  const toggleAll = () => setSel(allOn ? new Set() : new Set(rows.map(r => r.id)));
  const toggle = (id: number) => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const ids = useMemo(() => [...sel], [sel]);
  const count = (k: string) => (sum as any)?.[k] as number | undefined;

  const field = { background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' } as const;
  const seg = (on: boolean) => on ? { background: 'var(--card)', color: 'var(--ink)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' } : { color: 'var(--ink-2)' };

  return (
    <div className={`grid gap-5 ${sel.size ? 'pb-20' : ''}`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1"><span className="text-[13px]" style={{ color: 'var(--ink-3)' }}>Flipkart</span>
          <h1 className="text-[32px] font-medium tracking-[-0.02em]">Price changes</h1>
          <p className="hidden sm:block text-sm max-w-[70ch]" style={{ color: 'var(--ink-2)' }}>Each settlement change is checked against Seller Hub's price history. Changes you made and fee-only changes are fine; prices Flipkart's system changed are listed with the offers buyers see.</p></div>
        <button type="button" onClick={checkNow} className="h-10 px-4 rounded-xl inline-flex items-center gap-2 text-[13px] font-medium" style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}><RefreshCw size={15} strokeWidth={1.6} />Check now</button>
      </div>
      {msg && <p className="text-sm" style={{ color: 'var(--ink-2)' }}>{msg}</p>}

      <div className="flex md:grid md:grid-cols-4 gap-2.5 md:gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 md:mx-0 md:px-0">
        {[['Changed by Flipkart', count('flagged'), 'var(--bad)'], ['Not checked yet', count('new')], ['Fine', count('ok')], ['By Flipkart, 30 days', count('flipkart_changes_30d')]].map(([k, v, c]) => (
          <div key={String(k)} className="shrink-0 min-w-[140px] md:min-w-0 rounded-2xl p-3 md:p-4 grid gap-0.5" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
            <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{k}</span><span className="text-2xl font-medium tabular-nums" style={{ color: (c as string) || 'var(--ink)' }}>{(v as number) ?? '–'}</span></div>
        ))}
      </div>

      <div role="tablist" className="flex max-w-full overflow-x-auto no-scrollbar rounded-[12px] p-[3px] gap-0.5 justify-self-start" style={{ background: 'var(--raised)' }}>
        {TABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className="no-min shrink-0 h-9 px-3.5 rounded-[9px] text-[13px] font-medium whitespace-nowrap" style={seg(tab === k)}>
            {l}{count(k) != null && <span className="ml-1.5 tabular-nums" style={{ color: 'var(--ink-3)' }}>{count(k)}</span>}</button>
        ))}
      </div>

      {/* Filters: account, drops/rises, sort, search */}
      <div className="grid gap-2 sm:flex sm:flex-wrap sm:items-center">
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <select aria-label="Account" value={account} onChange={e => setAccount(e.target.value)} className="h-10 px-3 rounded-xl text-[13px]" style={field}>
            <option value="">All accounts</option>
            {sum?.accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            <option value="none">Account not known</option>
          </select>
          <select aria-label="Sort" value={sort} onChange={e => setSort(e.target.value)} className="h-10 px-3 rounded-xl text-[13px]" style={field}>
            {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div role="radiogroup" aria-label="Direction" className="flex rounded-[12px] p-[3px] gap-0.5 justify-self-start" style={{ background: 'var(--raised)' }}>
          {([['', 'All'], ['down', 'Drops'], ['up', 'Rises']] as const).map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={dir === k} onClick={() => setDir(k)} className="no-min h-9 px-3.5 rounded-[9px] text-[13px] font-medium inline-flex items-center gap-1" style={seg(dir === k)}>
              {k === 'down' && <ArrowDown size={13} style={{ color: 'var(--bad)' }} />}{k === 'up' && <ArrowUp size={13} style={{ color: 'var(--good)' }} />}{l}</button>
          ))}
        </div>
        <label className="flex items-center gap-2 h-10 px-3 rounded-xl sm:ml-auto sm:min-w-[260px]" style={field}>
          <Search size={15} style={{ color: 'var(--ink-3)' }} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="FSN, SKU or name" aria-label="Search" className="flex-1 min-w-0 bg-transparent outline-none text-[13px]" />
          {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="no-min" style={{ color: 'var(--ink-3)' }}><X size={14} /></button>}
        </label>
      </div>

      <div className="rounded-[20px] overflow-hidden" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
        {rows.length > 0 && (
          <label className="flex items-center gap-3 px-4 h-11 text-[13px] cursor-pointer" style={{ borderBottom: '1px solid var(--line)', color: 'var(--ink-2)' }}>
            <input type="checkbox" checked={allOn} onChange={toggleAll} className="w-4 h-4 accent-[var(--ink)]" />
            {sel.size ? `${sel.size} selected` : `Select all ${rows.length}`}{total > rows.length ? ` · showing ${rows.length} of ${total}` : ''}
          </label>
        )}
        {busy && !rows.length ? <div className="p-6 text-sm" style={{ color: 'var(--ink-3)' }}>Loading</div>
          : !rows.length ? <div className="p-10 text-center text-sm" style={{ color: 'var(--ink-3)' }}>Nothing here</div>
          : rows.map((r, i) => {
            const down = r.diff < 0, pct = r.old_settlement ? (r.diff / r.old_settlement) * 100 : 0;
            return (
              <div key={r.id} className="grid grid-cols-[20px_1fr] gap-x-3 gap-y-2 md:grid-cols-[20px_1.5fr_1fr_1.1fr_auto] md:items-center px-4 py-3.5"
                style={{ borderTop: i ? '1px solid var(--line)' : 0, background: sel.has(r.id) ? 'var(--raised)' : undefined }}>
                <input type="checkbox" aria-label={`Select ${r.sku || r.fsn}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} className="w-4 h-4 mt-0.5 md:mt-0 self-start md:self-center accent-[var(--ink)]" />
                <div className="grid gap-0.5 min-w-0">
                  <span className="font-mono text-[13px] truncate">{r.sku || r.fsn}</span>
                  <span className="text-xs truncate" style={{ color: 'var(--ink-3)' }}>{r.name}</span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" style={{ color: 'var(--ink-3)' }}>
                    <button type="button" onClick={() => copy(r.fsn)} title="Copy FSN" className="no-min inline-flex items-center gap-1 font-mono">FSN {r.fsn}{copied === r.fsn ? <Check size={12} style={{ color: 'var(--good)' }} /> : <Copy size={11} />}</button>
                    <span className="px-1.5 py-0.5 rounded-md" style={{ border: '1px solid var(--line)', color: r.account ? 'var(--ink-2)' : 'var(--ink-3)' }}>{r.account || 'Account not known'}</span>
                    <span>{r.detected_on}</span>
                  </span>
                </div>
                <div className="col-start-2 md:col-start-auto text-[13px] grid gap-0.5">
                  <span className="inline-flex items-center gap-1 font-medium tabular-nums" style={{ color: down ? 'var(--bad)' : 'var(--good)' }}>
                    {down ? <ArrowDown size={14} /> : <ArrowUp size={14} />}{down ? '−' : '+'}{inr(Math.abs(r.diff))} <span className="font-normal">({down ? '−' : '+'}{Math.abs(pct).toFixed(1)}%)</span></span>
                  <span className="text-xs tabular-nums" style={{ color: 'var(--ink-3)' }}>Settlement {inr(r.old_settlement)} → {inr(r.new_settlement)}</span>
                  {r.new_price ? <span className="text-xs tabular-nums" style={{ color: 'var(--ink-3)' }}>Price {r.old_price ? inr(r.old_price) + ' → ' : ''}{inr(r.new_price)}</span> : null}
                </div>
                <div className="col-start-2 md:col-start-auto text-xs grid gap-0.5" style={{ color: 'var(--ink-2)' }}>
                  <span><span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ background: r.source === 'flipkart' ? 'var(--bad)' : r.source === 'manual' ? 'var(--good)' : 'var(--ink-3)' }} />{r.channel || 'Not checked'}</span>
                  {r.offers && <span className="whitespace-pre-line">{r.offers}</span>}{r.note && <span>{r.note}</span>}</div>
                <div className="col-start-2 md:col-start-auto flex flex-wrap gap-2 md:justify-end">
                  <a href={`https://www.flipkart.com/product/p/itme?pid=${r.fsn}`} target="_blank" rel="noreferrer" className="h-9 px-3 rounded-lg inline-flex items-center gap-1.5 text-[13px]" style={{ border: '1px solid var(--line)' }}>Buyer page<ExternalLink size={13} /></a>
                  {r.state === 'skipped'
                    ? <button type="button" disabled={acting} onClick={() => act('action_watch_again', [r.id], 'Checking this product again')} className="h-9 px-3 rounded-lg text-[13px] font-medium" style={{ border: '1px solid var(--line)' }}>Check again</button>
                    : r.state !== 'resolved' && <button type="button" disabled={acting} onClick={() => act('action_resolve', [r.id], 'Marked done')} className="h-9 px-3 rounded-lg text-[13px] font-medium" style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>Done</button>}
                </div>
              </div>
            );
          })}
      </div>

      {/* Bulk actions for the selected rows */}
      {sel.size > 0 && (
        <div className="fixed inset-x-3 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 z-40 flex items-center gap-1.5 p-2 pl-3.5 rounded-2xl shadow-2xl bottom-[calc(env(safe-area-inset-bottom)+84px)] lg:bottom-6"
          style={{ background: 'var(--ink)', color: 'var(--page)' }}>
          <span className="text-[13px] font-medium mr-auto md:mr-1 whitespace-nowrap tabular-nums">{sel.size}<span className="hidden sm:inline"> selected</span></span>
          {tab === 'skipped' ? (
            <button type="button" disabled={acting} onClick={() => act('action_watch_again', ids, `${ids.length} back in the price check`)} className="h-9 px-3 rounded-xl text-[13px] font-medium whitespace-nowrap" style={{ background: 'var(--page)', color: 'var(--ink)' }}>Check again</button>
          ) : (<>
            {tab !== 'resolved' && <button type="button" disabled={acting} onClick={() => act('action_resolve', ids, `${ids.length} marked done`)} className="h-9 px-3 rounded-xl text-[13px] font-medium whitespace-nowrap" style={{ background: 'var(--page)', color: 'var(--ink)' }}>Done</button>}
            {tab !== 'ok' && <button type="button" disabled={acting} onClick={() => act('action_mark_ok', ids, `${ids.length} marked fine`)} className="h-9 px-3 rounded-xl text-[13px] font-medium whitespace-nowrap" style={{ border: '1px solid rgba(127,127,127,.45)' }}>Fine</button>}
            <button type="button" disabled={acting} onClick={() => act('action_skip', ids, `${ids.length} product(s) left out of the price check`)} className="h-9 px-3 rounded-xl text-[13px] font-medium whitespace-nowrap" style={{ border: '1px solid rgba(127,127,127,.45)' }}>Don't check</button>
          </>)}
          <button type="button" aria-label="Clear selection" onClick={() => setSel(new Set())} className="no-min w-9 h-9 grid place-items-center rounded-xl"><X size={16} /></button>
        </div>
      )}
    </div>
  );
}
