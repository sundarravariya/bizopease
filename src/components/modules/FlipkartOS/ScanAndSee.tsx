import { useCallback, useEffect, useRef, useState } from 'react';
import { useTheme } from '../../../context/ThemeContext';
import { odooCall } from '../../../services/odoo';
import { isNative, scanBarcode } from '../../../services/native';
import { preloadScanner } from '../../../services/scanner';
import { askAgent } from '../../../services/agent';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useNav } from '../../layout/nav';
import { Camera, ScanLine, AlertTriangle, PackageCheck, Undo2 } from 'lucide-react';

// Scan & See: a tracking ID / AWB, shipment or order ID -> the product photos, quantity and kit contents.
// Works with a USB/Bluetooth scanner (it types + Enter) or the phone camera (in-app scanner, beeps on a read).
// Images are Flipkart's own links; Flipkart Sync keeps the index in Odoo up to date.

interface Component { name: string; code: string; qty: number }
interface Item { fsn: string; sku: string; title: string; qty: number; image: string; product: string; components: Component[]; mapped: boolean | null }
interface ScanResult {
  found: boolean; code: string; reason?: string; kind?: 'order' | 'return';
  account?: string; order_id?: string; shipment_id?: string; tracking_id?: string; return_id?: string;
  status?: string; dispatch_by?: string; units?: number; items?: Item[]; warnings?: string[]; at?: number;
}

const qty = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(1).replace(/\.0$/, ''));
const STOP = /cancel|do not pack|already/i;

// Focus the code box only where a hardware scanner or keyboard is used; on phones it would pop the keyboard.
const fineInput = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches;

