// How titles should read, per kind of product. A preference for the AI: it leaves out what the facts do not give.
export interface TitleFormat { kind: string; format: string }
const box = { background: 'var(--page)', border: '1px solid var(--line)', color: 'var(--ink)' } as const;

export default function SyncTitles({ rows, onChange }: { rows: TitleFormat[]; onChange: (r: TitleFormat[]) => void }) {
  const put = (i: number, v: Partial<TitleFormat>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...v } : r)));
  return (
    <div className="grid gap-4">
      <ul className="grid gap-4">{rows.map((r, i) => (
        <li key={i} className="grid gap-2 sm:grid-cols-[180px_1fr_auto] sm:items-start">
          <input value={r.kind} maxLength={60} placeholder="Everything else" aria-label={`Product type ${i + 1}`} onChange={e => put(i, { kind: e.target.value })} className="w-full min-w-0 h-11 px-3 rounded-xl text-sm" style={box} />
          <textarea value={r.format} rows={2} maxLength={240} aria-label={`Title format for ${r.kind || 'everything else'}`} onChange={e => put(i, { format: e.target.value })} className="w-full min-w-0 px-3 py-2.5 rounded-xl text-sm leading-relaxed" style={box} />
          <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label={`Remove the format for ${r.kind || 'everything else'}`} className="h-11 px-3 rounded-xl text-[13px] justify-self-start" style={{ color: 'var(--ink-2)' }}>Remove</button>
        </li>))}</ul>
      <button type="button" onClick={() => onChange([...rows, { kind: '', format: '' }])} className="justify-self-start h-10 px-3 rounded-xl text-[13px]" style={{ border: '1px solid var(--line)' }}>Add a product type</button>
    </div>);
}
