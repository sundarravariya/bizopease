import { useCallback, useEffect, useState } from 'react';
import { useTheme } from '../../../context/ThemeContext';
import { getStoredAuth, getWorkspaceSlug } from '../../../config/tenant';
import { configureQzSecurity } from '../../../utils/qzSign';
import { Download, FileText, Printer, RefreshCw, CheckCircle2, AlertCircle, Tag } from 'lucide-react';

// Label batches uploaded by the Flipkart Sync PC app (control plane keeps today + yesterday).
interface LabelFile { name: string; size: number; }
interface BatchMeta {
  created_at?: string;
  shipments?: number;
  labels?: number;
  verified?: boolean;
  rtd_marked?: number;
  rtd_failed?: number;
  orders?: { order_id: string; tracking_id?: string; sku?: string; qty?: number }[];
}
interface Batch { account: string; date: string; batch: string; files: LabelFile[]; meta: BatchMeta | null; }

// Only the PDF is offered for download; thermal printing goes through the Print button (ZPL via QZ Tray).
const FILE_INFO: Record<string, { label: string; hint: string; icon: any }> = {
  'labels.pdf':  { label: 'PDF',  hint: 'View or print on any printer', icon: FileText },
};

function prettySize(bytes: number) {
  return bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function prettyDate(iso: string) {
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() + 5.5 * 3600e3 - 864e5).toISOString().slice(0, 10);
  if (iso === today) return 'Today';
  if (iso === yesterday) return 'Yesterday';
  return new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export default function ShippingLabels() {
  const { isDark } = useTheme();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [account, setAccount] = useState<string>('all');
  const token = getStoredAuth()?.token || '';
  // Works with either sign-in: the control-plane token if present, otherwise the Odoo session cookie +
  // this workspace (the server checks the session belongs to it).
  const workspace = getWorkspaceSlug() || getStoredAuth()?.workspace || '';
  const authHeaders: Record<string, string> = { 'X-Workspace': workspace, ...(token ? { Authorization: `Bearer ${token}` } : {}) };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await fetch('/api/labels', { headers: authHeaders, credentials: 'same-origin' });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error || r.statusText);
      setBatches(body);
    } catch (e: any) {
      setError(e.message || 'Could not load label batches');
    } finally {
      setLoading(false);
    }
  }, [token, workspace]);

  useEffect(() => { load(); }, [load]);

  // ---- Direct printing through QZ Tray: Flipkart's own ZPL commands, sent raw like Seller Hub does ----
  const [qzPrinter, setQzPrinter] = useState(() => localStorage.getItem('qz_shipping_label_printer') || '');
  const [printers, setPrinters] = useState<string[] | null>(null);
  const [printing, setPrinting] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const connectQz = async () => {
    const qz = (window as any).qz;
    if (!qz) throw new Error('QZ Tray not detected. Install and start QZ Tray on this computer.');
    configureQzSecurity(qz);
    if (!qz.websocket.isActive()) await qz.websocket.connect();
    return qz;
  };
  const pickPrinter = async () => {
    try {
      const qz = await connectQz();
      const list = await qz.printers.find();
      setPrinters((Array.isArray(list) ? list : [list]).filter((p: string) => p !== 'Flipkart Label Printer'));
    } catch (e: any) { setNotice({ ok: false, text: e?.message || 'Cannot connect to QZ Tray' }); }
  };
  const choosePrinter = (name: string) => {
    setQzPrinter(name); localStorage.setItem('qz_shipping_label_printer', name); setPrinters(null);
  };
  const printBatch = async (b: Batch) => {
    if (!qzPrinter) { pickPrinter(); return; }
    const id = `${b.account}/${b.date}/${b.batch}`;
    setPrinting(id); setNotice(null);
    try {
      const q = new URLSearchParams({ account: b.account, date: b.date, batch: b.batch, file: 'labels.zpl' });
      const r = await fetch(`/api/labels/file?${q}`, { headers: authHeaders, credentials: 'same-origin' });
      if (!r.ok) throw new Error('ZPL file not found for this batch');
      const zpl = await r.text();
      const qz = await connectQz();
      await qz.print(qz.configs.create(qzPrinter), [zpl]);
      setNotice({ ok: true, text: `${b.meta?.labels ?? ''} labels sent to ${qzPrinter}` });
    } catch (e: any) {
      setNotice({ ok: false, text: e?.message || 'Print failed' });
    } finally { setPrinting(null); }
  };

  const download = async (b: Batch, f: LabelFile) => {
    try {
      const q = new URLSearchParams({ account: b.account, date: b.date, batch: b.batch, file: f.name });
      const r = await fetch(`/api/labels/file?${q}`, { headers: authHeaders, credentials: 'same-origin' });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Download failed');
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');
      a.href = url; a.download = `${b.account}_${b.date}_${b.batch}_${f.name}`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e: any) {
      setNotice({ ok: false, text: e?.message || 'Download failed' });
    }
  };

  const card = isDark ? 'bg-[#161d31] border-[#283046]' : 'bg-white border-gray-200';
  const muted = isDark ? 'text-[#6a7a9a]' : 'text-gray-500';
  const strong = isDark ? 'text-white' : 'text-gray-900';
  const accounts = Array.from(new Set(batches.map(b => b.account))).sort();
  const visible = account === 'all' ? batches : batches.filter(b => b.account === account);
  const grouped = visible.reduce<Record<string, Batch[]>>((acc, b) => ((acc[b.date] ||= []).push(b), acc), {});

  return (
    <div className="p-4 md:p-6 space-y-5 max-w-5xl">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#e8d47a]/10 flex items-center justify-center"><Tag size={18} className="text-[#e8d47a]" /></div>
        <div className="flex-1">
          <h2 className={`text-xl font-bold tracking-tight ${strong}`}>Shipping Labels</h2>
          <p className={`text-xs ${muted}`}>Batches created by Flipkart Sync after Mark RTD · kept for today and yesterday</p>
        </div>
        <button onClick={pickPrinter} title="Thermal printer used for direct ZPL printing (via QZ Tray)"
          className={`btn-secondary text-xs px-3 py-1.5 flex items-center gap-1.5 ${qzPrinter ? '' : 'text-amber-400'}`}>
          <Printer size={14} /> {qzPrinter || 'Choose printer'}
        </button>
        <button onClick={load} className="btn-primary" disabled={loading}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {printers && (
        <div className={`rounded-2xl border p-4 space-y-2 ${card}`}>
          <div className={`text-sm font-semibold ${strong}`}>Choose the thermal label printer</div>
          <div className="flex flex-wrap gap-2">
            {printers.map(p => (
              <button key={p} onClick={() => choosePrinter(p)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold ${p === qzPrinter ? 'bg-[#e8d47a] text-white' : isDark ? 'bg-[#283046] text-[#b4b7bd]' : 'bg-gray-100 text-gray-700'}`}>{p}</button>
            ))}
            <button onClick={() => setPrinters(null)} className={`text-xs underline ${muted}`}>Cancel</button>
          </div>
        </div>
      )}
      {notice && (
        <div className={`flex items-center gap-2 text-sm rounded-xl px-4 py-3 ${notice.ok ? 'text-green-500 bg-green-500/10' : 'text-red-400 bg-red-500/10'}`}>
          {notice.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />} {notice.text}
        </div>
      )}

      {accounts.length > 0 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Flipkart account">
          {['all', ...accounts].map(a => (
            <button key={a} role="tab" aria-selected={account === a} onClick={() => setAccount(a)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition active:scale-[.97] ${account === a
                ? 'bg-[#e8d47a] text-white'
                : isDark ? 'bg-[#283046] text-[#b4b7bd] hover:bg-[#2f3a55]' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
              {a === 'all' ? 'All accounts' : a}
              <span className="ml-1.5 opacity-70">{a === 'all' ? batches.length : batches.filter(b => b.account === a).length}</span>
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 text-sm text-red-400 bg-red-500/10 rounded-xl px-4 py-3"><AlertCircle size={16} /> {error}</div>
      )}

      {!loading && !error && batches.length === 0 && (
        <div className={`rounded-2xl border p-8 text-center ${card}`}>
          <p className={`text-sm ${muted}`}>No label batches yet. They appear here after each Flipkart Sync order run.</p>
        </div>
      )}

      {Object.entries(grouped).map(([date, list]) => (
        <section key={date} className="space-y-3">
          <h3 className={`text-sm font-semibold ${muted}`}>{prettyDate(date)} · {date}</h3>
          {list.map(b => {
            const m = b.meta || {};
            const id = `${b.account}/${b.date}/${b.batch}`;
            const ok = m.verified && (m.rtd_failed || 0) === 0;
            return (
              <div key={id} className={`rounded-2xl border p-4 space-y-3 ${card}`}>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex-1 min-w-[180px]">
                    <div className={`font-semibold ${strong}`}><span className="text-[#e8d47a]">{b.account}</span> · Batch {b.batch.replace(/^(\d\d)(\d\d)(\d\d)$/, '$1:$2')}</div>
                    <div className={`text-xs ${muted}`}>
                      {m.labels ?? '—'} labels · {m.shipments ?? '—'} shipments
                      {m.rtd_marked !== undefined && ` · ${m.rtd_marked} marked RTD`}
                    </div>
                  </div>
                  <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full ${ok ? 'bg-green-500/10 text-green-500' : 'bg-amber-500/10 text-amber-500'}`}>
                    {ok ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
                    {ok ? 'Count verified' : m.verified === false ? 'Count mismatch' : 'Check batch'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {b.files.some(f => f.name === 'labels.zpl') && (
                    <button onClick={() => printBatch(b)} disabled={printing === id}
                      title={qzPrinter ? `Send Flipkart's ZPL to ${qzPrinter} via QZ Tray` : 'Choose a printer first'}
                      className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold bg-[#e8d47a] hover:bg-[#cdb54f] text-white transition active:scale-[.97] disabled:opacity-60">
                      {printing === id ? <RefreshCw size={15} className="animate-spin" /> : <Printer size={15} />} Print
                    </button>
                  )}
                  {b.files.filter(f => FILE_INFO[f.name]).map(f => {
                    const info = FILE_INFO[f.name];
                    const Icon = info.icon;
                    return (
                      <button key={f.name} onClick={() => download(b, f)} title={info.hint}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition active:scale-[.97] ${isDark ? 'border-[#3b4253] hover:bg-[#283046] text-white' : 'border-gray-200 hover:bg-gray-50 text-gray-800'}`}>
                        <Icon size={15} /> <span className="font-semibold">{info.label}</span>
                        <span className={`text-xs ${muted}`}>{prettySize(f.size)}</span> <Download size={13} className={muted} />
                      </button>
                    );
                  })}
                  {m.orders?.length ? (
                    <button onClick={() => setOpen(open === id ? null : id)} className={`text-xs underline ${muted}`}>
                      {open === id ? 'Hide orders' : `Show ${m.orders.length} orders`}
                    </button>
                  ) : null}
                </div>
                {open === id && m.orders && (
                  <div className={`text-xs rounded-xl p-3 max-h-64 overflow-auto ${isDark ? 'bg-[#0f1426]' : 'bg-gray-50'}`}>
                    {m.orders.map(o => (
                      <div key={o.order_id + (o.tracking_id || '')} className={`flex gap-3 py-0.5 ${strong}`}>
                        <span className="font-mono">{o.order_id}</span>
                        <span className={muted}>{o.tracking_id}</span>
                        <span className="flex-1 truncate">{o.sku}{o.qty ? ` ×${o.qty}` : ''}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