export default function ScanAndSee() {
  const { isDark } = useTheme();
  const navigate = useNavigate();
  const { prefix } = useNav();  // routes live under the workspace: /robifel/flipkart/...
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [history, setHistory] = useState<ScanResult[]>([]);
  const [camError, setCamError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const lastRef = useRef({ code: '', at: 0 });

  const t = {
    bg: '', card: 'glass', sunk: 'bg-[var(--glass-soft)]',
    ink: isDark ? 'text-[#eef2f6]' : 'text-[#101820]', ink2: isDark ? 'text-[#c3ccd6]' : 'text-[#3c4854]',
    ink3: isDark ? 'text-[#8d99a6]' : 'text-[#66727e]', line: 'border-[var(--glass-line)]',
    field: isDark ? 'bg-[rgba(8,12,18,0.45)] border-[var(--glass-line)] text-[#eef2f6]' : 'bg-white/70 border-[var(--glass-line)] text-[#101820]',
  };

  const lookup = useCallback(async (raw: string) => {
    const value = raw.trim();
    if (value.length < 4) return;
    const now = Date.now();
    if (value === lastRef.current.code && now - lastRef.current.at < 2000) return; // camera sees the same code twice
    lastRef.current = { code: value, at: now };
    setBusy(true);
    try {
      let r = await odooCall<ScanResult>('flipkart.scan', 'lookup', [value], {});
      if (!r.found) {
        // Not synced yet (arrived minutes ago): ask the Flipkart Sync PC to look it up live in Seller Hub.
        setResult({ found: false, code: value, reason: 'Checking Flipkart live…', live: true } as any);
        try {
          const live = await askAgent<ScanResult>('scan', { code: value });
          if (live.found) r = live; else r = { ...r, reason: live.reason || r.reason };
        } catch (e: any) { r = { ...r, reason: `${r.reason} ${e?.message || ''}`.trim() }; }
      }
      const res = { ...r, at: Date.now() };
      setResult(res);
      setHistory(h => [res, ...h.filter(x => x.code !== res.code)].slice(0, 15));
      if (navigator.vibrate) navigator.vibrate(res.found ? (res.warnings || []).some(w => STOP.test(w)) ? [80, 60, 80] : 30 : [120]);
    } catch (e: any) {
      setResult({ found: false, code: value, reason: e?.message || 'Lookup failed' });
    } finally {
      setBusy(false);
      setCode('');
      if (fineInput()) inputRef.current?.focus();
    }
  }, []);
  // Opened from search with ?code=: look it up straight away.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const c = params.get('code');
    if (c) { setParams({}, { replace: true }); lookup(c); }
  }, [params, setParams, lookup]);

  const camera = async () => {
    setCamError('');
    try { lookup(await scanBarcode({ title: 'Scan & See', hint: 'Line the label barcode up with the red line' })); }
    catch (e: any) { if (!/cancel/i.test(String(e?.message))) setCamError(e?.message || 'Scan failed'); }
  };

  useEffect(() => { preloadScanner(); if (fineInput()) inputRef.current?.focus(); }, []);

  const stop = (result?.warnings || []).filter(w => STOP.test(w));
  const soft = (result?.warnings || []).filter(w => !STOP.test(w));

  return (
    <div className={`min-h-[calc(100vh-64px)] ${t.bg}`}>
      <div className="mx-auto max-w-5xl grid gap-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className={`text-[22px] font-semibold tracking-[-0.01em] ${t.ink}`}>Scan & See</h1>
            <p className={`text-sm ${t.ink3}`}>Scan a tracking ID, shipment or order ID to see what goes in the box</p>
          </div>
          <button type="button" onClick={camera}
            className={`inline-flex items-center gap-2 h-10 px-4 rounded-lg border text-sm font-medium transition-colors active:scale-[0.97] ${t.card} ${t.ink}`}>
            <Camera size={16} strokeWidth={1.5} />
            Scan with camera
          </button>
        </header>

        <form onSubmit={e => { e.preventDefault(); lookup(code); }} className="flex gap-2">
          <label htmlFor="scan-code" className="sr-only">Tracking ID, shipment or order ID</label>
          <div className={`flex-1 min-w-0 flex items-center gap-2 h-12 px-4 rounded-xl border ${t.card}`}>
            <ScanLine size={18} strokeWidth={1.5} className={t.ink3} />
            <input id="scan-code" ref={inputRef} value={code} onChange={e => setCode(e.target.value)} autoComplete="off" spellCheck={false}
              placeholder="FMPP4499569887" className={`flex-1 min-w-0 bg-transparent outline-none font-mono text-[15px] ${t.ink} placeholder:opacity-40`} />
          </div>
          <button type="submit" disabled={busy} className="h-12 px-5 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium transition-transform active:scale-[0.97] disabled:opacity-60">
            {busy ? 'Looking up' : 'Look up'}
          </button>
        </form>

        {camError && <p className={`text-sm ${t.ink2}`}>{camError}</p>}

        <div className="grid gap-5 lg:grid-cols-[1fr_280px] items-start">
          <section aria-live="polite" className="min-w-0">
            {!result && (
              <div className={`rounded-2xl border ${t.card} px-6 py-14 grid justify-items-center gap-2 text-center`}>
                <ScanArt />
                <h2 className={`text-base font-semibold ${t.ink}`}>Ready for the first scan</h2>
                <p className={`text-sm max-w-sm ${t.ink3}`}>Orders appear after their labels are printed. Kit orders list every item to put in the box.</p>
              </div>
            )}

            {result && !result.found && (
              <div className={`rounded-2xl border ${t.card} p-5 grid gap-2`}>
                <span className={`justify-self-start chip-awb ${t.ink}`}>{result.code}</span>
                <h2 className={`text-base font-semibold ${t.ink}`}>{(result as any).live ? 'Checking Flipkart live' : 'No order or return for this code'}</h2>
                <p className={`text-sm ${t.ink2}`}>{result.reason}</p>
              </div>
            )}

            {result && result.found && (
              <article className={`rounded-2xl border overflow-hidden ${t.card}`}>
                {stop.length > 0 && (
                  <div className="flex items-start gap-2 px-5 py-3 bg-[#b3402f]/10 text-[#b3402f] dark:text-[#f08a78] font-semibold text-sm">
                    <AlertTriangle size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" /><div>{stop.map(w => <div key={w}>{w}</div>)}</div>
                  </div>
                )}
                <div className={`px-5 py-4 grid gap-3 border-b ${t.line}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`chip-awb ${t.ink}`}>{result.tracking_id || result.code}</span>
                    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${t.ink2}`}>
                      {result.kind === 'return' ? <Undo2 size={14} strokeWidth={1.5} /> : <PackageCheck size={14} strokeWidth={1.5} />}
                      {result.kind === 'return' ? `Return · ${result.status}` : result.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                      <span className={`text-[34px] leading-none font-semibold tabular-nums tracking-[-0.02em] ${t.ink}`}>{qty(result.units || 0)}</span>
                      <span className={`text-sm ${t.ink3}`}>{result.units === 1 ? 'unit' : 'units'} · {result.items?.length} {result.items?.length === 1 ? 'product' : 'products'}</span>
                    </div>
                    <div className={`flex flex-wrap gap-x-4 gap-y-1 text-xs ${t.ink3}`}>
                      <span>{result.account}</span>
                      {result.order_id && <span className="font-mono">{result.order_id}</span>}
                      {result.dispatch_by && <span>Dispatch by {new Date(result.dispatch_by.replace(' ', 'T')).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>}
                    </div>
                  </div>
                </div>
                {result.kind === 'return' && (
                  <div className={`px-5 py-3 border-b ${t.line} flex flex-wrap items-center justify-between gap-2`}>
                    <span className={`text-sm ${t.ink2}`}>Damaged, wrong or missing item in this return?</span>
                    <button type="button" onClick={() => navigate(`${prefix('/flipkart/claims')}?q=${encodeURIComponent(result.tracking_id || result.code)}`)}
                      className="h-9 px-4 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium active:scale-[0.97] transition-transform">File SPF claim</button>
                  </div>
                )}
                {soft.length > 0 && <div className="px-5 py-2.5 bg-[#a46a12]/10 text-[#a46a12] dark:text-[#e0a64a] text-[13px]">{soft.map(w => <div key={w}>{w}</div>)}</div>}
                <div className={`grid divide-y ${isDark ? 'divide-white/[0.08]' : 'divide-black/[0.08]'}`}>
                  {result.items?.map(it => (
                    <div key={it.fsn + it.sku} className="p-5 grid gap-4 sm:grid-cols-[minmax(0,240px)_1fr] items-start">
                      <div className="relative aspect-square rounded-xl overflow-hidden bg-white border border-black/[0.06] group">
                        {it.image
                          ? <img src={it.image} alt={it.sku || it.fsn} className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-[1.03]" referrerPolicy="no-referrer" />
                          : <div className="absolute inset-0 grid place-items-center text-xs text-[#80868f]">No photo yet</div>}
                        <span className="absolute right-2 bottom-2 min-w-[48px] px-2.5 py-1.5 rounded-lg bg-[#15171a] text-white text-[22px] leading-none font-semibold text-center tabular-nums">×{qty(it.qty)}</span>
                      </div>
                      <div className="grid gap-2 min-w-0">
                        <h3 className={`font-mono text-[19px] font-semibold leading-snug break-all ${t.ink}`}>{it.sku || it.product || it.fsn}</h3>
                        <p className={`font-mono text-xs break-all ${t.ink3}`}>{it.fsn}</p>
                        {it.fsn && (
                          <a href={`https://www.flipkart.com/product/p/itme?pid=${encodeURIComponent(it.fsn)}`} target="_blank" rel="noreferrer"
                            className="justify-self-start text-[13px] font-medium text-[var(--accent-text)] hover:underline underline-offset-2">Open on Flipkart</a>
                        )}
                        {it.components?.length > 0 && (
                          <div className="grid gap-1.5 mt-1">
                            <span className={`text-xs ${t.ink3}`}>Kit contents</span>
                            {it.components.map(c => (
                              <div key={c.name} className={`flex justify-between gap-3 px-3 py-2 rounded-lg text-sm ${t.sunk} ${t.ink}`}>
                                <span className="min-w-0 truncate">{c.name}</span><b className="tabular-nums font-semibold">×{qty(c.qty)}</b>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            )}
          </section>

          {history.length > 1 && (
            <aside className="grid gap-2">
              <h2 className={`text-xs font-medium ${t.ink3}`}>Recent scans</h2>
              {history.slice(1).map(h => (
                <button key={h.code} type="button" onClick={() => setResult(h)}
                  className={`text-left grid gap-0.5 px-3 py-2 rounded-lg border transition-colors ${t.card} hover:opacity-90`}>
                  <span className={`font-mono text-xs ${t.ink}`}>{h.tracking_id || h.code}</span>
                  <span className={`text-xs truncate ${h.found ? t.ink3 : 'text-[#b3402f]'}`}>{h.found ? h.items?.[0]?.sku : 'Not found'}</span>
                </button>
              ))}
            </aside>
          )}
        </div>

        {!isNative() && (
          <details className={`rounded-2xl border ${t.card} group`}>
            <summary className={`cursor-pointer list-none flex flex-wrap items-center justify-between gap-3 px-5 py-4 ${t.ink}`}>
              <span className="grid gap-0.5">
                <span className="text-sm font-semibold">Packing panel for Flipkart VMS</span>
                <span className={`text-xs ${t.ink3}`}>Shows this same product view beside VMS for every AWB your packers scan, plus its VMS recordings</span>
              </span>
              <span className={`text-xs ${t.ink3} group-open:hidden`}>Set up</span>
            </summary>
            <div className={`px-5 pb-5 grid gap-4 border-t ${t.line} pt-4`}>
              <ol className={`grid gap-2 text-sm list-decimal pl-5 ${t.ink2}`}>
                <li>On the packing PC, keep Flipkart Sync running (it answers the panel in milliseconds).</li>
                <li><a href="/download/packing-panel.zip" download className="text-[var(--accent-text)] font-medium hover:underline underline-offset-2">Download the packing panel</a> and unzip it (right-click › Extract All).</li>
                <li>In Chrome or Edge open <span className="font-mono text-xs">chrome://extensions</span> (Edge: <span className="font-mono text-xs">edge://extensions</span>), turn on Developer mode, choose <b>Load unpacked</b> and select the unzipped <span className="font-mono text-xs">packing-panel</span> folder.</li>
                <li>Pin “Packing Panel” in the toolbar, open VMS and click it once. Every AWB scanned in VMS now shows here.</li>
              </ol>
              <p className={`text-xs ${t.ink3}`}>The panel only reads the scanned code; it never clicks, types or changes anything in VMS.</p>
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

/** Empty state: a shipping label with its barcode under the scanner's red line. */
function ScanArt() {
  return (
    <svg width="168" height="112" viewBox="0 0 168 112" fill="none" aria-hidden="true" className="mb-3">
      <rect x="30" y="10" width="108" height="92" rx="10" fill="var(--card)" stroke="var(--line)" strokeWidth="1.5" />
      <rect x="42" y="22" width="40" height="5" rx="2.5" fill="var(--ink-3)" opacity=".45" />
      <rect x="42" y="31" width="58" height="4" rx="2" fill="var(--ink-3)" opacity=".25" />
      <rect x="110" y="20" width="16" height="16" rx="3" fill="var(--accent)" />
      <g fill="var(--ink)">
        {[0, 4, 7, 12, 15, 18, 23, 26, 31, 33, 38, 42, 45, 50, 53, 58, 61, 66, 69, 72, 77].map((x, i) => (
          <rect key={i} x={44 + x} y="48" width={i % 3 === 0 ? 2.6 : 1.4} height="30" />
        ))}
      </g>
      <rect x="44" y="84" width="34" height="4" rx="2" fill="var(--ink-3)" opacity=".35" />
      <path d="M22 40v-8a6 6 0 0 1 6-6h8M146 40v-8a6 6 0 0 0-6-6h-8M22 84v8a6 6 0 0 0 6 6h8M146 84v8a6 6 0 0 1-6 6h-8"
        stroke="var(--ink-2)" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="30" y="62" width="108" height="2.5" rx="1.25" fill="#ff2d2d" />
    </svg>
  );
}
