import { useCallback, useEffect, useState } from 'react';
import { odooCall } from '../../../services/odoo';
import { askAgent } from '../../../services/agent';
import { ExternalLink, RefreshCw } from 'lucide-react';

// Price changes: every settlement change from the listing file, checked by Flipkart Sync.
// You changed the price -> fine. Price unchanged -> Flipkart fees -> fine. Flipkart's system changed it -> needs a look,
// with the offers the buyer page shows (coupons, special price) so you can see whether your share is being taken.

interface Alert { id: number; fsn: string; sku: string; name: string; listing_id: string; old_settlement: number; new_settlement: number;
  change_pct: number; old_price: number; new_price: number; channel: string; source: string; offers: string; seller_share: number;
  state: string; detected_on: string; note: string }
const TABS = [['flagged', 'Changed by Flipkart'], ['new', 'Not checked yet'], ['ok', 'Fine'], ['resolved', 'Done']] as const;
const inr = (n: number) => '₹' + (Math.round((n || 0) * 100) / 100).toLocaleString('en-IN');

export default function PriceWatch() {
  const [tab, setTab] = useState<string>('flagged');
  const [rows, setRows] = useState<Alert[]>([]);
  const [sum, setSum] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const [r, s] = await Promise.all([odooCall<Alert[]>('flipkart.price.alert', 'list_for_ui', [[tab]], {}), odooCall('flipkart.price.alert', 'summary', [], {})]);
      setRows(r || []); setSum(s);
    } catch (e: any) { setMsg(e?.message || 'Could not load'); }
    setBusy(false);
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  const resolve = async (id: number) => { await odooCall('flipkart.price.alert', 'action_resolve', [[id]], {}); load(); };
  const checkNow = async () => {
    setMsg('Flipkart Sync is checking the price history now; this takes a few minutes');
    try { await askAgent('run', { task: 'price_check' }); } catch (e: any) { setMsg(e?.message || 'Could not reach Flipkart Sync'); }
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1"><span className="text-[13px]" style={{ color: 'var(--ink-3)' }}>Flipkart</span>
          <h1 className="text-[32px] font-medium tracking-[-0.02em]">Price changes</h1>
          <p className="text-sm max-w-[70ch]" style={{ color: 'var(--ink-2)' }}>Each settlement change is checked against Seller Hub's price history. Changes you made and fee-only changes are fine; prices Flipkart's system changed are listed with the offers buyers see.</p></div>
        <button type="button" onClick={checkNow} className="h-10 px-4 rounded-xl inline-flex items-center gap-2 text-[13px] font-medium" style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}><RefreshCw size={15} strokeWidth={1.6} />Check now</button>
      </div>
      {msg && <p className="text-sm" style={{ color: 'var(--ink-2)' }}>{msg}</p>}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[['Changed by Flipkart', sum?.flagged, 'var(--bad)'], ['Not checked yet', sum?.new], ['Fine', sum?.ok], ['By Flipkart, 30 days', sum?.flipkart_changes_30d]].map(([k, v, c]) => (
          <div key={String(k)} className="rounded-2xl p-4 grid gap-0.5" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
            <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{k}</span><span className="text-2xl font-medium tabular-nums" style={{ color: (c as string) || 'var(--ink)' }}>{(v as number) ?? '–'}</span></div>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5" role="tablist">
        {TABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className="h-8 px-3 rounded-lg text-[13px] font-medium"
            style={tab === k ? { background: 'var(--primary-bg)', color: 'var(--primary-ink)' } : { color: 'var(--ink-2)' }}>{l}</button>
        ))}
      </div>
      <div className="rounded-[20px] overflow-hidden" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
        {busy ? <div className="p-6 text-sm" style={{ color: 'var(--ink-3)' }}>Loading</div>
          : !rows.length ? <div className="p-10 text-center text-sm" style={{ color: 'var(--ink-3)' }}>Nothing here</div>
          : rows.map((r, i) => (
            <div key={r.id} className="grid gap-2 md:grid-cols-[1.4fr_1fr_1fr_auto] md:items-center px-4 py-3.5" style={{ borderTop: i ? '1px solid var(--line)' : 0 }}>
              <div className="grid gap-0.5 min-w-0"><span className="font-mono text-[13px] truncate">{r.sku || r.fsn}</span>
                <span className="text-xs truncate" style={{ color: 'var(--ink-3)' }}>{r.name} · {r.detected_on}</span></div>
              <div className="text-[13px] grid gap-0.5"><span>Settlement {inr(r.old_settlement)} → <b className="font-medium">{inr(r.new_settlement)}</b></span>
                {r.new_price ? <span className="text-xs" style={{ color: 'var(--ink-3)' }}>Price {r.old_price ? inr(r.old_price) + ' → ' : ''}{inr(r.new_price)}</span> : null}</div>
              <div className="text-xs grid gap-0.5" style={{ color: 'var(--ink-2)' }}>
                <span><span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ background: r.source === 'flipkart' ? 'var(--bad)' : r.source === 'manual' ? 'var(--good)' : 'var(--ink-3)' }} />{r.channel || 'Not checked'}</span>
                {r.offers && <span className="whitespace-pre-line">{r.offers}</span>}{r.note && <span>{r.note}</span>}</div>
              <div className="flex gap-2 md:justify-end">
                <a href={`https://www.flipkart.com/product/p/itme?pid=${r.fsn}`} target="_blank" rel="noreferrer" className="h-9 px-3 rounded-lg inline-flex items-center gap-1.5 text-[13px]" style={{ border: '1px solid var(--line)' }}>Buyer page<ExternalLink size={13} /></a>
                {r.state !== 'resolved' && <button type="button" onClick={() => resolve(r.id)} className="h-9 px-3 rounded-lg text-[13px] font-medium" style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>Done</button>}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
