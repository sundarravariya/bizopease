import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Video, SkipForward, ChevronLeft, Check, Keyboard, RotateCcw, Square } from 'lucide-react';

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
const rupees = (n: number) => '₹' + Math.round(n || 0).toLocaleString('en-IN');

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
  const [code, setCode] = useState('');
  const [form, setForm] = useState({ product_type: '', issue_type: '', quantity_affected: 1, description: '' });
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);

  const hasLabel = !!(label || claim?.label);
  const photoCount = photos.length + (claim?.photos.length || 0);

  const reset = useCallback((next: Claim | null) => {
    setClaim(next); setLabel(null); setPhotos([]); setClip(null); setNote(null);
    setForm({ product_type: next?.product_type || '', issue_type: next?.issue_type || '',
      quantity_affected: next?.quantity_affected || 1, description: next?.description || '' });
  }, []);
  useEffect(() => { if (start) reset(start); }, [start, reset]);

  // Camera: one stream for scanning, photos and video.
  useEffect(() => {
    let stopped = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setCamError('The camera needs this page on https'); return; }
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (stopped) { s.getTracks().forEach(t => t.stop()); return; }
        streamRef.current = s;
        if (videoRef.current) { videoRef.current.srcObject = s; await videoRef.current.play().catch(() => {}); }
      } catch { setCamError('Camera permission was refused. Allow the camera for this app and try again'); }
    })();
    return () => { stopped = true; recRef.current?.state === 'recording' && recRef.current.stop(); streamRef.current?.getTracks().forEach(t => t.stop()); };
  }, []);

  const open = useCallback(async (raw: string) => {
    const c = raw.trim(); if (!c || busyCode.current === c) return;
    busyCode.current = c;
    setFlash(true); window.setTimeout(() => setFlash(false), 300);
    setNote({ ok: true, text: `Looking up ${c}` });
    try {
      const found = await resolve(c);
      if (found) { reset(found); } else setNote({ ok: false, text: `No claimable return for ${c}` });
    } catch (e: any) { setNote({ ok: false, text: e?.message || `No claimable return for ${c}` }); }
    window.setTimeout(() => { busyCode.current = ''; }, 2500);
  }, [resolve, reset]);

  // Auto-scan while in the scan step.
  useEffect(() => {
    if (step !== 'scan' || camError) return;
    let stopped = false, timer: number | undefined;
    (async () => {
      const Detector = (window as any).BarcodeDetector ?? (await import('barcode-detector/ponyfill')).BarcodeDetector;
      const detector = new Detector({ formats: ['code_128', 'code_39', 'qr_code', 'ean_13', 'data_matrix'] });
      const tick = async () => {
        if (stopped) return;
        const v = videoRef.current;
        if (v && v.readyState >= 2) {
          try { const codes = await detector.detect(v); if (codes?.[0]?.rawValue) open(codes[0].rawValue); } catch { /* frame not ready */ }
        }
        timer = window.setTimeout(tick, 220);
      };
      tick();
    })();
    return () => { stopped = true; if (timer) window.clearTimeout(timer); };
  }, [step, camError, open]);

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

  const finish = async (queue: boolean) => {
    if (!claim) return;
    setBusy(true);
    try {
      await onSave(claim, { form, label, photos, video: clip }, queue);
      setNote({ ok: true, text: queue ? `${claim.sku || claim.order_id} queued. Scan the next return` : 'Saved' });
      if (clip) URL.revokeObjectURL(clip.url);
      reset(null); setStep('scan');
    } catch (e: any) { setNote({ ok: false, text: e?.message || 'Could not save' }); }
    setBusy(false);
  };
  const skip = async () => {
    if (!claim) return;
    setBusy(true);
    try { await onSkip(claim); setNote({ ok: true, text: 'Marked no claim. Scan the next return' }); reset(null); setStep('scan'); }
    catch (e: any) { setNote({ ok: false, text: e?.message || 'Could not update' }); }
    setBusy(false);
  };

  const ready = claim?.expectation === 'dont_expect'
    || (form.product_type && form.issue_type && hasLabel && photoCount >= 3 && form.description.trim());
  const glass = 'bg-black/45 backdrop-blur-xl border border-white/15 text-white';
  const stepName = step === 'scan' ? 'Scan the return label' : step === 'shoot' ? (!hasLabel ? 'Shipping label' : (photoCount < 3 ? `Product photos · ${photoCount} taken, 3 needed` : `Product photos · ${photoCount} taken, add more if useful`))
    : step === 'video' ? 'Unboxing video · optional' : 'Issue and description';

  return (
    <div className="fixed inset-0 z-[70] bg-black text-white select-none">
      <video ref={videoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover" />
      <div className={`absolute inset-0 bg-white pointer-events-none transition-opacity duration-150 ${flash ? 'opacity-40' : 'opacity-0'}`} />

      {/* Top bar */}
      <div className="absolute top-0 inset-x-0 z-10 flex items-center gap-2 px-4 pt-[max(12px,env(safe-area-inset-top))] pb-3 bg-gradient-to-b from-black/60 to-transparent">
        <button type="button" aria-label="Close" onClick={onClose} className={`w-10 h-10 grid place-items-center rounded-full ${glass}`}><X size={18} strokeWidth={1.5} /></button>
        <div className="flex-1 text-center text-sm font-medium">{stepName}</div>
        {step === 'scan'
          ? <button type="button" aria-label="Type a code" onClick={() => setTyping(v => !v)} className={`w-10 h-10 grid place-items-center rounded-full ${glass}`}><Keyboard size={18} strokeWidth={1.5} /></button>
          : <button type="button" aria-label="Back" onClick={() => setStep(step === 'details' ? 'video' : step === 'video' ? 'shoot' : 'scan')} className={`w-10 h-10 grid place-items-center rounded-full ${glass}`}><ChevronLeft size={18} strokeWidth={1.5} /></button>}
      </div>

      {step === 'scan' && (
        <div className="absolute left-1/2 top-[38%] -translate-x-1/2 -translate-y-1/2 w-[78vw] max-w-[360px] h-[150px] rounded-2xl border-2 border-white/80 pointer-events-none" />
      )}
      {typing && step === 'scan' && (
        <form onSubmit={e => { e.preventDefault(); open(code); setCode(''); setTyping(false); }} className={`absolute top-20 inset-x-4 flex gap-2 p-2 rounded-2xl ${glass}`}>
          <input autoFocus value={code} onChange={e => setCode(e.target.value)} placeholder="Return tracking ID or order" className="flex-1 bg-transparent px-2 text-sm font-mono outline-none placeholder:text-white/50" />
          <button type="submit" className="h-9 px-3 rounded-xl bg-[#fafafa] text-[#111] text-sm font-medium">Open</button>
        </form>
      )}
      {camError && <div className={`absolute top-24 inset-x-4 p-4 rounded-2xl text-sm ${glass}`}>{camError}</div>}

      {/* Bottom: order card above the shutter */}
      {step !== 'details' && (
        <div className="absolute bottom-0 inset-x-0 px-4 pb-[max(20px,env(safe-area-inset-bottom))] grid gap-3 bg-gradient-to-t from-black/70 via-black/30 to-transparent pt-10">
          {note && !claim && <div className={`justify-self-center px-3 py-2 rounded-xl text-[13px] ${glass} ${note.ok ? '' : 'text-[#ffb4a8]'}`}>{note.text}</div>}
          {claim && (
            <div className={`grid grid-cols-[64px_1fr] gap-3 p-3 rounded-2xl ${glass}`}>
              <div className="w-16 h-16 rounded-xl bg-[#fafafa] overflow-hidden">{claim.image && <img src={claim.image} alt="" className="w-full h-full object-contain" referrerPolicy="no-referrer" />}</div>
              <div className="min-w-0 grid content-center gap-0.5">
                <div className="font-mono text-[15px] font-semibold truncate">{claim.sku || claim.title}</div>
                <div className="text-xs text-white/75 truncate"><span className="font-mono">{claim.order_id}</span> · {claim.return_reason || claim.return_type || 'Return'}</div>
                <div className="text-xs text-white/75">{rupees(claim.total_price)} · {claim.quantity} unit{claim.quantity === 1 ? '' : 's'} · <span className={claim.days_left <= 15 ? 'text-[#ffb4a8]' : ''}>{claim.days_left} days left</span></div>
              </div>
              {step === 'scan' && (
                <div className="col-span-2 flex gap-2">
                  <button type="button" onClick={() => setStep(claim.expectation === 'dont_expect' ? 'details' : 'shoot')} className="flex-1 h-11 rounded-xl bg-[#fafafa] text-[#111] text-sm font-medium active:scale-[0.98] transition-transform">
                    {claim.expectation === 'dont_expect' ? 'File without photos' : 'Start photos'}</button>
                  <button type="button" onClick={() => reset(null)} className="h-11 px-4 rounded-xl border border-white/25 text-sm">Not this one</button>
                </div>
              )}
            </div>
          )}

          {(step === 'shoot' || step === 'video') && (
            <div className="flex gap-2 overflow-x-auto min-h-[56px] items-center">
              {(label || claim?.label) && (
                <div className="relative shrink-0">
                  <img src={label ? label.preview : `/web/image/${claim!.label!.id}`} alt="Shipping label" className="w-14 h-14 rounded-lg object-cover border-2 border-white" />
                  <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 text-[10px] px-1 rounded bg-[#fafafa] text-[#111]">Label</span>
                  {label && <button type="button" aria-label="Retake label" onClick={() => setLabel(null)} className="absolute -top-1.5 -right-1.5 w-5 h-5 grid place-items-center rounded-full bg-black/80"><RotateCcw size={11} /></button>}
                </div>
              )}
              {claim?.photos.map(p => <img key={p.id} src={`/web/image/${p.id}`} alt="" className="shrink-0 w-14 h-14 rounded-lg object-cover border border-white/40" />)}
              {photos.map((p, i) => (
                <div key={i} className="relative shrink-0">
                  <img src={p.preview} alt="" className="w-14 h-14 rounded-lg object-cover border border-white/40" />
                  <button type="button" aria-label="Remove photo" onClick={() => setPhotos(ps => ps.filter((_, j) => j !== i))} className="absolute -top-1.5 -right-1.5 w-5 h-5 grid place-items-center rounded-full bg-black/80"><X size={11} /></button>
                </div>
              ))}
            </div>
          )}

          {/* Controls row */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center h-20">
            <div />
            {step === 'shoot' && (
              <button type="button" aria-label={hasLabel ? 'Take product photo' : 'Take label photo'} onClick={shoot}
                className="w-[76px] h-[76px] rounded-full border-4 border-white grid place-items-center active:scale-95 transition-transform">
                <span className="w-[60px] h-[60px] rounded-full bg-[#fafafa]" /></button>
            )}
            {step === 'video' && (
              <button type="button" aria-label={recording ? 'Stop recording' : 'Record video'} onClick={record}
                className="w-[76px] h-[76px] rounded-full border-4 border-white grid place-items-center active:scale-95 transition-transform">
                {recording ? <Square size={26} fill="#e5484d" stroke="none" /> : <span className="w-[58px] h-[58px] rounded-full bg-[#e5484d]" />}</button>
            )}
            {step === 'scan' && <div />}
            <div className="justify-self-end">
              {step === 'shoot' && hasLabel && photoCount >= 3 && (
                <button type="button" onClick={() => setStep('video')} className={`h-11 px-4 rounded-xl text-sm font-medium inline-flex items-center gap-1.5 ${glass}`}><Video size={16} strokeWidth={1.5} />Video</button>
              )}
              {step === 'video' && !recording && (
                <button type="button" onClick={() => setStep('details')} className={`h-11 px-4 rounded-xl text-sm font-medium inline-flex items-center gap-1.5 ${glass}`}><SkipForward size={16} strokeWidth={1.5} />{clip ? 'Next' : 'Skip'}</button>
              )}
            </div>
          </div>
          {step === 'video' && <div className="text-center text-xs text-white/75 -mt-2">{recording ? `Recording ${recording} s of ${MAX_VIDEO_S}` : clip ? `Video ${clip.seconds} s recorded · record again or go next` : 'Record opening the package, up to 30 s. You can skip it'}</div>}
        </div>
      )}

      {/* Details sheet over the blurred camera */}
      {step === 'details' && claim && (
        <div className="absolute inset-0 bg-black/40 backdrop-blur-2xl overflow-y-auto pt-[max(72px,calc(env(safe-area-inset-top)+64px))] pb-[max(24px,env(safe-area-inset-bottom))] px-4">
          <div className="max-w-[560px] mx-auto grid gap-4">
            <div className={`grid grid-cols-[56px_1fr] gap-3 p-3 rounded-2xl ${glass}`}>
              <div className="w-14 h-14 rounded-xl bg-[#fafafa] overflow-hidden">{claim.image && <img src={claim.image} alt="" className="w-full h-full object-contain" referrerPolicy="no-referrer" />}</div>
              <div className="min-w-0 grid content-center"><div className="font-mono text-sm font-semibold truncate">{claim.sku || claim.title}</div>
                <div className="text-xs text-white/75"><span className="font-mono">{claim.order_id}</span> · {hasLabel ? 'label' : 'no label'} · {photoCount} photo{photoCount === 1 ? '' : 's'}{clip ? ` · video ${clip.seconds} s` : ''}</div></div>
            </div>

            {claim.expectation === 'dont_expect' ? (
              <p className="text-sm text-white/80">Flipkart marked this return as not coming back, so no photos are needed. Queue it and Flipkart Sync files it as is.</p>
            ) : (
              <>
                <div className="grid gap-2">
                  <span className="text-xs text-white/70">Issue area</span>
                  <div className="flex flex-wrap gap-2">{Object.keys(issues).map(a => (
                    <button key={a} type="button" onClick={() => setForm(f => ({ ...f, product_type: a, issue_type: '' }))}
                      className={`h-9 px-3 rounded-xl text-[13px] border transition-colors ${form.product_type === a ? 'bg-[#fafafa] text-[#111] border-white' : 'border-white/25 text-white'}`}>{a}</button>))}
                  </div>
                </div>
                {form.product_type && (
                  <div className="grid gap-2">
                    <span className="text-xs text-white/70">Issue</span>
                    <div className="flex flex-wrap gap-2">{(issues[form.product_type] || []).map(i => (
                      <button key={i} type="button" onClick={() => setForm(f => ({ ...f, issue_type: i }))}
                        className={`min-h-9 px-3 py-1.5 rounded-xl text-[13px] text-left border transition-colors ${form.issue_type === i ? 'bg-[#fafafa] text-[#111] border-white' : 'border-white/25 text-white'}`}>{i}</button>))}
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-xs text-white/70">Units affected</span>
                  <div className="flex items-center gap-2">
                    <button type="button" aria-label="Fewer" onClick={() => setForm(f => ({ ...f, quantity_affected: Math.max(1, f.quantity_affected - 1) }))} className="w-9 h-9 rounded-xl border border-white/25">−</button>
                    <span className="w-8 text-center font-mono tabular-nums">{form.quantity_affected}</span>
                    <button type="button" aria-label="More" onClick={() => setForm(f => ({ ...f, quantity_affected: Math.min(claim.quantity || 1, f.quantity_affected + 1) }))} className="w-9 h-9 rounded-xl border border-white/25">+</button>
                  </div>
                </div>
                <div className="grid gap-2">
                  <span className="text-xs text-white/70">Description · type what you saw and let AI write it, or pick a draft</span>
                  <div className="flex flex-wrap gap-2">{onAiWrite && (
                    <button type="button" disabled={!form.issue_type || aiBusy}
                      onClick={async () => { setAiBusy(true); setNote(null);
                        try { const text = await onAiWrite(claim, form, photoCount + (label ? 1 : 0), !!clip); setForm(f => ({ ...f, description: text })); }
                        catch (err: any) { setNote({ ok: false, text: err?.message || 'AI could not write it' }); }
                        setAiBusy(false); }}
                      className="h-9 px-3 rounded-xl text-[13px] font-medium bg-[#e8d47a] text-[#111] disabled:opacity-40">{aiBusy ? 'Writing' : 'Write with AI'}</button>
                  )}{drafts.map(d => (
                    <button key={d.name + d.text.slice(0, 10)} type="button" disabled={!form.issue_type}
                      onClick={() => setForm(f => ({ ...f, description: fillDraft(d.text, claim, f.product_type, f.issue_type, f.quantity_affected) }))}
                      className="h-9 px-3 rounded-xl text-[13px] border border-white/25 disabled:opacity-40">{d.name || 'Draft'}</button>))}
                  </div>
                  <textarea rows={5} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                    placeholder={form.issue_type ? 'Pick a draft or write what was wrong' : 'Choose the issue first'}
                    className="w-full px-3 py-2 rounded-xl bg-black/30 border border-white/20 text-sm leading-relaxed outline-none focus:border-white/60" />
                </div>
                {clip && <video src={clip.url} controls playsInline className="w-full max-h-56 rounded-xl bg-black" />}
              </>
            )}

            {note && <p className={`text-sm ${note.ok ? 'text-[#9be3bd]' : 'text-[#ffb4a8]'}`}>{note.text}</p>}
            <div className="grid grid-cols-[1fr_auto_auto] gap-2">
              <button type="button" disabled={busy || !ready} onClick={() => finish(true)}
                className="h-12 rounded-xl bg-[#fafafa] text-[#111] text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition-transform"><Check size={16} />Queue to send</button>
              {claim.expectation !== 'dont_expect' && <button type="button" disabled={busy} onClick={() => finish(false)} className="h-12 px-4 rounded-xl border border-white/25 text-sm">Save</button>}
              <button type="button" disabled={busy} onClick={skip} className="h-12 px-4 rounded-xl text-sm text-white/80">No claim</button>
            </div>
            {!ready && claim.expectation !== 'dont_expect' && (
              <p className="text-xs text-white/60">Needs {[!form.issue_type && 'an issue', !hasLabel && 'the label photo', photoCount < 3 && `${3 - photoCount} more photo${3 - photoCount === 1 ? '' : 's'}`, !form.description.trim() && 'a description'].filter(Boolean).join(', ')}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
