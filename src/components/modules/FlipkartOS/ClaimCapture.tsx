import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Video, SkipForward, ChevronLeft, Check, Keyboard, RotateCcw, ScanLine } from 'lucide-react';
import { scanBarcode } from '../../../services/native';
import { openBackCamera } from '../../../services/camera';
import DoneTick from '../../ui/DoneTick';

// Full-screen claim capture for the phone: scan the return's label -> its order card appears above the shutter ->
// shoot the shipping label, then product photos, then (optional) an unboxing video, one after another ->
// pick the issue, take a description from a draft -> queue. Then straight back to scanning the next return.

export interface Att { id: number; name: string }
export interface Claim { id: number; account: string; order_id: string; return_id: string; tracking_id: string; sku: string; title: string;
  quantity: number; total_price: number; image: string; return_type: string; return_reason: string; deadline: string; days_left: number;
  expectation: 'expect' | 'dont_expect'; state: string; product_type: string; issue_type: string; quantity_affected: number;
  description: string; label: Att | null; photos: Att[]; video?: Att | null; vms_status?: string; claim_id: string; claim_status: string;
  claim_amount: number; approved_amount: number; send_error: string }
export interface Shot { name: string; data: string; preview: string }
export interface VideoClip { name: string; data: string; mimetype: string; url: string; seconds: number }
export interface Draft { name: string; text: string }
export interface SavePayload { form: { product_type: string; issue_type: string; quantity_affected: number; description: string };
  label: Shot | null; photos: Shot[]; video: VideoClip | null }

type Step = 'scan' | 'shoot' | 'video' | 'details';
const MAX_VIDEO_S = 30;

export function fillDraft(text: string, c: Claim, area: string, issue: string, qty: number) {
  const vals: Record<string, string> = {
    return_id: c.return_id, order_id: c.order_id, item: c.sku || c.title || 'the product', sku: c.sku || '',
    issue: (issue || 'the issue').toLowerCase(), area: (area || 'product').toLowerCase(), units: qty > 1 ? `${qty} units` : '1 unit',
  };
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m));
}

function grab(video: HTMLVideoElement, name: string): Shot {
  const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(video.videoWidth * scale); c.height = Math.round(video.videoHeight * scale);
  c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.85);
  return { name, data: url.split(',')[1], preview: url };
}

const blobToBase64 = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(b);
});

