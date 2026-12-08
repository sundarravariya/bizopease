/**
 * Back camera on the phone's MAIN lens. `facingMode: environment` alone lets some phones (ColorOS, some Samsung)
 * hand over the telephoto or ultra-wide lens. After the first grant the labels are readable, so pick the back
 * camera with the lowest camera2 id (that is the main one on Android) and reopen on it if needed; zoom is set to 1.
 */
const KEY = 'bz-main-cam';

function pickMain(devs: MediaDeviceInfo[]) {
  const back = devs.filter(d => d.kind === 'videoinput' && /back|rear|environment/i.test(d.label));
  if (!back.length) return null;
  const num = (d: MediaDeviceInfo) => { const m = d.label.match(/camera2?\s*(\d+)/i); return m ? Number(m[1]) : 99; };
  return [...back].sort((a, b) => num(a) - num(b))[0];
}

export async function openBackCamera(size = { width: 1920, height: 1080 }): Promise<MediaStream> {
  const video = (deviceId?: string): MediaTrackConstraints => deviceId
    ? { deviceId: { exact: deviceId }, width: { ideal: size.width }, height: { ideal: size.height } }
    : { facingMode: { ideal: 'environment' }, width: { ideal: size.width }, height: { ideal: size.height } };
  const saved = localStorage.getItem(KEY) || undefined;
  let s: MediaStream;
  try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: video(saved) }); }
  catch (e) { if (!saved) throw e; localStorage.removeItem(KEY); s = await navigator.mediaDevices.getUserMedia({ audio: false, video: video() }); }
  try {
    const main = pickMain(await navigator.mediaDevices.enumerateDevices());
    const cur = s.getVideoTracks()[0]?.getSettings().deviceId;
    if (main && main.deviceId && main.deviceId !== cur) {
      s.getTracks().forEach(t => t.stop());
      s = await navigator.mediaDevices.getUserMedia({ audio: false, video: video(main.deviceId) });
    }
    if (main?.deviceId) localStorage.setItem(KEY, main.deviceId);
  } catch { /* keep the stream we have */ }
  const track = s.getVideoTracks()[0];
  const caps: any = track?.getCapabilities?.() || {};
  const adv: any[] = [];
  if (caps.zoom && typeof caps.zoom.min === 'number') adv.push({ zoom: Math.max(caps.zoom.min, Math.min(1, caps.zoom.max)) });
  if (caps.focusMode?.includes?.('continuous')) adv.push({ focusMode: 'continuous' });
  if (adv.length) track.applyConstraints({ advanced: adv }).catch(() => {});
  return s;
}
