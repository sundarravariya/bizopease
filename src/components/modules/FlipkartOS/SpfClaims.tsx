import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ScanButton from '../../ui/ScanButton';
import { useTheme } from '../../../context/ThemeContext';
import { odooCall, searchRead, searchCount } from '../../../services/odoo';
import { askAgent } from '../../../services/agent';
import { useSearchParams } from 'react-router-dom';
import { Camera, ScanLine, X, Send, Ban, ImagePlus, RefreshCw, SlidersHorizontal, Plus, Trash2, MoreHorizontal } from 'lucide-react';
import { MoreMenu } from '../../ui/Page';
import DoneTick from '../../ui/DoneTick';
import ClaimCapture, { fillDraft, type Claim, type Draft, type SavePayload } from './ClaimCapture';

// SPF claims: Flipkart Sync syncs every claimable return into Odoo; staff prepare the claim here
// (issue, label photo, 3+ product photos, description) and queue it; Flipkart Sync sends queued claims
// in small batches and brings the status back. Nothing is sent to Flipkart from this page.

type State = 'new' | 'draft' | 'queued' | 'submitted' | 'approved' | 'rejected' | 'skipped' | 'error';
interface Row { id: number; order_id: string; sku: string; title: string; total_price: number; product_image: string;
  return_reason: string; deadline: string; state: State; tracking_id: string; claim_status: string; approved_amount: number;
  account_id: [number, string] | false; expectation: string; submitted_at: string | false; claim_amount: number; issue_type: string }
interface Pending { name: string; data: string; preview: string }
interface SendSettings { per_run: number; gap_min: number; gap_max: number; daily_max: number; times: string[]; drafts: Draft[]; sent_today: number }

const TABS: { key: string; label: string; states: State[] }[] = [
  { key: 'todo', label: 'To check', states: ['new', 'draft', 'error'] },
  { key: 'queued', label: 'Queued', states: ['queued'] },
  { key: 'sent', label: 'Submitted', states: ['submitted'] },
  { key: 'approved', label: 'Approved', states: ['approved'] },
  { key: 'rejected', label: 'Rejected', states: ['rejected'] },
  { key: 'skipped', label: 'No claim', states: ['skipped'] },
];
const STATE_LABEL: Record<State, string> = { new: 'To check', draft: 'Prepared', queued: 'Queued', submitted: 'Submitted',
  approved: 'Approved', rejected: 'Rejected', skipped: 'No claim', error: 'Send failed' };
// Flipkart's codes in plain words.
const STATUS_TEXT: Record<string, string> = { PROCESSING: 'With Flipkart', APPROVED: 'Approved', REJECTED: 'Rejected', AUTO_CLOSE: 'Auto-closed',
  SUBMITTED: 'Submitted', SETTLED: 'Paid', PAID: 'Paid' };
const statusText = (code: string, state: State) => STATUS_TEXT[(code || '').toUpperCase()] || (code ? plain(code) : STATE_LABEL[state]);
const plain = (t: string) => { const x = (t || '').replace(/_/g, ' ').trim().toLowerCase(); return x ? x[0].toUpperCase() + x.slice(1) : ''; };
const shortDate = (d: string | false) => d ? new Date(d.replace(' ', 'T') + 'Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' }) : '';
// To check: closest deadline first. Everything with Flipkart: newest claim first, so fresh results are on top.
const ORDER: Record<string, string> = { todo: 'deadline asc, id asc', queued: 'write_date desc, id desc', sent: 'submitted_at desc nulls last, id desc',
  approved: 'submitted_at desc nulls last, id desc', rejected: 'submitted_at desc nulls last, id desc', skipped: 'write_date desc, id desc' };
const FIELDS = ['id', 'order_id', 'sku', 'title', 'total_price', 'product_image', 'return_reason', 'deadline', 'state', 'tracking_id', 'claim_status',
  'approved_amount', 'account_id', 'expectation', 'submitted_at', 'claim_amount', 'issue_type'];
const rupees = (n: number) => '₹' + Math.round(n || 0).toLocaleString('en-IN');
const daysLeft = (d: string) => d ? Math.ceil((new Date(d + 'T23:59:59').getTime() - Date.now()) / 86400000) : 0;

// Phone photos are 3–8 MB: shrink to 1600 px JPEG before sending (Flipkart's limit is a few MB per file).
async function shrink(file: File): Promise<Pending> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/jpeg', 0.85);
    return { name: file.name.replace(/\.[^.]+$/, '') + '.jpg', data: dataUrl.split(',')[1], preview: dataUrl };
  } finally { URL.revokeObjectURL(url); }
}

