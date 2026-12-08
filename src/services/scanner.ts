// In-app barcode scanner: the phone camera full screen, a small frame with a red line across it, and a beep
// when a code is read. Decoding is ZXing in WebAssembly, served from our own site (no Google ML Kit, no CDN),
// so it works the same in the Android app, iPhone Safari and desktop browsers.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { openBackCamera } from './camera';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

// Android app 2.5+: native scanner on the phone's main back camera (CameraX + ZXing). The browser camera API
// lets some phones (ColorOS) pick the telephoto lens, so the app never uses it when the native one is there.
const NativeScanner = registerPlugin<{ scan(o: { title?: string; hint?: string; qr?: boolean }): Promise<{ value: string }> }>('NativeScanner');

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };

// Only what shipping/return labels and product packs carry. Loose formats (codabar, itf, upc_e, code_93...) were
// "finding" codes in printed text and lines, so they are left out.
const FORMATS_ANY = ['code_128', 'code_39', 'ean_13', 'qr_code'];
/** A read counts only if it looks like a real code and the same value is seen in two frames in a row. */
export function plausible(v: string, format?: string) {
  if (!v) return false;
  if (format === 'qr_code') return v.length >= 3;
  return v.length >= 6 && /^[!-~ ]+$/.test(v) && /[0-9]/.test(v);
}
const FORMATS_QR = ['qr_code'];

let detectorP: Promise<(formats: string[]) => Detector> | null = null;
function loadDetector() {
  detectorP ??= (async () => {
    const { BarcodeDetector, prepareZXingModule } = await import('barcode-detector/ponyfill');
    prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) }, fireImmediately: true });
    return (formats: string[]) => new BarcodeDetector({ formats: formats as any }) as Detector;
  })();
  return detectorP;
}

let audio: AudioContext | null = null;
/** Short scanner beep. The AudioContext is made inside the tap that opened the scanner, so phones allow it. */
function primeAudio() {
  try { audio ??= new (window.AudioContext || (window as any).webkitAudioContext)(); audio.resume?.(); } catch { audio = null; }
}
function beep() {
  try {
    if (!audio) return;
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'square'; o.frequency.value = 2400;
    const t = audio.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + 0.13);
  } catch { /* no sound is fine */ }
}

const CSS = `
.bzs{position:fixed;inset:0;z-index:2147483000;background:#000;color:#fff;font:15px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;touch-action:none}
.bzs video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.bzs .frame{position:absolute;left:50%;top:44%;width:min(74vw,340px);height:min(30vw,136px);transform:translate(-50%,-50%);border-radius:12px;box-shadow:0 0 0 100vmax rgba(0,0,0,.55);transition:background .15s}
.bzs .frame i{position:absolute;width:22px;height:22px;border:3px solid #fff}
.bzs .frame i:nth-child(1){left:-2px;top:-2px;border-right:0;border-bottom:0;border-top-left-radius:12px}
.bzs .frame i:nth-child(2){right:-2px;top:-2px;border-left:0;border-bottom:0;border-top-right-radius:12px}
.bzs .frame i:nth-child(3){left:-2px;bottom:-2px;border-right:0;border-top:0;border-bottom-left-radius:12px}
.bzs .frame i:nth-child(4){right:-2px;bottom:-2px;border-left:0;border-top:0;border-bottom-right-radius:12px}
.bzs .line{position:absolute;left:10px;right:10px;top:50%;height:2px;margin-top:-1px;background:#ff2d2d;box-shadow:0 0 10px 1px rgba(255,45,45,.75)}
.bzs.hit .frame{background:rgba(52,211,153,.22)} .bzs.hit .frame i{border-color:#34d399} .bzs.hit .line{background:#34d399;box-shadow:0 0 10px 1px rgba(52,211,153,.8)}
.bzs .top{position:absolute;left:0;right:0;top:0;padding:calc(env(safe-area-inset-top) + 12px) 16px 12px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.bzs .title{font-weight:600;font-size:16px}
.bzs button{font:inherit;color:#fff;background:rgba(255,255,255,.14);border:0;border-radius:999px;min-width:44px;height:44px;padding:0 16px;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer}
.bzs button:active{transform:scale(.97)}
.bzs button[aria-pressed=true]{background:#e8d47a;color:#141414}
.bzs .hint{position:absolute;left:0;right:0;top:calc(44% + min(15vw,68px) + 20px);text-align:center;color:rgba(255,255,255,.85);font-size:14px;padding:0 24px}
.bzs .bottom{position:absolute;left:0;right:0;bottom:0;padding:16px 16px calc(env(safe-area-inset-bottom) + 20px);display:flex;justify-content:center;gap:12px}
.bzs .wait{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:18px;background:#0e0e0d;transition:opacity .25s}
.bzs.live .wait{opacity:0;pointer-events:none}
.bzs:not(.live) .frame,.bzs:not(.live) .hint,.bzs:not(.live) [data-torch]{visibility:hidden}
.bzs .wait svg{width:132px;height:88px}
.bzs .wait .scan{animation:bzsweep 1.4s ease-in-out infinite alternate}
.bzs .wait p{margin:0;color:rgba(244,241,232,.8);font-size:14px}
@keyframes bzsweep{from{transform:translateY(-22px)}to{transform:translateY(22px)}}
@media (prefers-reduced-motion:reduce){.bzs .wait .scan{animation:none}}
.bzs .err{position:absolute;left:24px;right:24px;top:40%;text-align:center;font-size:15px}
`;

