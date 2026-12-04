import { useState, useEffect, useRef, useCallback } from 'react';
import { searchRead, odooCall } from '../../../services/odoo';
import { useTheme } from '../../../context/ThemeContext';
import { scanBarcode, isNative } from '../../../services/native';
import BulkDeleteBar from '../../ui/BulkDeleteBar';
import {
  RefreshCw, Scan, CheckCircle2, AlertCircle,
  Upload, RotateCcw, PackageSearch, X, Search, ScanLine, Package, Ban, Camera,
} from 'lucide-react';

interface ScanMatch {
  id: number;
  return_id: string;
  tracking_id: string;
  fsn: string;
  sku: string;
  product_id: [number, string] | false;
  quantity: number;
  return_reason: string;
}

interface ReturnRecord {
  id: number;
  return_id: string;
  tracking_id: string;
  fsn: string;
  sku: string;
  product_id: [number, string] | false;
  quantity: number;
  state: 'draft' | 'scanned' | 'processed' | 'rejected' | 'cancelled';
  return_requested_date: string;
  return_type: string;
  return_reason: string;
  account_id: [number, string] | false;
  selected: boolean;
}

interface WizComponent {
  product_id: number;
  name: string;
  default_code: string;
  qty: number;
  selected: boolean;
}

interface Account { id: number; name: string; }

const STATE_META: Record<string, { label: string; cls: string }> = {
  draft:     { label: 'Pending',   cls: 'badge-gray' },
  scanned:   { label: 'Scanned',   cls: 'badge-violet' },
  processed: { label: 'Inwarded',  cls: 'badge-green' },
  rejected:  { label: 'Rejected',  cls: 'badge-red' },
  cancelled: { label: 'Cancelled', cls: 'badge-amber' },
};

const TABS = ['all', 'draft', 'scanned', 'processed', 'rejected', 'cancelled'] as const;