export default function SpfClaims() {
  const { isDark } = useTheme();
  const t = {
    bg: '', card: 'glass', sunk: 'bg-[var(--glass-soft)]',
    ink: isDark ? 'text-[#eef2f6]' : 'text-[#101820]', ink2: isDark ? 'text-[#c3ccd6]' : 'text-[#3c4854]',
    ink3: isDark ? 'text-[#8d99a6]' : 'text-[#66727e]', line: 'border-[var(--glass-line)]',
    field: isDark ? 'bg-[rgba(8,12,18,0.45)] border-[var(--glass-line)] text-[#eef2f6]' : 'bg-white/70 border-[var(--glass-line)] text-[#101820]',
  };
  const [tab, setTab] = useState('todo');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<any>(null);
  const [issues, setIssues] = useState<Record<string, string[]>>({});
  const [open, setOpen] = useState<Claim | null>(null);
  const [form, setForm] = useState({ product_type: '', issue_type: '', quantity_affected: 1, description: '' });
  const [label, setLabel] = useState<Pending | null>(null);
  const [photos, setPhotos] = useState<Pending[]>([]);
  const [removePhotos, setRemovePhotos] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [find, setFind] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const [capture, setCapture] = useState<{ start: Claim | null } | null>(null);
  const [queuedTick, setQueuedTick] = useState<string | null>(null);  // order shown in the tick after queueing
  const closeTick = useCallback(() => setQueuedTick(null), []);
  const [send, setSend] = useState<SendSettings | null>(null);
  const [editSend, setEditSend] = useState<SendSettings | null>(null);
  const labelInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  // 50 at a time from the server; "Show more" fetches the next page, so every return can be reached.
  const PAGE = 50;
  const [total, setTotal] = useState(0);
  const load = useCallback(async () => {
    setLoading(true);
    const states = TABS.find(x => x.key === tab)!.states;
    try {
      const [r, s, n] = await Promise.all([
        searchRead<Row>('flipkart.spf.claim', { domain: [['state', 'in', states]], limit: PAGE, offset: 0, order: ORDER[tab], fields: FIELDS }),
        odooCall<any>('flipkart.spf.claim', 'summary', [], {}),
        searchCount('flipkart.spf.claim', [['state', 'in', states]]),
      ]);
      setRows(Array.isArray(r) ? r : []); setSummary(s); setTotal(n || 0);
    } catch (e: any) { setMsg({ ok: false, text: e?.message || 'Could not load claims' }); }
    setLoading(false);
  }, [tab]);
  const loadMore = async () => {
    const states = TABS.find(x => x.key === tab)!.states;
    setMoreBusy(true);
    try {
      const r = await searchRead<Row>('flipkart.spf.claim', { domain: [['state', 'in', states]], limit: PAGE, offset: rows.length, order: ORDER[tab], fields: FIELDS });
      setRows(prev => [...prev, ...(r || []).filter(x => !prev.some(p => p.id === x.id))]);
    } catch (e: any) { setMsg({ ok: false, text: e?.message || 'Could not load more' }); }
    setMoreBusy(false);
  };
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') load(); };
    const t = window.setInterval(again, 60000);
    document.addEventListener('visibilitychange', again);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', again); };
  }, [load]);
  useEffect(() => { odooCall<Record<string, string[]>>('flipkart.spf.claim', 'issue_options', [], {}).then(setIssues).catch(() => {}); }, []);
  const loadSend = useCallback(() => odooCall<SendSettings>('flipkart.spf.claim', 'send_settings', [], {}).then(setSend).catch(() => {}), []);
  useEffect(() => { loadSend(); }, [loadSend]);

  // A scanned or typed code -> its claim: Odoo first, then the Flipkart Sync PC checks Seller Hub live.
  const resolve = useCallback(async (code: string): Promise<Claim | null> => {
    const r = await searchRead<{ id: number }>('flipkart.spf.claim', { domain: ['|', '|', '|', ['tracking_id', '=ilike', code], ['order_id', '=ilike', code], ['return_id', '=ilike', code], ['sku', 'ilike', code]], fields: ['id'], limit: 1 });
    let id = r?.[0]?.id;
    if (!id) {
      const live = await askAgent<{ found: boolean; claim_ids?: number[]; reason?: string }>('spf_search', { query: code });
      if (!live.found || !live.claim_ids?.length) throw new Error(live.reason || `Flipkart has no claimable return for ${code}`);
      id = live.claim_ids[0];
    }
    const [c] = await odooCall<Claim[]>('flipkart.spf.claim', 'read_for_ui', [[id]], {});
    return c || null;
  }, []);
  const saveCapture = async (c: Claim, p: SavePayload, queue: boolean) => {
    await odooCall('flipkart.spf.claim', 'save_claim', [c.id, p.form, p.label ? { name: p.label.name, data: p.label.data } : null,
      p.photos.map(x => ({ name: x.name, data: x.data }))], {});
    if (p.video) await odooCall('flipkart.spf.claim', 'save_claim', [c.id, {}, null, [], { name: p.video.name, data: p.video.data, mimetype: p.video.mimetype }], {});
    if (queue) await odooCall('flipkart.spf.claim', 'action_queue', [[c.id]], {});
    load();
  };

  // On a phone a return that still needs work opens straight in the camera flow (one screen, not a form then a camera).
  const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const openClaim = async (id: number) => {
    setMsg(null); setLabel(null); setPhotos([]); setRemovePhotos([]);
    const [c] = await odooCall<Claim[]>('flipkart.spf.claim', 'read_for_ui', [[id]], {});
    if (touch && ['new', 'draft', 'error'].includes(c.state) && c.expectation !== 'dont_expect' && !c.send_error) { setCapture({ start: c }); return; }
    setOpen(c);
    setForm({ product_type: c.product_type || '', issue_type: c.issue_type || '', quantity_affected: c.quantity_affected || 1, description: c.description || '' });
  };

  const jump = async (raw: string) => {
    const code = raw.trim(); if (!code) return;
    setFind('');
    const find1 = () => searchRead<{ id: number }>('flipkart.spf.claim', { domain: ['|', '|', '|', ['tracking_id', '=ilike', code], ['order_id', '=ilike', code], ['return_id', '=ilike', code], ['sku', 'ilike', code]], fields: ['id'], limit: 1 });
    let r = await find1();
    if (!r?.[0]) {
      // A return that just arrived: ask the Flipkart Sync PC to fetch it live from Seller Hub, then open it.
      setMsg({ ok: true, text: `Checking Flipkart live for ${code}…` });
      try {
        const live = await askAgent<{ found: boolean; claim_ids?: number[]; reason?: string }>('spf_search', { query: code });
        if (live.found && live.claim_ids?.length) { setMsg(null); load(); openClaim(live.claim_ids[0]); return; }
        setMsg({ ok: false, text: live.reason || `Flipkart has no claimable return for ${code}` });
      } catch (e: any) { setMsg({ ok: false, text: e?.message || `No claimable return for ${code}` }); }
      return;
    }
    setMsg(null);
    openClaim(r[0].id);
  };
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const q = params.get('q');
    if (q) { setParams({}, { replace: true }); jump(q); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const editable = open && ['new', 'draft', 'error'].includes(open.state);
  const photoCount = (open?.photos.length || 0) - removePhotos.length + photos.length;
  const hasLabel = !!(label || open?.label);
  const ready = open?.expectation === 'dont_expect' || (form.product_type && form.issue_type && hasLabel && photoCount >= 3 && form.description.trim());

  const save = async (queue: boolean) => {
    if (!open) return;
    setBusy(true); setMsg(null);
    try {
      const c = await odooCall<Claim>('flipkart.spf.claim', 'save_claim', [open.id,
        { ...form, remove_photo_ids: removePhotos }, label ? { name: label.name, data: label.data } : null,
        photos.map(p => ({ name: p.name, data: p.data }))], {});
      if (queue) await odooCall('flipkart.spf.claim', 'action_queue', [[open.id]], {});
      setMsg({ ok: true, text: queue ? 'Queued. Flipkart Sync files it within about 10 minutes' : 'Saved' });
      setLabel(null); setPhotos([]); setRemovePhotos([]);
      if (queue) { setQueuedTick(open.sku || open.order_id); setOpen(null); load(); } else setOpen(c);
    } catch (e: any) { setMsg({ ok: false, text: e?.message || 'Could not save' }); }
    setBusy(false);
  };
  const skip = async () => {
    if (!open) return;
    await odooCall('flipkart.spf.claim', 'action_skip', [[open.id]], {});
    setOpen(null); load();
  };

  const areaIssues = useMemo(() => issues[form.product_type] || [], [issues, form.product_type]);
  const chip = (s: State) => s === 'approved' ? 'text-[#2f7d55] bg-[#2f7d55]/10' : s === 'rejected' || s === 'error' ? 'text-[#b3402f] bg-[#b3402f]/10'
    : s === 'queued' ? 'text-[#a46a12] bg-[#a46a12]/10' : `${t.ink2} ${t.sunk}`;
  const fieldCls = `w-full h-10 px-3 rounded-lg border text-sm ${t.field}`;

  return (
    <div className="grid gap-5">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid gap-1">
            <span className="text-[13px]" style={{ color: 'var(--ink-3)' }}>Flipkart</span>
            <h1 className="text-[32px] font-medium tracking-[-0.02em]" style={{ color: 'var(--ink)' }}>SPF claims</h1>
            <p className="hidden sm:block text-sm" style={{ color: 'var(--ink-2)' }}>Returns you can claim on, up to 135 days after they reach you</p>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button type="button" onClick={() => setCapture({ start: null })}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 h-12 sm:h-11 px-5 rounded-xl text-sm font-medium active:scale-[0.97] transition-transform"
              style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>
              <Camera size={16} strokeWidth={1.6} />Scan returns
            </button>
            <MoreMenu actions={[
              { label: 'Send settings', hint: send ? `${send.per_run} a run, ${send.daily_max} a day, at ${send.times.join(', ')}` : 'Claims per run, gaps, times, drafts',
                icon: SlidersHorizontal, onClick: () => { if (send) setEditSend({ ...send, times: [...send.times], drafts: send.drafts.map(d => ({ ...d })) }); } },
              { label: 'Sync from Flipkart now', hint: 'Runs by itself at the send times too', icon: RefreshCw, onClick: async () => {
                  try { await askAgent('run', { task: 'spf_claims' }); setMsg({ ok: true, text: 'Flipkart Sync is fetching claimable returns and claim statuses; the list updates in 2 to 3 minutes' }); }
                  catch (e: any) { setMsg({ ok: false, text: e?.message || 'Could not reach Flipkart Sync' }); } } },
            ]} />
          </div>
        </header>

        {summary && (
          <div className="flex md:grid md:grid-cols-4 gap-2.5 md:gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 md:mx-0 md:px-0">
            {[
              ['To check', summary.new.count + summary.draft.count, rupees(summary.new.value + summary.draft.value) + ' in returns', false],
              ['Due in 15 days', summary.due_15_days, 'claim before the deadline', summary.due_15_days > 0],
              ['With Flipkart', summary.queued.count + summary.submitted.count, `${summary.queued.count} queued to send`, false],
              ['Approved', rupees(summary.approved.approved), `${summary.approved.count} claims`, false],
            ].map(([k, v, sub, urgent]) => (
              <div key={String(k)} className="shrink-0 min-w-[148px] md:min-w-0 rounded-2xl p-3 md:p-4 grid gap-0.5" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
                <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{k}</span>
                <span className="text-[20px] md:text-[24px] font-medium tabular-nums tracking-[-0.01em] truncate" style={{ color: urgent ? 'var(--bad)' : 'var(--ink)' }}>{v}</span>
                <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{sub}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" className="flex max-w-full overflow-x-auto no-scrollbar rounded-[12px] p-[3px] gap-0.5" style={{ background: 'var(--raised)' }}>
            {TABS.map(x => (
              <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} onClick={() => setTab(x.key)}
                className="no-min shrink-0 h-9 px-3.5 rounded-[9px] text-[13px] font-medium whitespace-nowrap transition-colors"
                style={tab === x.key ? { background: 'var(--card)', color: 'var(--ink)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' } : { color: 'var(--ink-2)' }}>{x.label}</button>
            ))}
          </div>
          <form onSubmit={e => { e.preventDefault(); jump(find); }} className="flex items-center gap-2 h-11 px-3 rounded-xl w-full sm:w-auto sm:min-w-[260px]" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
            <ScanLine size={16} strokeWidth={1.6} style={{ color: 'var(--ink-3)' }} />
            <input value={find} onChange={e => setFind(e.target.value)} placeholder="Return AWB, order or SKU" aria-label="Find a return" className="flex-1 min-w-0 bg-transparent outline-none text-sm font-mono" style={{ color: 'var(--ink)' }} />
            <ScanButton inline={false} className="!w-9 !h-9 -mr-1.5" size={16} onScan={v => { setFind(v); jump(v); }} label="Scan a return label" />
          </form>
        </div>

        {msg && !open && <p className={`text-sm ${msg.ok ? 'text-[#2f7d55]' : 'text-[#b3402f]'}`}>{msg.text}</p>}

        <div className={`rounded-2xl border overflow-hidden ${t.card}`}>
          {loading ? <div className={`p-6 text-sm ${t.ink3}`}>Loading claims</div>
            : rows.length === 0 ? <div className={`p-10 text-center text-sm ${t.ink3}`}>Nothing here. Flipkart Sync adds new claimable returns twice a day.</div>
            : rows.map(r => {
              const left = daysLeft(r.deadline);
              return (
                <button key={r.id} type="button" onClick={() => openClaim(r.id)}
                  className={`w-full text-left grid grid-cols-[48px_1fr_auto] gap-3 items-center px-4 py-3 border-b last:border-b-0 ${t.line} transition-colors ${isDark ? 'hover:bg-white/[0.03]' : 'hover:bg-black/[0.02]'}`}>
                  <div className="w-12 h-12 rounded-lg bg-white overflow-hidden border border-black/[0.06]">
                    {r.product_image && <img src={r.product_image} alt="" className="w-full h-full object-contain" referrerPolicy="no-referrer" loading="lazy" />}
                  </div>
                  <div className="min-w-0 grid gap-0.5">
                    <span className={`text-sm font-medium font-mono truncate ${t.ink}`}>{r.sku || r.title}</span>
                    <span className={`text-xs truncate ${t.ink3}`}><span className="font-mono">{r.order_id}</span> · {plain(['new', 'draft', 'error', 'queued'].includes(r.state) ? (r.return_reason || 'Return') : (r.issue_type || r.return_reason || 'Return'))}{r.account_id ? ` · ${r.account_id[1]}` : ''}{r.submitted_at && !['new', 'draft', 'error'].includes(r.state) ? ` · claimed ${shortDate(r.submitted_at)}` : ''}</span>
                  </div>
                  <div className="grid justify-items-end gap-1">
                    <span className={`text-sm tabular-nums ${t.ink}`} title={r.state === 'approved' ? `Paid ${rupees(r.approved_amount)} of ${rupees(r.claim_amount || r.total_price)}` : undefined}>
                      {r.state === 'approved' ? rupees(r.approved_amount) : rupees(r.total_price)}{r.state === 'approved' && (r.claim_amount || r.total_price) > r.approved_amount + 1 ? <span className={`text-xs ${t.ink3}`}> of {rupees(r.claim_amount || r.total_price)}</span> : null}</span>
                    {['new', 'draft', 'error'].includes(r.state)
                      ? <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded ${left <= 15 ? 'text-[#b3402f] bg-[#b3402f]/10' : `${t.ink3} ${t.sunk}`}`}>{left} days left</span>
                      : <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded ${chip(r.state)}`}>{statusText(r.claim_status, r.state)}</span>}
                  </div>
                </button>
              );
            })}
          {!loading && rows.length < total && (
            <button type="button" disabled={moreBusy} onClick={loadMore} className="w-full h-12 text-sm font-medium disabled:opacity-50" style={{ borderTop: '1px solid var(--line)', color: 'var(--ink-2)' }}>
              {moreBusy ? 'Loading' : `Show ${Math.min(PAGE, total - rows.length)} more · ${rows.length} of ${total}`}
            </button>
          )}
        </div>

      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-[2px]" onClick={() => setOpen(null)}>
          <div onClick={e => e.stopPropagation()} className="h-full w-full sm:max-w-[520px] overflow-y-auto glass-strong border-y-0 border-r-0 shadow-2xl">
            <div className={`sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-3 border-b ${t.line} glass-strong border-x-0 border-t-0`}>
              <div className="min-w-0">
                <div className={`text-sm font-semibold truncate ${t.ink}`}>{open.title || open.sku}</div>
                <div className={`text-xs font-mono ${t.ink3}`}>{open.order_id}</div>
              </div>
              <button type="button" aria-label="Close" onClick={() => setOpen(null)} className={`w-9 h-9 grid place-items-center rounded-lg ${t.ink2}`}><X size={18} strokeWidth={1.5} /></button>
            </div>
            <div className="p-5 grid gap-5">
              <div className={`grid grid-cols-[88px_1fr] gap-4 p-4 rounded-2xl border ${t.card}`}>
                <div className="w-[88px] h-[88px] rounded-xl bg-white overflow-hidden border border-black/[0.06]">
                  {open.image && <img src={open.image} alt="" className="w-full h-full object-contain" referrerPolicy="no-referrer" />}
                </div>
                <dl className={`grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px] ${t.ink2}`}>
                  <dt className={t.ink3}>Value</dt><dd className="tabular-nums">{rupees(open.total_price)} · {open.quantity} unit{open.quantity === 1 ? '' : 's'}</dd>
                  <dt className={t.ink3}>Return</dt><dd>{open.return_reason || open.return_type}</dd>
                  <dt className={t.ink3}>Tracking</dt><dd className="font-mono">{open.tracking_id || '—'}</dd>
                  <dt className={t.ink3}>Claim by</dt><dd>{open.deadline} ({daysLeft(open.deadline)} days)</dd>
                  <dt className={t.ink3}>Status</dt><dd>{statusText(open.claim_status, open.state as State)}{open.approved_amount ? ` · ${rupees(open.approved_amount)} approved` : ''}</dd>
                </dl>
              </div>
              {open.send_error && <p className="text-sm text-[#b3402f]">Last send failed: {open.send_error}</p>}

              {open.expectation === 'dont_expect' ? (
                <p className={`text-sm ${t.ink2}`}>Flipkart marked this return as not coming back physically, so no photos are needed. Queue it and Flipkart Sync files it as is.</p>
              ) : editable ? (
                <>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <label className={`grid gap-1.5 text-xs ${t.ink3}`}>Issue area
                      <select className={fieldCls} value={form.product_type} onChange={e => setForm(f => ({ ...f, product_type: e.target.value, issue_type: '' }))}>
                        <option value="">Choose</option>
                        {Object.keys(issues).map(a => <option key={a}>{a}</option>)}
                      </select>
                    </label>
                    <label className={`grid gap-1.5 text-xs ${t.ink3}`}>Units affected
                      <input type="number" min={1} max={open.quantity || 1} className={fieldCls} value={form.quantity_affected}
                        onChange={e => setForm(f => ({ ...f, quantity_affected: Math.max(1, Number(e.target.value) || 1) }))} />
                    </label>
                  </div>
                  <label className={`grid gap-1.5 text-xs ${t.ink3}`}>Issue
                    <select className={fieldCls} value={form.issue_type} disabled={!form.product_type} onChange={e => setForm(f => ({ ...f, issue_type: e.target.value }))}>
                      <option value="">{form.product_type ? 'Choose' : 'Choose the area first'}</option>
                      {areaIssues.map(i => <option key={i}>{i}</option>)}
                    </select>
                  </label>

                  <div className="grid gap-2">
                    <span className={`text-xs ${t.ink3}`}>Shipping label photo</span>
                    <div className="flex items-center gap-3">
                      {(label || open.label) && <img src={label ? label.preview : `/web/image/${open.label!.id}`} alt="Shipping label" className="w-20 h-20 rounded-lg object-cover border border-black/[0.06]" />}
                      <button type="button" onClick={() => labelInput.current?.click()} className={`inline-flex items-center gap-2 h-10 px-3 rounded-lg border text-sm ${t.card} ${t.ink}`}>
                        <Camera size={16} strokeWidth={1.5} />{label || open.label ? 'Retake' : 'Take photo'}
                      </button>
                      <input ref={labelInput} type="file" accept="image/*" capture="environment" hidden
                        onChange={async e => { const f = e.target.files?.[0]; if (f) setLabel(await shrink(f)); e.target.value = ''; }} />
                    </div>
                  </div>

                  <div className="grid gap-2">
                    <span className={`text-xs ${t.ink3}`}>Product photos · {photoCount} added{photoCount < 3 ? `, at least 3 needed` : ", add as many as you like"}</span>
                    <div className="flex flex-wrap gap-2">
                      {open.photos.filter(p => !removePhotos.includes(p.id)).map(p => (
                        <div key={p.id} className="relative">
                          <img src={`/web/image/${p.id}`} alt={p.name} className="w-20 h-20 rounded-lg object-cover border border-black/[0.06]" />
                          <button type="button" aria-label="Remove photo" onClick={() => setRemovePhotos(r => [...r, p.id])} className="absolute -top-1.5 -right-1.5 w-6 h-6 grid place-items-center rounded-full bg-black/70 text-white"><X size={12} /></button>
                        </div>
                      ))}
                      {photos.map((p, i) => (
                        <div key={i} className="relative">
                          <img src={p.preview} alt={p.name} className="w-20 h-20 rounded-lg object-cover border border-black/[0.06]" />
                          <button type="button" aria-label="Remove photo" onClick={() => setPhotos(ps => ps.filter((_, j) => j !== i))} className="absolute -top-1.5 -right-1.5 w-6 h-6 grid place-items-center rounded-full bg-black/70 text-white"><X size={12} /></button>
                        </div>
                      ))}
                      <button type="button" onClick={() => photoInput.current?.click()} className={`w-20 h-20 grid place-items-center rounded-lg border border-dashed ${t.line} ${t.ink3}`} aria-label="Add photos">
                        <ImagePlus size={20} strokeWidth={1.5} />
                      </button>
                      <input ref={photoInput} type="file" accept="image/*" capture="environment" multiple hidden
                        onChange={async e => { const fs = Array.from(e.target.files || []); const add = await Promise.all(fs.map(shrink)); setPhotos(p => [...p, ...add]); e.target.value = ''; }} />
                    </div>
                  </div>

                  {open.video && (
                    <div className="grid gap-2">
                      <span className={`text-xs ${t.ink3}`}>Unboxing video{open.vms_status ? ` · ${open.vms_status}` : ''}</span>
                      <video src={`/web/content/${open.video.id}`} controls playsInline preload="metadata" className="w-full max-h-56 rounded-lg bg-black" />
                    </div>
                  )}
                  <div className={`grid gap-2 text-xs ${t.ink3}`}>
                    <span>Description · choose the issue, then Write with AI or pick a draft</span>
                    <span className="flex flex-wrap gap-1.5"><button type="button" disabled={!form.issue_type || aiBusy}
                          onClick={async () => { setAiBusy(true); setMsg(null);
                            try { const text = await odooCall<string>('flipkart.spf.claim', 'ai_describe', [open.id, form.product_type, form.issue_type, form.quantity_affected, form.description, photos.length + (label ? 1 : 0), !!open.video], {}); setForm(f => ({ ...f, description: text })); }
                            catch (e: any) { setMsg({ ok: false, text: e?.message || 'AI could not write it' }); }
                            setAiBusy(false); }}
                          className={`h-8 px-2.5 rounded-lg text-[12px] font-medium disabled:opacity-40`} style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>{aiBusy ? 'Writing' : 'Write with AI'}</button>{(send?.drafts || []).map(d => (
                        <button key={d.name + d.text.slice(0, 8)} type="button" disabled={!form.issue_type}
                          onClick={() => setForm(f => ({ ...f, description: fillDraft(d.text, open, f.product_type, f.issue_type, f.quantity_affected) }))}
                          className={`h-8 px-2.5 rounded-lg border text-[12px] ${t.line} ${t.ink2} disabled:opacity-40`}>{d.name || 'Draft'}</button>))}</span>
                    <textarea rows={5} className={`w-full px-3 py-2 rounded-lg border text-sm leading-relaxed ${t.field}`} value={form.description}
                      onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="What was wrong with the return, in plain words" aria-label="Description" />
                  </div>
                </>
              ) : (
                <div className={`text-sm grid gap-1 ${t.ink2}`}>
                  <div><span className={t.ink3}>Issue: </span>{open.product_type} · {open.issue_type}</div>
                  {open.description && <p className="whitespace-pre-wrap">{open.description}</p>}
                  {open.claim_id && <div className="font-mono text-xs">Claim {open.claim_id}</div>}
                </div>
              )}

              {msg && <p className={`text-sm ${msg.ok ? 'text-[#2f7d55]' : 'text-[#b3402f]'}`}>{msg.text}</p>}
              {(editable || open.expectation === 'dont_expect') && ['new', 'draft', 'error'].includes(open.state) && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy || !ready} onClick={() => save(true)}
                    className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium disabled:opacity-40 active:scale-[0.97] transition-transform">
                    <Send size={16} strokeWidth={1.5} />Queue to send
                  </button>
                  {open.expectation !== 'dont_expect' && (
                    <button type="button" disabled={busy} onClick={() => save(false)} className={`h-11 px-4 rounded-xl border text-sm font-medium ${t.card} ${t.ink}`}>Save</button>
                  )}
                  {open.expectation !== 'dont_expect' && (
                    <button type="button" onClick={() => { const c = open; setOpen(null); setCapture({ start: c }); }} className={`inline-flex items-center gap-2 h-11 px-4 rounded-xl border text-sm font-medium ${t.card} ${t.ink}`}>
                      <Camera size={16} strokeWidth={1.5} />Use camera</button>
                  )}
                  <button type="button" disabled={busy} onClick={skip} className={`inline-flex items-center gap-2 h-11 px-4 rounded-xl text-sm ${t.ink2}`}>
                    <Ban size={15} strokeWidth={1.5} />No claim
                  </button>
                </div>
              )}
              {open.state === 'queued' && (
                <button type="button" onClick={async () => { await odooCall('flipkart.spf.claim', 'action_unqueue', [[open.id]], {}); setOpen(null); load(); }}
                  className={`justify-self-start h-10 px-4 rounded-xl border text-sm ${t.card} ${t.ink}`}>Take back to edit</button>
              )}
            </div>
          </div>
        </div>
      )}
      {queuedTick && <DoneTick title="Claim queued" sub={`${queuedTick}: Flipkart Sync files it with Flipkart shortly`} onDone={closeTick} />}
      {capture && (
        <ClaimCapture start={capture.start} resolve={resolve} issues={issues} drafts={send?.drafts || []}
          onSave={saveCapture}
          onAiWrite={(c, f, photoCount, hasVideo) => odooCall<string>('flipkart.spf.claim', 'ai_describe', [c.id, f.product_type, f.issue_type, f.quantity_affected, f.description, photoCount, hasVideo], {})}
          onSkip={async c => { await odooCall('flipkart.spf.claim', 'action_skip', [[c.id]], {}); load(); }}
          onClose={() => { setCapture(null); load(); }} />
      )}

      {editSend && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-[2px]" onClick={() => setEditSend(null)}>
          <div onClick={e => e.stopPropagation()} className="h-full w-full sm:max-w-[520px] overflow-y-auto glass-strong border-y-0 border-r-0 shadow-2xl">
            <div className={`sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-3 border-b ${t.line} glass-strong border-x-0 border-t-0`}>
              <div><div className={`text-sm font-semibold ${t.ink}`}>Send settings</div>
                <div className={`text-xs ${t.ink3}`}>Flipkart Sync files queued claims every 10 minutes from 7 am to 11 pm, beside its other jobs · {editSend.sent_today} sent today</div></div>
              <button type="button" aria-label="Close" onClick={() => setEditSend(null)} className={`w-9 h-9 grid place-items-center rounded-lg ${t.ink2}`}><X size={18} strokeWidth={1.5} /></button>
            </div>
            <div className="p-5 grid gap-5">
              <div className="grid grid-cols-2 gap-3">
                {([['per_run', 'Claims per run', 1, 20], ['daily_max', 'Most claims a day', 1, 300], ['gap_min', 'Shortest gap, seconds', 10, 900], ['gap_max', 'Longest gap, seconds', 10, 1800]] as const).map(([k, l, lo, hi]) => (
                  <label key={k} className={`grid gap-1.5 text-xs ${t.ink3}`}>{l}
                    <input type="number" min={lo} max={hi} value={(editSend as any)[k]} onChange={e => setEditSend(s => s && ({ ...s, [k]: Number(e.target.value) }))} className={fieldCls} />
                  </label>
                ))}
              </div>
              <div className="grid gap-2">
                <span className={`text-xs ${t.ink3}`}>Refresh times (IST) · claimable returns and claim statuses update at these times; up to {editSend.per_run} queued claims go out every 10 minutes</span>
                <div className="flex flex-wrap gap-2 items-center">
                  {editSend.times.map((tm, i) => (
                    <span key={i} className={`inline-flex items-center rounded-lg border ${t.line}`}>
                      <input type="time" value={tm} onChange={e => setEditSend(s => s && ({ ...s, times: s.times.map((x, j) => j === i ? e.target.value : x) }))} className={`h-9 px-2 bg-transparent text-sm ${t.ink}`} />
                      {editSend.times.length > 1 && <button type="button" aria-label="Remove time" onClick={() => setEditSend(s => s && ({ ...s, times: s.times.filter((_, j) => j !== i) }))} className={`px-2 ${t.ink3}`}><X size={14} /></button>}
                    </span>
                  ))}
                  {editSend.times.length < 8 && <button type="button" onClick={() => setEditSend(s => s && ({ ...s, times: [...s.times, '14:00'] }))} className={`inline-flex items-center gap-1 h-9 px-3 rounded-lg border text-sm ${t.line} ${t.ink2}`}><Plus size={14} />Add time</button>}
                </div>
              </div>
              <div className="grid gap-3">
                <span className={`text-xs ${t.ink3}`}>Description drafts · {'{order_id} {return_id} {item} {issue} {area} {units}'} are filled in</span>
                {editSend.drafts.map((d, i) => (
                  <div key={i} className={`grid gap-2 p-3 rounded-xl border ${t.line}`}>
                    <div className="flex gap-2">
                      <input value={d.name} placeholder="Name" onChange={e => setEditSend(s => s && ({ ...s, drafts: s.drafts.map((x, j) => j === i ? { ...x, name: e.target.value } : x) }))} className={fieldCls} />
                      <button type="button" aria-label="Delete draft" onClick={() => setEditSend(s => s && ({ ...s, drafts: s.drafts.filter((_, j) => j !== i) }))} className={`w-10 shrink-0 grid place-items-center rounded-lg border ${t.line} ${t.ink3}`}><Trash2 size={15} strokeWidth={1.5} /></button>
                    </div>
                    <textarea rows={4} value={d.text} onChange={e => setEditSend(s => s && ({ ...s, drafts: s.drafts.map((x, j) => j === i ? { ...x, text: e.target.value } : x) }))} className={`w-full px-3 py-2 rounded-lg border text-sm leading-relaxed ${t.field}`} />
                  </div>
                ))}
                <button type="button" onClick={() => setEditSend(s => s && ({ ...s, drafts: [...s.drafts, { name: '', text: '' }] }))} className={`justify-self-start inline-flex items-center gap-1 h-9 px-3 rounded-lg border text-sm ${t.line} ${t.ink2}`}><Plus size={14} />Add draft</button>
              </div>
              {msg && <p className={`text-sm ${msg.ok ? 'text-[#2f7d55]' : 'text-[#b3402f]'}`}>{msg.text}</p>}
              <button type="button" disabled={busy} onClick={async () => {
                  setBusy(true); setMsg(null);
                  try { const r = await odooCall<SendSettings>('flipkart.spf.claim', 'set_send_settings', [{ per_run: editSend.per_run, gap_min: editSend.gap_min, gap_max: editSend.gap_max, daily_max: editSend.daily_max, times: editSend.times, drafts: editSend.drafts }], {});
                    setSend(r); setEditSend(null); setMsg({ ok: true, text: 'Send settings saved' }); }
                  catch (e: any) { setMsg({ ok: false, text: e?.message || 'Could not save' }); }
                  setBusy(false);
                }} className="justify-self-start h-11 px-5 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium disabled:opacity-40">Save settings</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
