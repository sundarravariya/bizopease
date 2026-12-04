import { useCallback, useEffect, useRef, useState } from 'react';
import { useTheme } from '../../../context/ThemeContext';
import { odooCall } from '../../../services/odoo';
import { isNative, scanBarcode } from '../../../services/native';
import { askAgent } from '../../../services/agent';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Camera, CameraOff, ScanLine, AlertTriangle, PackageCheck, Undo2 } from 'lucide-react';

// Scan & See: a tracking ID / AWB, shipment or order ID -> the product photos, quantity and kit contents.
// Works with a USB/Bluetooth scanner (it types + Enter) or the phone camera (BarcodeDetector).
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

declare global { interface Window { BarcodeDetector?: any } }

export default function ScanAndSee() {
  const { isDark } = useTheme();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [history, setHistory] = useState<ScanResult[]>([]);
  const [camOn, setCamOn] = useState(false);
  const [camError, setCamError] = useState('');
  const [flash, setFlash] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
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
      inputRef.current?.focus();
    }
  }, []);
  // Opened from search with ?code=: look it up straight away.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const c = params.get('code');
    if (c) { setParams({}, { replace: true }); lookup(c); }
  }, [params, setParams, lookup]);

  // Camera scanning (Android Chrome and other browsers with BarcodeDetector).
  useEffect(() => {
    if (!camOn) return;
    let stopped = false;
    let timer: number | undefined;
    (async () => {
      setCamError('');
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError('The camera needs this page on https. Use a scanner or type the code.'); setCamOn(false); return;
      }
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch {
        setCamError('Camera permission was refused. Allow the camera for this site, or use a scanner.');
        setCamOn(false); return;
      }
      if (stopped) { stream.getTracks().forEach(tr => tr.stop()); return; }
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(() => {}); }
      // The browser's own reader where it exists (Android Chrome); otherwise the same API in WebAssembly
      // (iPhone Safari, Firefox, desktop), loaded only when the camera is first used.
      const Detector = window.BarcodeDetector ?? (await import('barcode-detector/ponyfill')).BarcodeDetector;
      const detector = new Detector({ formats: ['code_128', 'code_39', 'qr_code', 'ean_13', 'data_matrix'] });
      const tick = async () => {
        if (stopped || !videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes && codes[0]?.rawValue) { setFlash(true); window.setTimeout(() => setFlash(false), 350); lookup(codes[0].rawValue); }
        } catch { /* frame not ready */ }
        timer = window.setTimeout(tick, 200);
      };
      tick();
    })();
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
      streamRef.current?.getTracks().forEach(tr => tr.stop());
      streamRef.current = null;
    };
  }, [camOn, lookup]);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const stop = (result?.warnings || []).filter(w => STOP.test(w));
  const soft = (result?.warnings || []).filter(w => !STOP.test(w));

  return (
    <div className={`-m-4 md:-m-6 min-h-[calc(100vh-64px)] ${t.bg} px-4 py-5 md:px-8 md:py-8`}>
      <div className="mx-auto max-w-5xl grid gap-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className={`text-[22px] font-semibold tracking-[-0.01em] ${t.ink}`}>Scan & See</h1>
            <p className={`text-sm ${t.ink3}`}>Scan a tracking ID, shipment or order ID to see what goes in the box</p>
          </div>
          <button type="button" onClick={async () => {
              // In the Android app: Google's native scanner (fast, works in low light). In a browser: the viewfinder below.
              if (isNative()) {
                try { lookup(await scanBarcode()); } catch (e: any) { if (!/cancel/i.test(String(e?.message))) setCamError(e?.message || 'Scan failed'); }
                return;
              }
              setCamOn(v => !v);
            }}
            className={`inline-flex items-center gap-2 h-10 px-4 rounded-lg border text-sm font-medium transition-colors active:scale-[0.97] ${t.card} ${t.ink}`}>
            {camOn ? <CameraOff size={16} strokeWidth={1.5} /> : <Camera size={16} strokeWidth={1.5} />}
            {camOn ? 'Stop camera' : 'Use camera'}
          </button>
        </header>

        <form onSubmit={e => { e.preventDefault(); lookup(code); }} className="flex gap-2">
          <label htmlFor="scan-code" className="sr-only">Tracking ID, shipment or order ID</label>
          <div className={`flex-1 flex items-center gap-2 h-12 px-4 rounded-xl border ${t.card}`}>
            <ScanLine size={18} strokeWidth={1.5} className={t.ink3} />
            <input id="scan-code" ref={inputRef} value={code} onChange={e => setCode(e.target.value)} autoComplete="off" spellCheck={false}
              placeholder="FMPP4499569887" className={`flex-1 min-w-0 bg-transparent outline-none font-mono text-[15px] ${t.ink} placeholder:opacity-40`} />
          </div>
          <button type="submit" disabled={busy} className="h-12 px-5 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium transition-transform active:scale-[0.97] disabled:opacity-60">
            {busy ? 'Looking up' : 'Look up'}
          </button>
        </form>

        {camOn && (
          <div className="relative overflow-hidden rounded-2xl bg-black aspect-[4/3] sm:aspect-[16/9] max-h-[360px]">
            <video ref={videoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover" />
            {/* Viewfinder: a wide window for shipping-label barcodes, everything around it dimmed */}
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <div className={`relative w-[78%] max-w-[460px] aspect-[5/2] rounded-xl transition-colors duration-200 ${flash ? 'bg-emerald-400/20' : ''}`}
                style={{ boxShadow: '0 0 0 100vmax rgba(0,0,0,0.5)' }}>
                {[['left-0 top-0', 'border-l-[3px] border-t-[3px] rounded-tl-xl'], ['right-0 top-0', 'border-r-[3px] border-t-[3px] rounded-tr-xl'],
                  ['left-0 bottom-0', 'border-l-[3px] border-b-[3px] rounded-bl-xl'], ['right-0 bottom-0', 'border-r-[3px] border-b-[3px] rounded-br-xl']]
                  .map(([pos, b]) => <span key={pos} className={`absolute ${pos} w-7 h-7 ${b} ${flash ? 'border-emerald-400' : 'border-white'} transition-colors`} />)}
                <span className="absolute inset-x-4 top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-red-500/80 shadow-[0_0_8px_rgba(239,68,68,0.6)] motion-safe:animate-pulse" />
              </div>
              <span className="absolute bottom-3 text-[13px] text-white/85">Fit the label barcode inside the frame</span>
            </div>
          </div>
        )}
        {camError && <p className={`text-sm ${t.ink2}`}>{camError}</p>}

        <div className="grid gap-5 lg:grid-cols-[1fr_280px] items-start">
          <section aria-live="polite" className="min-w-0">
            {!result && (
              <div className={`rounded-2xl border ${t.card} px-6 py-14 grid justify-items-center gap-2 text-center`}>
                <div className="flex gap-[3px] h-9 opacity-30 mb-2" aria-hidden="true">
                  {[3, 1.5, 5, 1.5, 3, 1.5, 4, 2].map((w, i) => <span key={i} style={{ width: w }} className={isDark ? 'bg-white' : 'bg-black'} />)}
                </div>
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
                    <button type="button" onClick={() => navigate(`/flipkart/claims?q=${encodeURIComponent(result.tracking_id || result.code)}`)}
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
                <li><a href="/download/packing-panel-1.2.0.zip" download className="text-[var(--accent-text)] font-medium hover:underline underline-offset-2">Download the packing panel</a> and unzip it (right-click › Extract All).</li>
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
