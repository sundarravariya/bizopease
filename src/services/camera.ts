/**
 * Back camera on the phone's MAIN lens. `facingMode: environment` alone lets some phones (ColorOS, some Samsung)
 * hand over the telephoto or ultra-wide lens. After the first grant the labels are readable, so the main back
 * camera (lowest camera2 id on Android) is remembered and opened directly next time.
 *
 * Kept gentle on purpose: every open has a time limit (a busy camera must never hang the app), a lens switch
 * waits for the first camera to be released, and no zoom constraint is forced.
 */
const KEY = 'bz-main-cam';
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

function pickMain(devs: MediaDeviceInfo[]) {
  const back = devs.filter(d => d.kind === 'videoinput' && /back|rear|environment/i.test(d.label));
  if (back.length < 2) return null;                       // one back camera: nothing to choose
  const num = (d: MediaDeviceInfo) => { const m = d.label.match(/camera2?\s*(\d+)/i); return m ? Number(m[1]) : 99; };
  return [...back].sort((a, b) => num(a) - num(b))[0];
}

function gum(video: MediaTrackConstraints, ms = 8000): Promise<MediaStream> {
  return new Promise((resolve, reject) => {
    let late = false;
    const t = setTimeout(() => { late = true; reject(new Error('The camera did not start')); }, ms);
    navigator.mediaDevices.getUserMedia({ audio: false, video }).then(
      s => { clearTimeout(t); if (late) s.getTracks().forEach(x => x.stop()); else resolve(s); },
      e => { clearTimeout(t); if (!late) reject(e); });
  });
}

const stop = (s: MediaStream | null) => s?.getTracks().forEach(t => t.stop());

// 4:3 is the sensor's full view; 16:9 cuts its top and bottom off, which looks zoomed in.
export async function openBackCamera(size = { width: 1920, height: 1440 }): Promise<MediaStream> {
  const video = (deviceId?: string): MediaTrackConstraints => deviceId
    ? { deviceId: { exact: deviceId }, width: { ideal: size.width }, height: { ideal: size.height }, aspectRatio: { ideal: size.width / size.height } }
    : { facingMode: { ideal: 'environment' }, width: { ideal: size.width }, height: { ideal: size.height }, aspectRatio: { ideal: size.width / size.height } };

  const saved = localStorage.getItem(KEY) || undefined;
  if (saved) {
    try { return await gum(video(saved)); }
    catch { localStorage.removeItem(KEY); await wait(300); }
  }

  let s = await gum(video());
  try {
    const main = pickMain(await navigator.mediaDevices.enumerateDevices());
    const cur = s.getVideoTracks()[0]?.getSettings().deviceId;
    if (main?.deviceId && main.deviceId !== cur) {
      stop(s);
      await wait(400);                                     // let the phone release the first lens
      try { s = await gum(video(main.deviceId)); localStorage.setItem(KEY, main.deviceId); }
      catch { await wait(300); s = await gum(video()); }   // fall back to whatever the phone gives
    } else if (main?.deviceId) localStorage.setItem(KEY, main.deviceId);
  } catch { /* keep the stream we have */ }

  const track = s.getVideoTracks()[0];
  const caps: any = track?.getCapabilities?.() || {};
  if (caps.focusMode?.includes?.('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as any] }).catch(() => {});
  return s;
}