export interface ScanOptions { title?: string; hint?: string; qr?: boolean; web?: boolean }

let openNow: Promise<string> | null = null;

/** Open the scanner and resolve with the first code read. Rejects with "Scan cancelled" when closed. */
export function openScanner(opts: ScanOptions = {}): Promise<string> {
  if (openNow) return openNow;
  if (!opts.web && Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeScanner')) {
    openNow = NativeScanner.scan({ title: opts.title || (opts.qr ? 'Scan QR code' : 'Scan barcode'), hint: opts.hint || '', qr: !!opts.qr })
      .then(r => (r.value || '').trim())
      .then(v => { if (!v) throw new Error('Scan cancelled'); return v; })
      .catch((e: any) => {
        const m = String(e?.message || e || '');
        if (/cancel|permission/i.test(m)) throw e;
        openNow = null;
        return openScanner({ ...opts, web: true });  // native camera failed to start: use the in-page scanner
      })
      .finally(() => { openNow = null; });
    return openNow;
  }
  primeAudio();
  openNow = new Promise<string>((resolve, reject) => {
    const root = document.createElement('div');
    root.className = 'bzs';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', opts.title || 'Scan a barcode');
    root.innerHTML = `<style>${CSS}</style>
      <video playsinline muted poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></video>
      <div class="wait" aria-hidden="true">
        <svg viewBox="0 0 132 88" fill="none">
          <rect x="18" y="8" width="96" height="72" rx="10" fill="#181816" stroke="rgba(244,241,232,.14)"/>
          <g fill="#f4f1e8" opacity=".85"><rect x="30" y="26" width="2.4" height="36"/><rect x="34" y="26" width="1.3" height="36"/><rect x="37" y="26" width="1.3" height="36"/><rect x="42" y="26" width="2.4" height="36"/><rect x="45" y="26" width="1.3" height="36"/><rect x="48" y="26" width="1.3" height="36"/><rect x="53" y="26" width="2.4" height="36"/><rect x="56" y="26" width="1.3" height="36"/><rect x="61" y="26" width="1.3" height="36"/><rect x="63" y="26" width="2.4" height="36"/><rect x="68" y="26" width="1.3" height="36"/><rect x="72" y="26" width="1.3" height="36"/><rect x="75" y="26" width="2.4" height="36"/><rect x="80" y="26" width="1.3" height="36"/><rect x="83" y="26" width="1.3" height="36"/><rect x="88" y="26" width="2.4" height="36"/><rect x="91" y="26" width="1.3" height="36"/><rect x="96" y="26" width="1.3" height="36"/><rect x="99" y="26" width="2.4" height="36"/><rect x="102" y="26" width="1.3" height="36"/></g>
          <rect class="scan" x="12" y="43" width="108" height="2.5" rx="1.25" fill="#ff2d2d"/>
          <path d="M10 26v-8a8 8 0 0 1 8-8h8M122 26v-8a8 8 0 0 0-8-8h-8M10 62v8a8 8 0 0 0 8 8h8M122 62v8a8 8 0 0 1-8 8h-8" stroke="#e8d47a" stroke-width="3" stroke-linecap="round"/>
        </svg>
        <p>Starting camera</p>
      </div>
      <div class="frame" aria-hidden="true"><i></i><i></i><i></i><i></i><span class="line"></span></div>
      <div class="top"><span class="title"></span><button type="button" data-close aria-label="Close scanner">Close</button></div>
      <p class="hint"></p>
      <div class="bottom"><button type="button" data-torch hidden aria-pressed="false">Light</button></div>`;
    (root.querySelector('.title') as HTMLElement).textContent = opts.title || 'Scan barcode';
    (root.querySelector('.hint') as HTMLElement).textContent = opts.hint || (opts.qr ? 'Hold the QR code inside the frame' : 'Line the barcode up with the red line');
    document.body.appendChild(root);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    (document.activeElement as HTMLElement | null)?.blur?.();  // no keyboard behind the camera

    const video = root.querySelector('video') as HTMLVideoElement;
    const frame = root.querySelector('.frame') as HTMLElement;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    let stream: MediaStream | null = null;
    let done = false, timer = 0;

    const finish = (value?: string, err?: Error, fromBack = false) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach(t => t.stop());
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onBack);
      if (!fromBack && history.state?.bzs) history.back();  // drop the entry the scanner added
      const close = () => { root.remove(); document.body.style.overflow = prevOverflow; openNow = null; };
      if (value) { window.setTimeout(close, 180); resolve(value); }
      else { close(); reject(err || new Error('Scan cancelled')); }
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') finish(); };
    // Android back button closes the scanner instead of leaving the page.
    const onBack = () => finish(undefined, undefined, true);
    window.addEventListener('keydown', onKey);
    history.pushState({ bzs: 1 }, '');
    window.addEventListener('popstate', onBack);
    const closeBtn = root.querySelector('[data-close]') as HTMLButtonElement;
    closeBtn.onclick = () => finish();

    const fail = (msg: string) => {
      root.querySelector('.frame')?.remove(); root.querySelector('.hint')?.remove(); root.querySelector('.wait')?.remove();
      const p = document.createElement('p'); p.className = 'err'; p.textContent = msg; root.appendChild(p);
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return fail('This page cannot use the camera. Type the code instead.');
      try {
        stream = await openBackCamera();
      } catch {
        return fail('Camera permission was refused. Allow the camera for BizOpease in phone settings, then try again.');
      }
      if (done) { stream.getTracks().forEach(t => t.stop()); return; }
      video.addEventListener('playing', () => root.classList.add('live'), { once: true });
      video.srcObject = stream;
      await video.play().catch(() => {});
      const track = stream.getVideoTracks()[0];
      const caps: any = track?.getCapabilities?.() || {};
      if (caps.torch) {
        const b = root.querySelector('[data-torch]') as HTMLButtonElement;
        b.hidden = false;
        b.onclick = () => {
          const on = b.getAttribute('aria-pressed') !== 'true';
          track.applyConstraints({ advanced: [{ torch: on } as any] }).then(() => b.setAttribute('aria-pressed', String(on))).catch(() => {});
        };
      }
      let detector: Detector;
      try { detector = (await loadDetector())(opts.qr ? FORMATS_QR : FORMATS_ANY); }
      catch { return fail('The scanner could not start. Check the internet connection and try again.'); }

      // Read only what is inside the frame (plus a margin): faster, and other codes on the label are ignored.
      let last = '', seen = 0, misses = 0;
      const tick = async () => {
        if (done) return;
        const vw = video.videoWidth, vh = video.videoHeight;
        if (vw && vh) {
          const box = frame.getBoundingClientRect(), view = video.getBoundingClientRect();
          const scale = Math.min(view.width / vw, view.height / vh);       // object-fit: contain (whole picture, no crop-zoom)
          const offX = (vw * scale - view.width) / 2, offY = (vh * scale - view.height) / 2;
          const padX = box.width * 0.12, padY = box.height * 0.5;
          let sx = (box.left - view.left - padX + offX) / scale, sy = (box.top - view.top - padY + offY) / scale;
          let sw = (box.width + 2 * padX) / scale, sh = (box.height + 2 * padY) / scale;
          sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(vw - sx, sw); sh = Math.min(vh - sy, sh);
          canvas.width = Math.round(sw); canvas.height = Math.round(sh);
          ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
          try {
            const codes = (await detector.detect(canvas)) as { rawValue: string; format?: string }[];
            const hit = codes?.find(c => plausible(c.rawValue?.trim(), c.format));
            const v = hit?.rawValue.trim();
            if (v && v !== last) { last = v; seen = 1; } else if (v) seen++;
            if (!v) { misses++; if (misses > 3) { last = ''; seen = 0; misses = 0; } } else misses = 0;
            if (v && seen >= 2 && !done) {
              root.classList.add('hit');
              beep();
              navigator.vibrate?.(40);
              return finish(v);
            }
          } catch { /* frame not ready */ }
        }
        timer = window.setTimeout(tick, 90);
      };
      tick();
    })();
  });
  return openNow;
}

/** Warm the decoder in the background (e.g. when a page with a Scan button opens), so the first scan is instant. */
export function preloadScanner() { loadDetector().catch(() => { detectorP = null; }); }