export default function ReturnsManagement() {
  const { isDark } = useTheme();
  const fileRef = useRef<HTMLInputElement>(null);

  // Single account selector — used for both filtering the table AND as upload target
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState<number | ''>('');

  const [items, setItems] = useState<ReturnRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [tab, setTab] = useState<typeof TABS[number]>('all');
  const [search, setSearch] = useState('');
  const [scanInput, setScanInput] = useState('');
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);

  // Scan wizard
  const [wizOpen, setWizOpen] = useState(false);
  const [wizTracking, setWizTracking] = useState('');
  const [wizMatch, setWizMatch] = useState<ScanMatch | null | undefined>(undefined);
  const [wizComponents, setWizComponents] = useState<WizComponent[]>([]);
  const [wizBusy, setWizBusy] = useState(false);
  const [wizStats, setWizStats] = useState({ inwarded: 0, rejected: 0 });
  const wizInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    sync();
    searchRead<Account>('flipkart.account', { fields: ['id', 'name'], limit: 50 })
      .then(r => { if (Array.isArray(r) && r.length) { setAccounts(r); if (r.length === 1) setAccountId(r[0].id); } })
      .catch(() => {});
  }, []);

  const showMsg = (ok: boolean, msg: string) => {
    setToast({ ok, msg });
    setTimeout(() => setToast(null), 4000);
  };

  const sync = async () => {
    setLoading(true);
    try {
      const r = await searchRead<any>('flipkart.return.management', {
        fields: ['id', 'return_id', 'tracking_id', 'fsn', 'sku', 'product_id', 'quantity',
                 'state', 'return_requested_date', 'return_type', 'return_reason', 'account_id'],
        limit: 0,
        order: 'id desc',
      });
      if (Array.isArray(r)) setItems(r.map(x => ({ ...x, selected: false })));
    } catch (e: any) {
      showMsg(false, e?.message || 'Failed to load returns');
    } finally {
      setLoading(false);
    }
  };

  const doAction = async (method: string, ids: number[], successMsg: string) => {
    try {
      await odooCall('flipkart.return.management', method, [ids], {});
      showMsg(true, successMsg);
      await sync();
    } catch (e: any) {
      showMsg(false, e?.message || 'Action failed');
    }
  };

  // ── Wizard helpers ────────────────────────────────────────────────────────────

  const loadComponents = async (recId: number) => {
    try {
      const comps = await odooCall<WizComponent[]>(
        'flipkart.return.management', 'get_inward_components', [[recId]], {});
      setWizComponents(Array.isArray(comps) ? comps.map(c => ({ ...c, selected: true })) : []);
    } catch { setWizComponents([]); }
  };

  const wizIdentifyByTracking = useCallback(async (tid: string) => {
    if (!tid.trim()) return;
    setWizBusy(true); setWizMatch(undefined); setWizComponents([]);
    try {
      const [rec] = await searchRead<ScanMatch>('flipkart.return.management', {
        domain: [['tracking_id', '=', tid.trim()], ['state', '=', 'draft']],
        fields: ['id', 'return_id', 'tracking_id', 'fsn', 'sku', 'product_id', 'quantity', 'return_reason'],
        limit: 1,
      });
      setWizMatch(rec || null);
      if (rec) await loadComponents(rec.id);
    } catch (err: any) {
      showMsg(false, err?.message || 'Lookup failed');
      setWizMatch(null);
    } finally {
      setWizBusy(false);
    }
  }, []);

  // Pre-populate wizard from a known record (table row "Inward" click)
  const openWizardForRecord = (r: ReturnRecord) => {
    const match: ScanMatch = {
      id: r.id,
      return_id: r.return_id,
      tracking_id: r.tracking_id,
      fsn: r.fsn,
      sku: r.sku,
      product_id: r.product_id,
      quantity: r.quantity,
      return_reason: r.return_reason,
    };
    setWizOpen(true);
    setWizTracking(r.tracking_id);
    setWizMatch(match);
    setWizComponents([]);
    setWizStats({ inwarded: 0, rejected: 0 });
    loadComponents(r.id);
  };

  const openWizard = () => {
    setWizOpen(true);
    setWizTracking('');
    setWizMatch(undefined);
    setWizComponents([]);
    setWizStats({ inwarded: 0, rejected: 0 });
    setTimeout(() => wizInputRef.current?.focus(), 80);
  };

  const resetScan = () => {
    setWizTracking(''); setWizMatch(undefined); setWizComponents([]);
    setTimeout(() => wizInputRef.current?.focus(), 50);
  };

  const wizIdentify = (e?: React.FormEvent) => {
    e?.preventDefault();
    wizIdentifyByTracking(wizTracking);
  };

  // Scan bar: open wizard pre-identified instead of direct inward
  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = scanInput.trim();
    if (!val) return;
    setScanInput('');
    setWizOpen(true);
    setWizTracking(val);
    setWizMatch(undefined);
    setWizComponents([]);
    setWizStats({ inwarded: 0, rejected: 0 });
    wizIdentifyByTracking(val);
  };

  const toggleComponent = (pid: number) =>
    setWizComponents(prev => prev.map(c => c.product_id === pid ? { ...c, selected: !c.selected } : c));

  const isKit = wizComponents.length > 1;
  const selectedComponents = wizComponents.filter(c => c.selected);

  const wizConfirm = async () => {
    if (!wizMatch) return;
    if (isKit && selectedComponents.length === 0) { showMsg(false, 'Select at least one component to inward.'); return; }
    setWizBusy(true);
    try {
      await odooCall('flipkart.return.management', 'action_inward_components',
        [[wizMatch.id], selectedComponents.map(c => ({ product_id: c.product_id, qty: c.qty }))], {});
      setWizStats(s => ({ ...s, inwarded: s.inwarded + 1 }));
      resetScan();
      sync();
    } catch (err: any) { showMsg(false, err?.message || 'Inward failed'); }
    finally { setWizBusy(false); }
  };

  const wizReject = async () => {
    if (!wizMatch) return;
    setWizBusy(true);
    try {
      await odooCall('flipkart.return.management', 'action_reject', [[wizMatch.id]], {});
      setWizStats(s => ({ ...s, rejected: s.rejected + 1 }));
      resetScan();
      sync();
    } catch (err: any) { showMsg(false, err?.message || 'Action failed'); }
    finally { setWizBusy(false); }
  };

  const handleUpload = async (file: File) => {
    if (!accountId) { showMsg(false, 'Select an account before uploading.'); return; }
    setUploading(true);
    try {
      const reader = new FileReader();
      reader.onload = async (ev) => {
        const base64 = (ev.target?.result as string)?.split(',')[1] || '';
        const wizardId = await odooCall<number>('flipkart.return.upload', 'create', [{
          file: base64, file_name: file.name, account_id: accountId,
        }], {});
        await odooCall('flipkart.return.upload', 'action_import', [[wizardId]], {});
        showMsg(true, `Imported ${file.name} successfully`);
        await sync();
        setUploading(false);
      };
      reader.readAsDataURL(file);
    } catch (e: any) {
      showMsg(false, e?.message || 'Upload failed');
      setUploading(false);
    }
  };

  const toggleSelect = (id: number) =>
    setItems(prev => prev.map(r => r.id === id ? { ...r, selected: !r.selected } : r));

  const toggleAll = () => {
    const vis = filtered;
    const allSel = vis.every(r => r.selected);
    const visIds = new Set(vis.map(r => r.id));
    setItems(prev => prev.map(r => visIds.has(r.id) ? { ...r, selected: !allSel } : r));
  };

  const selectedIds = items.filter(r => r.selected).map(r => r.id);

  const filtered = items.filter(r => {
    const matchTab = tab === 'all' || r.state === tab;
    const q = search.toLowerCase();
    const matchSearch = !search ||
      r.return_id?.toLowerCase().includes(q) ||
      r.tracking_id?.toLowerCase().includes(q) ||
      r.fsn?.toLowerCase().includes(q) ||
      r.sku?.toLowerCase().includes(q);
    const matchAccount = !accountId ||
      (Array.isArray(r.account_id) && r.account_id[0] === accountId);
    return matchTab && matchSearch && matchAccount;
  });

  const tabCounts = TABS.reduce((acc, t) => {
    acc[t] = t === 'all' ? items.length : items.filter(r => r.state === t).length;
    return acc;
  }, {} as Record<string, number>);

  const ic = `input text-xs py-1.5 px-2 ${isDark ? 'bg-[#1e2440] border-[#2a3250] text-white' : ''}`;

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Toast */}
      {toast && (
        <div className={`fixed top-5 right-5 z-50 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2 text-sm font-medium animate-fade-in
          ${toast.ok ? 'bg-green-500/15 border border-green-500/30 text-green-400' : 'bg-red-500/15 border border-red-500/30 text-red-400'}`}>
          {toast.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />} {toast.msg}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className={`text-xl font-black ${isDark ? 'text-white' : 'text-gray-900'}`}>Returns Management</h1>
          <p className={`text-xs mt-0.5 ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>
            {items.length} total &mdash; {items.filter(r => r.state === 'draft').length} pending &mdash; {items.filter(r => r.state === 'processed').length} inwarded
          </p>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          <button onClick={openWizard} className="btn-primary text-xs px-3 py-2">
            <ScanLine size={13} /> Scan Wizard
          </button>
          <button onClick={sync} disabled={loading} className="btn-secondary text-xs px-3 py-2">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Sync
          </button>
          <button onClick={() => fileRef.current?.click()} disabled={uploading || !accountId}
            className="btn-secondary text-xs px-3 py-2">
            <Upload size={13} className={uploading ? 'animate-spin' : ''} /> Upload CSV
          </button>
          <input ref={fileRef} type="file" accept=".csv" className="hidden"
            onChange={e => e.target.files?.[0] && handleUpload(e.target.files[0])} />
          {selectedIds.length > 0 && (
            <>
              <button onClick={() => doAction('action_confirm_inward', selectedIds, `${selectedIds.length} returns inwarded`)}
                className="btn-primary text-xs px-3 py-2">
                <CheckCircle2 size={13} /> Inward ({selectedIds.length})
              </button>
              <button onClick={() => doAction('action_reject', selectedIds, `${selectedIds.length} returns rejected`)}
                className="btn-secondary text-xs px-3 py-2 text-red-400 border-red-400/30">
                <X size={13} /> Reject
              </button>
            </>
          )}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {(['draft', 'scanned', 'processed', 'rejected', 'cancelled'] as const).map(s => (
          <button key={s} onClick={() => setTab(s)}
            className={`card p-3 text-left transition-all ${tab === s ? 'ring-2 ring-[#e8d47a]' : ''}`}>
            <p className={`text-lg font-black ${isDark ? 'text-white' : 'text-gray-900'}`}>{tabCounts[s] || 0}</p>
            <span className={`badge text-[10px] mt-1 ${STATE_META[s].cls}`}>{STATE_META[s].label}</span>
          </button>
        ))}
      </div>

      {/* Scan Bar */}
      <div className="card p-4 flex gap-3 items-center">
        <Scan size={18} className="text-[#e8d47a] flex-shrink-0" />
        <form onSubmit={handleScan} className="flex gap-2 flex-1 min-w-0">
          {/* camera icon sits inside the input on the right — no extra button slot */}
          <div className={`flex items-center flex-1 min-w-0 rounded-xl border px-3 py-2 ${isDark ? 'bg-[#1e2440] border-[#2a3250]' : 'bg-white border-gray-200'}`}>
            <input value={scanInput} onChange={e => setScanInput(e.target.value)}
              placeholder="Tracking ID / Return ID..."
              className={`flex-1 min-w-0 text-xs bg-transparent outline-none ${isDark ? 'text-white placeholder:text-[#4a5580]' : 'text-gray-900 placeholder:text-gray-400'}`} />
            {isNative() && (
              <button type="button" onClick={async () => {
                try { const v = await scanBarcode(); setScanInput(v); }
                catch (e: any) { showMsg(false, e?.message || 'Scan cancelled'); }
              }} className="ml-2 flex-shrink-0 text-[#e8d47a]">
                <Camera size={16} />
              </button>
            )}
          </div>
          <button type="submit" disabled={!scanInput} className="btn-primary text-xs px-4 py-2 flex-shrink-0">Open Wizard</button>
        </form>
      </div>

      {/* Tabs + Account filter + Search — single account dropdown */}
      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
        <div className={`flex gap-1 border-b flex-1 min-w-0 ${isDark ? 'border-[#2a3250]' : 'border-gray-200'}`}>
          {TABS.map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-3 py-2 text-xs font-semibold capitalize border-b-2 transition-all whitespace-nowrap ${tab === t
                ? 'border-[#e8d47a] text-[#e8d47a]'
                : `border-transparent ${isDark ? 'text-[#6a7a9a] hover:text-white' : 'text-gray-500 hover:text-gray-900'}`}`}>
              {t === 'all' ? 'All' : STATE_META[t]?.label} {tabCounts[t] > 0 ? `(${tabCounts[t]})` : ''}
            </button>
          ))}
        </div>
        <div className="flex gap-2 flex-shrink-0">
          {accounts.length > 0 && (
            <select value={accountId}
              onChange={e => setAccountId(e.target.value ? Number(e.target.value) : '')}
              className={ic}>
              <option value="">All Accounts</option>
              {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
          <div className="relative">
            <Search size={13} className={`absolute left-3 top-1/2 -translate-y-1/2 ${isDark ? 'text-[#4a5580]' : 'text-gray-400'}`} />
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Search FSN / SKU / ID..."
              className={`input pl-9 text-xs py-2 w-48 ${isDark ? 'bg-[#1e2440] border-[#2a3250] text-white' : ''}`} />
          </div>
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <div className="card h-48 flex items-center justify-center gap-3">
          <RefreshCw size={18} className="animate-spin text-[#e8d47a]" />
          <span className={`text-sm ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>Loading returns...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card flex flex-col items-center justify-center py-20 gap-3">
          <PackageSearch size={40} className="text-[#2a3250]" />
          <p className={`text-sm ${isDark ? 'text-[#5a6a8a]' : 'text-gray-500'}`}>No returns found. Click Sync or upload a CSV.</p>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data-table w-full">
              <thead>
                <tr>
                  <th className="w-10">
                    <input type="checkbox" onChange={toggleAll}
                      checked={filtered.length > 0 && filtered.every(r => r.selected)}
                      className="rounded border-[#2a3250]" />
                  </th>
                  <th>Return ID</th>
                  <th>Tracking ID</th>
                  <th>FSN</th>
                  <th>SKU</th>
                  <th>Product</th>
                  <th className="text-center">Qty</th>
                  <th>Date</th>
                  <th>Type</th>
                  <th className="text-center">State</th>
                  <th className="text-center">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(r => (
                  <tr key={r.id} className={r.selected ? (isDark ? 'bg-[#e8d47a]/5' : 'bg-violet-50') : ''}>
                    <td>
                      <input type="checkbox" checked={r.selected} onChange={() => toggleSelect(r.id)}
                        className="rounded border-[#2a3250]" />
                    </td>
                    <td className="font-semibold text-[#e8d47a] font-mono text-xs">{r.return_id || '--'}</td>
                    <td className={`font-mono text-xs ${isDark ? 'text-[#8897b5]' : 'text-gray-600'}`}>{r.tracking_id || '--'}</td>
                    <td className={`font-mono text-xs ${isDark ? 'text-[#e8d47a]' : 'text-violet-600'}`}>{r.fsn || '--'}</td>
                    <td className={`text-xs ${isDark ? 'text-[#8897b5]' : 'text-gray-600'}`}>{r.sku || '--'}</td>
                    <td className={`text-xs max-w-[150px] truncate ${isDark ? 'text-white' : 'text-gray-900'}`}>
                      {Array.isArray(r.product_id) ? r.product_id[1] : '--'}
                    </td>
                    <td className={`text-center font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}>{r.quantity}</td>
                    <td className={`text-xs ${isDark ? 'text-[#8897b5]' : 'text-gray-500'}`}>{r.return_requested_date || '--'}</td>
                    <td className={`text-xs ${isDark ? 'text-[#8897b5]' : 'text-gray-500'}`}>{r.return_type || '--'}</td>
                    <td className="text-center">
                      <span className={`badge ${STATE_META[r.state]?.cls || 'badge-gray'}`}>
                        {STATE_META[r.state]?.label || r.state}
                      </span>
                    </td>
                    <td className="text-center">
                      <div className="flex items-center justify-center gap-1">
                        {(r.state === 'draft' || r.state === 'scanned') && (
                          <button onClick={() => openWizardForRecord(r)}
                            className="btn-primary text-[10px] px-2 py-1">Inward</button>
                        )}
                        {r.state !== 'processed' && r.state !== 'rejected' && r.state !== 'cancelled' && (
                          <button onClick={() => doAction('action_reject', [r.id], 'Return rejected')}
                            className="btn-secondary text-[10px] px-2 py-1 text-red-400 border-red-400/30">Reject</button>
                        )}
                        {r.state === 'processed' && (
                          <button onClick={() => doAction('action_reverse', [r.id], 'Reversal created')}
                            className="btn-secondary text-[10px] px-2 py-1">
                            <RotateCcw size={10} /> Reverse
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Admin bulk delete */}
      <BulkDeleteBar model="flipkart.return.management" label="return" ids={selectedIds}
        onClear={() => setItems(prev => prev.map(r => ({ ...r, selected: false })))}
        onDeleted={() => sync()} />

      {/* ── Scan Wizard ─────────────────────────────────────────────── */}
      {wizOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center sm:justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setWizOpen(false)}>
          <div className={`w-full sm:max-w-md max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl shadow-2xl animate-slide-up ${isDark ? 'bg-[#161b2e]' : 'bg-white'}`}
            onClick={e => e.stopPropagation()}>
            <div className="pt-2.5 flex justify-center sm:hidden">
              <div className="w-10 h-1 rounded-full bg-gray-400/40" />
            </div>
            <div className={`px-5 py-4 flex items-center justify-between border-b ${isDark ? 'border-[#2a3250]' : 'border-gray-100'}`}>
              <div className="flex items-center gap-2">
                <ScanLine size={18} className="text-[#e8d47a]" />
                <div>
                  <h2 className={`font-black text-base ${isDark ? 'text-white' : 'text-gray-900'}`}>Scan Returns</h2>
                  <p className={`text-[11px] ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>Verify item, then accept or reject.</p>
                </div>
              </div>
              <button onClick={() => setWizOpen(false)}
                className={`p-1.5 rounded-xl ${isDark ? 'hover:bg-white/5 text-[#5a6a8a]' : 'hover:bg-gray-100 text-gray-400'}`}>
                <X size={18} />
              </button>
            </div>

            {/* session stats */}
            <div className="px-5 pt-3 flex gap-2">
              <div className={`flex-1 rounded-xl px-3 py-2 ${isDark ? 'bg-[#12172a]' : 'bg-gray-50'}`}>
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-500">Inwarded</p>
                <p className={`text-lg font-black ${isDark ? 'text-white' : 'text-gray-900'}`}>{wizStats.inwarded}</p>
              </div>
              <div className={`flex-1 rounded-xl px-3 py-2 ${isDark ? 'bg-[#12172a]' : 'bg-gray-50'}`}>
                <p className="text-[10px] font-bold uppercase tracking-wider text-rose-500">Rejected</p>
                <p className={`text-lg font-black ${isDark ? 'text-white' : 'text-gray-900'}`}>{wizStats.rejected}</p>
              </div>
            </div>

            <div className="px-5 py-4 space-y-3 overflow-y-auto">
              {/* scan input — camera inside input box, no 3rd button on mobile */}
              <form onSubmit={wizIdentify} className="flex gap-2 min-w-0">
                <div className={`flex items-center gap-2 flex-1 min-w-0 px-3 py-2.5 rounded-2xl border ${isDark ? 'bg-[#12172a] border-[#2a3250]' : 'bg-gray-50 border-gray-200'}`}>
                  <Scan size={16} className="text-[#e8d47a] flex-shrink-0" />
                  <input ref={wizInputRef} value={wizTracking}
                    onChange={e => setWizTracking(e.target.value)} autoFocus
                    placeholder="Tracking ID..."
                    className={`bg-transparent outline-none text-sm flex-1 min-w-0 ${isDark ? 'text-white' : 'text-gray-900'}`} />
                  {isNative() && (
                    <button type="button" onClick={async () => {
                      try {
                        const v = await scanBarcode();
                        setWizTracking(v);
                        // Prevent keyboard from opening after camera closes
                        wizInputRef.current?.blur();
                        wizIdentifyByTracking(v);
                      } catch (e: any) { showMsg(false, e?.message || 'Scan cancelled'); }
                    }} className="flex-shrink-0 text-[#e8d47a] p-0.5">
                      <Camera size={18} />
                    </button>
                  )}
                </div>
                <button type="submit" disabled={wizBusy || !wizTracking.trim()}
                  className="btn-secondary text-xs px-4 py-2 flex-shrink-0">
                  {wizBusy && wizMatch === undefined
                    ? <RefreshCw size={14} className="animate-spin" />
                    : 'Find'}
                </button>
              </form>

              {/* not found */}
              {wizMatch === null && (
                <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 flex items-center gap-2 text-rose-400 text-sm font-medium">
                  <Ban size={16} /> No pending return found for "{wizTracking.trim()}".
                </div>
              )}

              {/* identified item + accept/reject */}
              {wizMatch && (
                <div className={`rounded-2xl border p-4 ${isDark ? 'border-[#2a3250] bg-[#12172a]' : 'border-gray-200 bg-gray-50'}`}>
                  {/* product header */}
                  <div className="flex items-center gap-2 mb-3">
                    <span className="w-10 h-10 rounded-xl bg-[#e8d47a]/15 flex items-center justify-center flex-shrink-0">
                      <Package size={20} className="text-[#e8d47a]" />
                    </span>
                    <div className="min-w-0">
                      <p className={`font-bold text-sm leading-tight ${isDark ? 'text-white' : 'text-gray-900'}`}>
                        {Array.isArray(wizMatch.product_id) ? wizMatch.product_id[1] : 'Product not mapped'}
                      </p>
                      <p className={`text-[11px] font-mono mt-0.5 ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>
                        FSN: {wizMatch.fsn} &nbsp;·&nbsp; Qty: {wizMatch.quantity}
                      </p>
                    </div>
                  </div>

                  {/* meta grid — each cell is min-w-0 + overflow-wrap so long IDs don't bleed */}
                  <div className={`grid grid-cols-2 gap-x-3 gap-y-2 text-[11px] mb-3 ${isDark ? 'text-[#8897b5]' : 'text-gray-600'}`}>
                    <div className="min-w-0">
                      <span className={`block text-[10px] uppercase tracking-wider mb-0.5 ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>Return ID</span>
                      <span className="font-mono font-semibold break-all">{wizMatch.return_id}</span>
                    </div>
                    <div className="min-w-0">
                      <span className={`block text-[10px] uppercase tracking-wider mb-0.5 ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>SKU</span>
                      <span className="font-mono break-all">{wizMatch.sku || '--'}</span>
                    </div>
                    {wizMatch.return_reason && (
                      <div className="col-span-2 min-w-0">
                        <span className={`block text-[10px] uppercase tracking-wider mb-0.5 ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>Return Reason</span>
                        <span>{wizMatch.return_reason}</span>
                      </div>
                    )}
                  </div>

                  {/* BOM / Kit components */}
                  {wizBusy && wizComponents.length === 0 && (
                    <div className="flex items-center gap-2 py-2 text-[11px] text-[#e8d47a]">
                      <RefreshCw size={12} className="animate-spin" /> Loading components…
                    </div>
                  )}
                  {wizComponents.length > 0 && (
                    <div className={`rounded-xl border mb-3 ${isDark ? 'border-[#2a3250]' : 'border-gray-200'}`}>
                      <div className={`px-3 py-2 flex items-center justify-between border-b ${isDark ? 'border-[#2a3250]' : 'border-gray-100'}`}>
                        <span className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-[#8897b5]' : 'text-gray-500'}`}>
                          {isKit ? `BOM Components (${selectedComponents.length}/${wizComponents.length} selected)` : 'Component'}
                        </span>
                        {isKit && (
                          <button type="button"
                            onClick={() => { const all = wizComponents.every(c => c.selected); setWizComponents(prev => prev.map(c => ({ ...c, selected: !all }))); }}
                            className="text-[11px] font-semibold text-[#e8d47a]">
                            {wizComponents.every(c => c.selected) ? 'Clear all' : 'Select all'}
                          </button>
                        )}
                      </div>
                      <div className="max-h-44 overflow-y-auto divide-y divide-[#2a3250]/30">
                        {wizComponents.map(c => (
                          <label key={c.product_id}
                            className={`flex items-center gap-2.5 px-3 py-2.5 cursor-pointer transition-opacity ${c.selected ? '' : 'opacity-40'} ${isDark ? 'hover:bg-white/5' : 'hover:bg-gray-50'}`}>
                            <input type="checkbox" checked={c.selected}
                              onChange={() => toggleComponent(c.product_id)}
                              className="rounded border-[#2a3250] accent-[#e8d47a]" />
                            <span className={`flex-1 text-xs min-w-0 ${isDark ? 'text-white' : 'text-gray-900'}`} title={c.name}>
                              {c.default_code && (
                                <span className="font-mono text-[#e8d47a] mr-1">[{c.default_code}]</span>
                              )}
                              {c.name}
                            </span>
                            <span className={`text-[11px] font-bold flex-shrink-0 ${isDark ? 'text-[#8897b5]' : 'text-gray-500'}`}>×{c.qty}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Accept / Reject */}
                  <div className="flex gap-2">
                    <button onClick={wizConfirm}
                      disabled={wizBusy || (isKit && selectedComponents.length === 0)}
                      className="flex-1 py-3 rounded-xl text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                      style={{ background: 'linear-gradient(135deg, #10b981, #059669)' }}>
                      {wizBusy
                        ? <RefreshCw size={14} className="animate-spin" />
                        : <CheckCircle2 size={16} />}
                      {isKit
                        ? `Accept ${selectedComponents.length} item${selectedComponents.length === 1 ? '' : 's'}`
                        : 'Accept / Inward'}
                    </button>
                    <button onClick={wizReject} disabled={wizBusy}
                      className="flex-1 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 border border-rose-500/40 text-rose-400 disabled:opacity-50">
                      <Ban size={16} /> Reject
                    </button>
                  </div>
                </div>
              )}

              {wizMatch === undefined && !wizBusy && (
                <p className={`text-center text-xs py-4 ${isDark ? 'text-[#5a6a8a]' : 'text-gray-400'}`}>
                  Scan a tracking ID or barcode to identify the return.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
