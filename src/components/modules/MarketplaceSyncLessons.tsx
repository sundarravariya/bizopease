import { useEffect, useState } from 'react';
import { odooCall } from '../../services/odoo';

// What earlier corrections taught: one line per answer, each can be forgotten.
interface Lesson { ids: number[]; category: string; field: string; source: string; value: string }

export default function SyncLessons() {
  const [rows, setRows] = useState<Lesson[] | null>(null);
  const [all, setAll] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { let on = true; odooCall<Lesson[]>('mp.meesho', 'lessons', [], {}).then(r => on && setRows(r)).catch(e => on && setError(e?.message || 'Could not load')); return () => { on = false; }; }, []);
  const forget = async (l: Lesson) => { setError(''); try { await odooCall('mp.meesho', 'forget', [l.ids], {}); setRows(r => r && r.filter(x => x !== l)); } catch (e: any) { setError(e?.message || 'Not removed'); } };
  return (
    <section className="rounded-[20px] p-4 sm:p-5 grid gap-4" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
      <div className="grid gap-0.5"><h2 className="text-[15px] font-medium">Learned from your corrections</h2><p className="text-[13px]" style={{ color: 'var(--ink-3)' }}>When you change an attribute, products with the same Flipkart value get your choice.</p></div>
      {error && <p role="alert" className="text-sm" style={{ color: 'var(--bad)' }}>{error}</p>}
      {rows && !rows.length && <p className="text-sm" style={{ color: 'var(--ink-3)' }}>Nothing yet. Change an attribute under To review and it appears here.</p>}
      {!!rows?.length && <ul>{(all ? rows : rows.slice(0, 10)).map((l, i) => (
        <li key={l.ids[0]} className="flex items-center gap-3 py-2" style={{ borderTop: i ? '1px solid var(--line)' : undefined }}>
          <span className="grid gap-0.5 flex-1 min-w-0"><span className="text-sm break-words">{l.field}: {l.source ? `${l.source} becomes ${l.value}` : l.value}</span>
            <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{l.category} · from {l.ids.length} {l.ids.length === 1 ? 'product' : 'products'}</span></span>
          <button type="button" onClick={() => forget(l)} aria-label={`Forget ${l.field} ${l.value}`} className="h-10 px-3 rounded-xl text-[13px]" style={{ color: 'var(--ink-2)' }}>Forget</button></li>))}</ul>}
      {!!rows && rows.length > 10 && !all && <button type="button" onClick={() => setAll(true)} className="justify-self-start h-10 px-3 rounded-xl text-[13px]" style={{ border: '1px solid var(--line)' }}>Show all {rows.length}</button>}
    </section>);
}