export default function ClaimCapture({ start, resolve, issues, drafts, onSave, onSkip, onClose, onAiWrite }: {
  start: Claim | null;                                   // open straight on a claim (from the list), or null to scan
  resolve: (code: string) => Promise<Claim | null>;      // code -> claim (Odoo first, then Flipkart live)
  issues: Record<string, string[]>;
  drafts: Draft[];
  onSave: (c: Claim, p: SavePayload, queue: boolean) => Promise<void>;
  onSkip: (c: Claim) => Promise<void>;
  onClose: () => void;
  onAiWrite?: (c: Claim, form: SavePayload['form'], photos: number, hasVideo: boolean) => Promise<string>;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const busyCode = useRef('');
  const [step, setStep] = useState<Step>(start ? 'shoot' : 'scan');
  const [claim, setClaim] = useState<Claim | null>(start);
  const [camError, setCamError] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [flash, setFlash] = useState(false);
  const [label, setLabel] = useState<Shot | null>(null);
  const [photos, setPhotos] = useState<Shot[]>([]);
  const [clip, setClip] = useState<VideoClip | null>(null);
  const [recording, setRecording] = useState(0);         // seconds recorded, 0 = not recording
  const [typing, setTyping] = useState(false);
  const [done, setDone] = useState<{ title: string; sub: string } | null>(null);  // tick after queueing
  const [code, setCode] = useState('');
  const [form, setForm] = useState({ product_type: '', issue_type: '', quantity_affected: 1, description: '' });
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const native = true;                                   // scanning always uses the in-app scanner (camera + red line + beep)
  const [nativeBusy, setNativeBusy] = useState(false);
  const camOn = step === 'shoot' || step === 'video';
  const [camTry, setCamTry] = useState(0);   // the photo camera runs only while shooting, never while scanning

  const hasLabel = !!(label || claim?.label);
  const left = claim?.deadline ? Math.ceil((new Date(claim.deadline + 'T23:59:59').getTime() - Date.now()) / 86400000) : (claim?.days_left || 0);
  const photoCount = photos.length + (claim?.photos.length || 0);

  const reset = useCallback((next: Claim | null) => {
    setClaim(next); setLabel(null); setPhotos([]); setClip(null); setNote(null);
    setForm({ product_type: next?.product_type || '', issue_type: next?.issue_type || '',
      quantity_affected: next?.quantity_affected || 1, description: next?.description || '' });
  }, []);
  useEffect(() => { if (start) reset(start); }, [start, reset]);

  // The page behind must not scroll while this screen is up.
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o; }; }, []);

  // Photo/video camera on the main back lens, only during the photo and video steps.
  useEffect(() => {
    if (!camOn) return;
    let stopped = false;
    setCamError('');
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setCamError('The camera needs this page on https'); return; }
      // The scanner may still be letting go of the camera: wait a moment, and try twice before giving up.
      for (let i = 0; i < 2 && !stopped; i++) {
        await new Promise(r => window.setTimeout(r, i ? 900 : 450));
        if (stopped) return;
        try {
          const s = await openBackCamera();
          if (stopped) { s.getTracks().forEach(t => t.stop()); return; }
          streamRef.current = s;
          if (videoRef.current) { videoRef.current.srcObject = s; await videoRef.current.play().catch(() => {}); }
          return;
        } catch (e: any) {
          if (e?.name === 'NotAllowedError') { setCamError('Camera permission was refused. Allow the camera for this app and try again'); return; }
        }
      }
      if (!stopped) setCamError('The camera did not start. Tap Retry, or close and reopen this screen');
    })();
    return () => { stopped = true; recRef.current?.state === 'recording' && recRef.current.stop(); streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null; };
  }, [camOn, camTry]);

  const open = useCallback(async (raw: string) => {
    const c = raw.trim(); if (!c || busyCode.current === c) return;
    busyCode.current = c;
    setFlash(true); window.setTimeout(() => setFlash(false), 300);
    setNote({ ok: true, text: `Looking up ${c}` });
    try {
      const found = await resolve(c);
      if (found) { reset(found); setNote(null); setStep(found.expectation === 'dont_expect' ? 'details' : 'shoot'); } else setNote({ ok: false, text: `No claimable return for ${c}` });
    } catch (e: any) { setNote({ ok: false, text: e?.message || `No claimable return for ${c}` }); }
    window.setTimeout(() => { busyCode.current = ''; }, 2500);
  }, [resolve, reset]);

  // Hand the camera to the in-app scanner, then take it back for photos.
  const nativeScan = useCallback(async () => {
    if (nativeBusy) return;
    setNativeBusy(true);
    try { const v = await scanBarcode({ title: 'Scan return label', hint: 'Line the return label barcode up with the red line' }); await open(v); }
    catch (e: any) { const m = String(e?.message || e || ''); if (!/cancel/i.test(m)) setNote({ ok: false, text: m || 'Scan failed' }); }
    setNativeBusy(false);
  }, [nativeBusy, open]);
  // Opens by itself once each time the scan step is waiting for a return; Cancel leaves the Scan button.
  const autoScanned = useRef(false);
  useEffect(() => {
    if (!native) return;
    // Re-arms only when a return is finished or dropped, not when the type-the-code box opens or closes.
    if (step !== 'scan' || claim || done) { autoScanned.current = false; return; }
    if (autoScanned.current || typing || busyCode.current) return;
    autoScanned.current = true;
    const t = window.setTimeout(() => { nativeScan(); }, 350);
    return () => window.clearTimeout(t);
  }, [native, step, claim, typing, done]); // eslint-disable-line react-hooks/exhaustive-deps

  const shoot = () => {
    const v = videoRef.current; if (!v || !v.videoWidth) return;
    setFlash(true); window.setTimeout(() => setFlash(false), 160);
    if (!hasLabel) setLabel(grab(v, 'shipping-label.jpg'));
    else setPhotos(p => [...p, grab(v, `photo-${p.length + 1}.jpg`)]);
  };

  const record = () => {
    const s = streamRef.current; if (!s) return;
    if (recRef.current?.state === 'recording') { recRef.current.stop(); return; }
    const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(t => (window as any).MediaRecorder?.isTypeSupported?.(t)) || '';
    let rec: MediaRecorder;
    try { rec = new MediaRecorder(s, { mimeType: type || undefined, videoBitsPerSecond: 1_500_000 }); }
    catch { setNote({ ok: false, text: 'This phone cannot record video here. Skip the video' }); return; }
    const chunks: Blob[] = []; const t0 = Date.now();
    rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    const tick = window.setInterval(() => {
      const sec = Math.floor((Date.now() - t0) / 1000) + 1; setRecording(sec);
      if (sec >= MAX_VIDEO_S && rec.state === 'recording') rec.stop();
    }, 250);
    rec.onstop = async () => {
      window.clearInterval(tick); setRecording(0);
      const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
      const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
      setClip({ name: `unboxing.${ext}`, mimetype: blob.type.split(';')[0], data: await blobToBase64(blob), url: URL.createObjectURL(blob),
        seconds: Math.round((Date.now() - t0) / 1000) });
      setStep('details');
    };
    recRef.current = rec; rec.start(1000); setRecording(1);
  };

  const closeDone = useCallback(() => setDone(null), []);
  const finish = async (queue: boolean) => {
    if (!claim) return;
    setBusy(true);
    try {
      await onSave(claim, { form, label, photos, video: clip }, queue);
      if (clip) URL.revokeObjectURL(clip.url);
      reset(null); setStep('scan');
      setNote({ ok: true, text: queue ? `${claim.sku || claim.order_id} queued. Scan the next return` : 'Saved. Scan the next return' });
      if (queue) setDone({ title: 'Claim queued', sub: `${claim.sku || claim.order_id}: Flipkart Sync files it with Flipkart shortly` });
    } catch (e: any) { setNote({ ok: false, text: e?.message || 'Could not save' }); }
    setBusy(false);
  };
  const skip = async () => {
    if (!claim) return;
    setBusy(true);
    try { await onSkip(claim); reset(null); setStep('scan'); setNote({ ok: true, text: 'Marked no claim. Scan the next return' }); }
    catch (e: any) { setNote({ ok: false, text: e?.message || 'Could not update' }); }
    setBusy(false);
  };

  const ready = claim?.expectation === 'dont_expect'
    || (form.product_type && form.issue_type && hasLabel && photoCount >= 3 && form.description.trim());

  // Always-dark camera surface: colours are set here, not from the app theme, so text stays readable in both themes.
  const C = { ink: '#f4f1e8', dim: '#b9b4a8', faint: 'rgba(244,241,232,.55)', line: 'rgba(244,241,232,.16)', glass: 'rgba(24,23,21,.9)', butter: '#e8d47a', dark: '#0e0e0d', bad: '#f0a08f', good: '#9be3bd' };
  // No backdrop blur: blurring over a live camera video is very heavy in the Android WebView and froze the camera.
  const glassBox = { background: C.glass, border: `1px solid ${C.line}`, color: C.ink } as const;
  const at = step === 'shoot' ? (hasLabel ? 1 : 0) : step === 'video' ? 2 : step === 'details' ? 3 : -1;
  const steps = [['Label'], [`Photos ${Math.min(photoCount, 3)}/3`], ['Video'], ['Issue']].map(([l], i) => ({ l, i, on: i <= at, now: i === at }));
  const title = step === 'scan' ? (claim ? 'Return found' : 'Scan the return label') : step === 'shoot' ? (hasLabel ? 'Product photos' : 'Shipping label')
    : step === 'video' ? 'Unboxing video' : 'What was wrong';
  const hint = step === 'shoot' ? (hasLabel ? 'Show the damage up close, then the whole product' : 'Fill the frame with the shipping label')
    : step === 'video' ? 'Optional · record opening the parcel, up to 30 s' : '';
  const under = step === 'video' ? (recording ? `Recording ${recording} s of ${MAX_VIDEO_S}` : clip ? `Video ${clip.seconds} s saved · record again or go on` : 'You can skip the video')
    : !hasLabel ? 'The first photo is the shipping label'
    : photoCount < 3 ? `${3 - photoCount} more photo${3 - photoCount === 1 ? '' : 's'} needed` : `${photoCount} photos · add more if useful`;
  const btn = (primary: boolean) => ({ height: 48, borderRadius: 16, fontSize: 15, fontWeight: 500,
    ...(primary ? { background: C.butter, color: C.dark, border: 0 } : { background: 'transparent', color: C.ink, border: `1px solid ${C.line}` }) });
  const chip = (on: boolean) => ({ minHeight: 40, padding: '8px 14px', borderRadius: 20, fontSize: 13, textAlign: 'left' as const, whiteSpace: 'normal' as const,
    ...(on ? { background: C.ink, color: C.dark, border: `1px solid ${C.ink}` } : { background: 'transparent', color: C.ink, border: `1px solid ${C.line}` }) });

  return (
    <div className="fixed inset-0 z-[70] select-none" style={{ background: C.dark, color: C.ink }}>
      <video ref={videoRef} playsInline muted poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" className="absolute inset-0 w-full h-full object-contain" />
      <div className="absolute inset-0 pointer-events-none transition-opacity duration-150" style={{ background: '#fff', opacity: flash ? 0.4 : 0 }} />

      {/* Top: close, title, queued count; then the 4-step progress */}
      <div className="absolute top-0 inset-x-0 z-10 px-4 pb-6 grid gap-3" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))', background: 'linear-gradient(to bottom, rgba(14,14,13,.78), rgba(14,14,13,0))' }}>
        <div className="grid grid-cols-[44px_1fr_auto] items-center gap-2">
          <button type="button" aria-label="Close" onClick={onClose} className="no-min w-11 h-11 rounded-full grid place-items-center" style={glassBox}><X size={18} strokeWidth={1.6} /></button>
          <div className="text-center text-[15px] font-medium truncate" style={{ color: C.ink }}>{title}</div>
          {step === 'scan'
            ? <button type="button" aria-label="Type the code" onClick={() => setTyping(v => !v)} className="no-min w-11 h-11 rounded-full grid place-items-center" style={glassBox}><Keyboard size={18} strokeWidth={1.6} /></button>
            : <button type="button" aria-label="Back" onClick={() => setStep(step === 'details' ? (claim?.expectation === 'dont_expect' ? 'scan' : 'video') : step === 'video' ? 'shoot' : 'scan')} className="no-min w-11 h-11 rounded-full grid place-items-center" style={glassBox}><ChevronLeft size={18} strokeWidth={1.6} /></button>}
        </div>
        {at >= 0 && claim?.expectation !== 'dont_expect' && (
          <div className="grid grid-cols-4 gap-1.5" aria-label="Progress">
            {steps.map(s => (
              <div key={s.i} className="grid gap-1.5">
                <span className="h-1 rounded-full" style={{ background: s.now ? C.ink : s.on ? C.butter : 'rgba(244,241,232,.22)' }} />
                <span className="text-[11px]" style={{ color: s.on ? C.ink : C.faint }}>{s.l}</span>
              </div>
            ))}
          </div>
        )}
        {typing && step === 'scan' && (
          <form onSubmit={e => { e.preventDefault(); open(code); setCode(''); setTyping(false); }} className="flex gap-2 p-2 rounded-2xl" style={glassBox}>
            <input autoFocus value={code} onChange={e => setCode(e.target.value)} placeholder="Return AWB or order ID" aria-label="Return AWB or order ID"
              className="flex-1 min-w-0 bg-transparent px-2 text-sm font-mono outline-none" style={{ color: C.ink }} />
            <button type="submit" className="no-min h-10 px-4 rounded-xl text-sm font-medium" style={{ background: C.butter, color: C.dark }}>Open</button>
          </form>
        )}
      </div>

      {/* Viewfinder with butter corners while scanning or shooting the label */}
      {step === 'scan' && !claim && (
        <div className="absolute inset-0 grid place-items-center px-8 text-center">
          <div className="grid justify-items-center gap-4 max-w-[300px]" style={{ marginTop: -60 }}>
            <svg width="132" height="92" viewBox="0 0 132 92" fill="none" aria-hidden="true">
              <rect x="1.5" y="1.5" width="129" height="89" rx="14" stroke={C.line} strokeWidth="3" />
              {[14, 22, 27, 35, 39, 47, 55, 59, 67, 72, 80, 88, 93, 101, 108, 114].map((x, i) => (
                <rect key={x} x={x} y="24" width={i % 3 === 0 ? 4 : 2} height="44" rx="1" fill={C.dim} />))}
              <rect x="8" y="45" width="116" height="2.5" rx="1.25" fill="#e5484d">
                <animate attributeName="opacity" values="1;.35;1" dur="1.4s" repeatCount="indefinite" /></rect>
            </svg>
            <div className="text-[17px] font-medium" style={{ color: C.ink }}>{nativeBusy ? 'Opening the scanner' : 'Scan the next return'}</div>
            <div className="text-[13px] leading-relaxed" style={{ color: C.dim }}>Scan the barcode on the return label. The return opens with its camera ready for the label and product photos.</div>
          </div>
        </div>
      )}
      {step === 'shoot' && !hasLabel && (
        <>
          <div aria-hidden="true" className="absolute left-1/2 -translate-x-1/2 rounded-[20px] pointer-events-none"
            style={{ top: '30%', width: 'min(78vw, 360px)', height: 'min(56vw, 240px)', boxShadow: '0 0 0 100vmax rgba(14,14,13,.38)' }}>
            {[['left', 'top'], ['right', 'top'], ['left', 'bottom'], ['right', 'bottom']].map(([x, y]) => (
              <span key={x + y} className="absolute w-9 h-9" style={{ [x]: -2, [y]: -2, borderColor: C.butter, borderStyle: 'solid', borderWidth: 0,
                [`border${x === 'left' ? 'Left' : 'Right'}Width`]: 3, [`border${y === 'top' ? 'Top' : 'Bottom'}Width`]: 3,
                [`border${y === 'top' ? 'Top' : 'Bottom'}${x === 'left' ? 'Left' : 'Right'}Radius`]: 20 } as any} />
            ))}
          </div>
          <p className="absolute inset-x-0 text-center text-[13px] px-6" style={{ top: 'calc(30% + min(56vw, 240px) + 16px)', color: C.ink }}>{hint}</p>
        </>
      )}
      {camError && camOn && <div className="absolute inset-x-4 p-4 rounded-2xl text-sm grid gap-3" style={{ ...glassBox, top: 140 }}>{camError}
        <button type="button" onClick={() => { setCamError(''); setCamTry(n => n + 1); }} className="no-min justify-self-start h-10 px-4 rounded-xl text-sm font-medium" style={{ background: C.butter, color: C.dark }}>Retry</button></div>}

      {/* Bottom: order card above the shutter */}
      {step !== 'details' && (
        <div className="absolute bottom-0 inset-x-0 px-4 grid gap-3 pt-12" style={{ paddingBottom: 'max(20px, env(safe-area-inset-bottom))', background: 'linear-gradient(to top, rgba(14,14,13,.92) 55%, rgba(14,14,13,0))' }}>
          {note && !claim && !(note.ok && /queued|no claim|saved/i.test(note.text)) && <div className="justify-self-center px-3 py-2 rounded-xl text-[13px]" style={{ ...glassBox, color: note.ok ? C.ink : C.bad }}>{note.text}</div>}
          {claim && (
            <div className="grid grid-cols-[56px_1fr_auto] gap-3 p-3 rounded-[22px]" style={glassBox}>
              <div className="w-14 h-14 rounded-xl overflow-hidden" style={{ background: '#fafafa' }}>{claim.image && <img src={claim.image} alt="" className="w-full h-full object-contain" referrerPolicy="no-referrer" />}</div>
              <div className="min-w-0 grid content-center gap-0.5">
                <div className="font-mono text-[15px] font-medium truncate" style={{ color: C.ink }}>{claim.sku || claim.title}</div>
                <div className="text-xs truncate" style={{ color: C.dim }}><span className="font-mono">{claim.order_id}</span> · {claim.return_reason || claim.return_type || 'Return'}</div>
                <div className="text-xs" style={{ color: C.dim }}>₹{Math.round(claim.total_price || 0).toLocaleString('en-IN')} · {claim.quantity} unit{claim.quantity === 1 ? '' : 's'} · <span style={{ color: left <= 15 ? C.bad : C.dim }}>{left} days left</span></div>
              </div>
              {step !== 'scan' && !label && !photos.length && !start
                ? <button type="button" aria-label="Not this return" onClick={() => { reset(null); setStep('scan'); }} className="no-min self-start w-8 h-8 -mr-1 -mt-1 rounded-full grid place-items-center" style={{ color: C.dim }}><X size={16} /></button>
                : <span />}
              {step === 'scan' && (
                <div className="col-span-3 grid grid-cols-[1fr_auto] gap-2">
                  <button type="button" onClick={() => setStep(claim.expectation === 'dont_expect' ? 'details' : 'shoot')} className="no-min active:scale-[0.98] transition-transform" style={btn(true)}>
                    {claim.expectation === 'dont_expect' ? 'File without photos' : 'Continue'}</button>
                  <button type="button" onClick={() => reset(null)} className="no-min px-4" style={btn(false)}>Not this one</button>
                </div>
              )}
            </div>
          )}

          {native && step === 'scan' && !claim && (
            <button type="button" onClick={nativeScan} disabled={nativeBusy} className="no-min w-full flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60" style={btn(true)}>
              <ScanLine size={18} strokeWidth={1.8} /> {nativeBusy ? 'Scanning' : 'Scan return label'}
            </button>
          )}
          {native && step === 'scan' && !claim && !typing && (
            <button type="button" onClick={() => setTyping(true)} className="no-min justify-self-center h-10 px-3 text-sm underline underline-offset-4" style={{ color: C.dim }}>Type the AWB or order ID instead</button>
          )}

          {(step === 'shoot' || step === 'video') && (
            <div className="flex gap-2 overflow-x-auto no-scrollbar min-h-[60px] items-center">
              {(label || claim?.label) && (
                <div className="relative shrink-0">
                  <img src={label ? label.preview : `/web/image/${claim!.label!.id}`} alt="Shipping label" className="w-14 h-14 rounded-xl object-cover" style={{ border: `2px solid ${C.butter}` }} />
                  <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 text-[10px] px-1.5 rounded" style={{ background: C.butter, color: C.dark }}>Label</span>
                  {label && <button type="button" aria-label="Retake label" onClick={() => setLabel(null)} className="no-min absolute -top-1.5 -right-1.5 w-6 h-6 grid place-items-center rounded-full" style={{ background: C.dark, color: C.ink }}><RotateCcw size={12} /></button>}
                </div>
              )}
              {claim?.photos.map(p => <img key={p.id} src={`/web/image/${p.id}`} alt="" className="shrink-0 w-14 h-14 rounded-xl object-cover" style={{ border: `1px solid ${C.line}` }} />)}
              {photos.map((p, i) => (
                <div key={i} className="relative shrink-0">
                  <img src={p.preview} alt="" className="w-14 h-14 rounded-xl object-cover" style={{ border: `1px solid ${C.line}` }} />
                  <button type="button" aria-label="Remove photo" onClick={() => setPhotos(ps => ps.filter((_, j) => j !== i))} className="no-min absolute -top-1.5 -right-1.5 w-6 h-6 grid place-items-center rounded-full" style={{ background: C.dark, color: C.ink }}><X size={12} /></button>
                </div>
              ))}
            </div>
          )}

          {(step === 'shoot' || step === 'video') && (
            <>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center h-[88px]">
                <span />
                {step === 'shoot'
                  ? <button type="button" aria-label={hasLabel ? 'Take product photo' : 'Take label photo'} onClick={shoot} className="no-min w-20 h-20 rounded-full grid place-items-center active:scale-95 transition-transform" style={{ border: `4px solid ${C.ink}` }}>
                      <span className="w-[62px] h-[62px] rounded-full" style={{ background: C.ink }} /></button>
                  : <button type="button" aria-label={recording ? 'Stop recording' : 'Record video'} onClick={record} className="no-min w-20 h-20 rounded-full grid place-items-center active:scale-95 transition-transform" style={{ border: `4px solid ${C.ink}` }}>
                      {recording ? <span className="w-7 h-7 rounded-md" style={{ background: '#e5745f' }} /> : <span className="w-[62px] h-[62px] rounded-full" style={{ background: '#e5745f' }} />}</button>}
                <span className="justify-self-end">
                  {step === 'shoot' && hasLabel && photoCount >= 3 && (
                    <button type="button" onClick={() => setStep('video')} className="no-min h-11 px-4 rounded-full text-sm font-medium inline-flex items-center gap-1.5" style={glassBox}><Video size={16} strokeWidth={1.6} />Video</button>)}
                  {step === 'video' && !recording && (
                    <button type="button" onClick={() => setStep('details')} className="no-min h-11 px-4 rounded-full text-sm font-medium inline-flex items-center gap-1.5" style={glassBox}><SkipForward size={16} strokeWidth={1.6} />{clip ? 'Next' : 'Skip'}</button>)}
                </span>
              </div>
              <p className="-mt-2 text-center text-xs" style={{ color: C.dim }}>{under}</p>
            </>
          )}
        </div>
      )}

      {/* Details (camera is off here) */}
      {step === 'details' && claim && (
        <div className="absolute inset-0 overflow-y-auto px-4" style={{ background: '#0e0e0d', paddingTop: claim.expectation === 'dont_expect' ? 'max(76px, calc(env(safe-area-inset-top) + 68px))' : 'max(124px, calc(env(safe-area-inset-top) + 116px))', paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
          <div className="max-w-[560px] mx-auto grid gap-4">
            <div className="grid grid-cols-5 gap-1.5">
              {(label || claim.label) && <span className="aspect-square rounded-xl overflow-hidden grid place-items-center text-[10px] font-mono" style={{ background: '#fafafa', color: '#141414' }}>
                {label ? <img src={label.preview} alt="Label" className="w-full h-full object-cover" /> : 'Label'}</span>}
              {photos.slice(0, clip ? 3 : 4).map((p, i) => <img key={i} src={p.preview} alt="" className="aspect-square w-full rounded-xl object-cover" />)}
              {clip && <span className="aspect-square rounded-xl grid place-items-center text-[11px] font-mono" style={{ background: 'rgba(244,241,232,.1)', color: C.ink }}>0:{String(clip.seconds).padStart(2, '0')}</span>}
            </div>
            <div className="text-xs" style={{ color: C.dim }}><span className="font-mono" style={{ color: C.ink }}>{claim.sku || claim.order_id}</span> · {hasLabel ? 'label' : 'no label'} · {photoCount} photo{photoCount === 1 ? '' : 's'}{clip ? ` · video ${clip.seconds} s` : ''}</div>

            {claim.expectation === 'dont_expect' ? (
              <p className="text-sm" style={{ color: C.dim }}>Flipkart marked this return as not coming back, so no photos are needed. Queue it and Flipkart Sync files it as is.</p>
            ) : (
              <>
                <div className="grid gap-2"><span className="text-xs" style={{ color: C.dim }}>Where is the problem</span>
                  <div className="flex flex-wrap gap-2">{Object.keys(issues).map(a => (
                    <button key={a} type="button" onClick={() => setForm(f => ({ ...f, product_type: a, issue_type: '' }))} className="no-min" style={chip(form.product_type === a)}>{a}</button>))}</div>
                </div>
                {form.product_type && (
                  <div className="grid gap-2"><span className="text-xs" style={{ color: C.dim }}>What was wrong</span>
                    <div className="flex flex-wrap gap-2">{(issues[form.product_type] || []).map(i => (
                      <button key={i} type="button" onClick={() => setForm(f => ({ ...f, issue_type: i }))} className="no-min" style={chip(form.issue_type === i)}>{i}</button>))}</div>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-xs" style={{ color: C.dim }}>Units affected</span>
                  <div className="flex items-center gap-2">
                    <button type="button" aria-label="Fewer" onClick={() => setForm(f => ({ ...f, quantity_affected: Math.max(1, f.quantity_affected - 1) }))} className="no-min w-10 h-10 rounded-xl" style={btn(false)}>−</button>
                    <span className="w-8 text-center font-mono tabular-nums" style={{ color: C.ink }}>{form.quantity_affected}</span>
                    <button type="button" aria-label="More" onClick={() => setForm(f => ({ ...f, quantity_affected: Math.min(claim.quantity || 1, f.quantity_affected + 1) }))} className="no-min w-10 h-10 rounded-xl" style={btn(false)}>+</button>
                  </div>
                </div>
                <div className="grid gap-2">
                  <span className="text-xs" style={{ color: C.dim }}>Description · type what you saw, then Write with AI or pick a draft</span>
                  <div className="flex flex-wrap gap-2">
                    {onAiWrite && (
                      <button type="button" disabled={!form.issue_type || aiBusy} className="no-min disabled:opacity-40" style={{ ...chip(false), background: C.butter, color: C.dark, border: 0, fontWeight: 500 }}
                        onClick={async () => { setAiBusy(true); setNote(null);
                          try { const text = await onAiWrite(claim, form, photoCount + (label ? 1 : 0), !!clip); setForm(f => ({ ...f, description: text })); }
                          catch (err: any) { setNote({ ok: false, text: err?.message || 'AI could not write it' }); }
                          setAiBusy(false); }}>{aiBusy ? 'Writing' : 'Write with AI'}</button>
                    )}
                    {drafts.map(d => (
                      <button key={d.name + d.text.slice(0, 10)} type="button" disabled={!form.issue_type} className="no-min disabled:opacity-40" style={chip(false)}
                        onClick={() => setForm(f => ({ ...f, description: fillDraft(d.text, claim, f.product_type, f.issue_type, f.quantity_affected) }))}>{d.name || 'Draft'}</button>
                    ))}
                  </div>
                  <textarea rows={5} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                    placeholder={form.issue_type ? 'What did you see when you opened it?' : 'Choose what was wrong first'}
                    className="w-full px-3 py-2.5 rounded-2xl text-sm leading-relaxed outline-none" style={{ background: 'rgba(244,241,232,.08)', border: `1px solid ${C.line}`, color: C.ink }} />
                </div>
                {clip && <video src={clip.url} controls playsInline className="w-full max-h-56 rounded-2xl" style={{ background: '#000' }} />}
              </>
            )}

            {note && <p className="text-sm" style={{ color: note.ok ? C.good : C.bad }}>{note.text}</p>}
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <button type="button" disabled={busy || !ready} onClick={() => finish(true)} className="no-min inline-flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition-transform" style={{ ...btn(true), height: 54, borderRadius: 18 }}>
                <Check size={16} />Queue to send</button>
              <button type="button" disabled={busy} onClick={skip} className="no-min px-4" style={{ ...btn(false), height: 54, borderRadius: 18 }}>No claim</button>
            </div>
            {claim.expectation !== 'dont_expect' && (
              <button type="button" disabled={busy} onClick={() => finish(false)} className="no-min justify-self-center text-sm underline underline-offset-4" style={{ color: C.dim }}>Save and finish later</button>
            )}
            {!ready && claim.expectation !== 'dont_expect' && (
              <p className="text-xs text-center" style={{ color: C.faint }}>Needs {[!form.issue_type && 'what was wrong', !hasLabel && 'the label photo', photoCount < 3 && `${3 - photoCount} more photo${3 - photoCount === 1 ? '' : 's'}`, !form.description.trim() && 'a description'].filter(Boolean).join(', ')}</p>
            )}
          </div>
        </div>
      )}

      {done && <DoneTick title={done.title} sub={done.sub} onDone={closeDone} />}
      {note && note.ok && !claim && step === 'scan' && /queued|no claim|saved/i.test(note.text) && (
        <div role="status" className="absolute inset-x-4 z-20 px-4 py-3.5 rounded-[18px] flex gap-2.5 items-center text-sm" style={{ top: 'max(76px, calc(env(safe-area-inset-top) + 68px))', background: '#cfe6d2', color: '#10241a' }}>
          <Check size={18} /> {note.text}
        </div>
      )}
    </div>
  );
}
