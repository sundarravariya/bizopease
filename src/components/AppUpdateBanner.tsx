import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Download, X } from 'lucide-react';

// Android app only: compare the installed app's build with /download/version.json and offer the new APK.
// The app loads the live site, so screens update on their own; this is for the native shell (camera,
// notifications, icon) when a new APK is published. From 2.4 the APK downloads and opens Android's
// installer from inside the app. Older shells (2.3 and before) have no way to save or open a file and
// every robifel.in link stays inside the app, so they show the one-time manual steps instead.
interface Remote { versionCode: number; versionName: string; url: string; notes?: string }

const DISMISS_KEY = 'apk_update_dismissed';

async function installInApp(url: string, versionCode: number, onProgress: (pct: number) => void) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const { FileTransfer } = await import('@capacitor/file-transfer');
  const { FileOpener } = await import('@capacitor-community/file-opener');
  // One file per version, old downloads removed, and a fresh URL: otherwise the phone can hand the installer
  // the APK it downloaded last time (same name, same address) and the "update" installs the old version again.
  try {
    const { files } = await Filesystem.readdir({ directory: Directory.Cache, path: '' });
    await Promise.all(files.filter(f => /^BizOpease.*\.apk$/i.test(f.name))
      .map(f => Filesystem.deleteFile({ directory: Directory.Cache, path: f.name }).catch(() => {})));
  } catch { /* nothing to clean */ }
  const { uri } = await Filesystem.getUri({ directory: Directory.Cache, path: `BizOpease-${versionCode}.apk` });
  url += (url.includes('?') ? '&' : '?') + `v=${versionCode}&t=${Date.now()}`;
  const sub = await FileTransfer.addListener('progress', p => {
    if (p.type === 'download' && p.contentLength > 0) onProgress(Math.min(99, Math.round((p.bytes / p.contentLength) * 100)));
  });
  try {
    const res = await FileTransfer.downloadFile({ url, path: uri, progress: true });
    onProgress(100);
    await FileOpener.open({ filePath: res.path || uri, contentType: 'application/vnd.android.package-archive', openWithDefault: true });
  } finally {
    sub.remove();
  }
}

export default function AppUpdateBanner() {
  const [remote, setRemote] = useState<Remote | null>(null);
  const [current, setCurrent] = useState('');
  const [pct, setPct] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [manual, setManual] = useState(false);
  const [copied, setCopied] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
    let stop = false;
    const check = async () => {
      try {
        const { App } = await import('@capacitor/app');
        const info = await App.getInfo();
        const r = await fetch(`/download/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!r.ok) return;
        const v: Remote = await r.json();
        let dismissed = '';
        try { dismissed = localStorage.getItem(DISMISS_KEY) || ''; } catch { /* storage blocked */ }
        if (!stop && Number(v.versionCode) > Number(info.build) && dismissed !== String(v.versionCode)) {
          setCurrent(info.version); setRemote(v);
        }
      } catch { /* offline: try again later */ }
    };
    check();
    const id = window.setInterval(check, 6 * 3600e3);
    return () => { stop = true; window.clearInterval(id); };
  }, []);

  if (!remote) return null;
  const abs = new URL(remote.url, window.location.origin).href;
  const inApp = Capacitor.isPluginAvailable('FileTransfer') && Capacitor.isPluginAvailable('FileOpener');

  const update = async () => {
    if (busy.current) return;
    setError('');
    if (!inApp) { setManual(true); return; }
    busy.current = true; setPct(0);
    try { await installInApp(abs, Number(remote.versionCode), setPct); }
    catch (e: any) {
      const m = String(e?.message || e || '');
      setError(/permission|unknown sources|install/i.test(m)
        ? 'Allow BizOpease to install apps (Android asks once), then tap Update again.'
        : 'The download stopped. Check the internet and tap Update again.');
    }
    busy.current = false; setPct(null);
  };
  const later = () => {
    try { localStorage.setItem(DISMISS_KEY, String(remote.versionCode)); } catch { /* storage blocked */ }
    setRemote(null);
  };

  return (
    <div role="status" className="mx-3 mt-3 md:mx-6 rounded-2xl px-4 py-3 text-sm grid gap-2.5"
      style={{ background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' }}>
      <div className="flex items-center gap-3">
        <span className="w-9 h-9 shrink-0 rounded-xl grid place-items-center" style={{ background: 'var(--ink)' }} aria-hidden="true">
          <Download size={16} strokeWidth={1.8} color="#e8d47a" />
        </span>
        <div className="flex-1 min-w-0">
          <div className="font-medium">New app version {remote.versionName}</div>
          <div className="text-xs" style={{ color: 'var(--ink-3)' }}>
            You have {current}. {remote.notes || 'Faster camera scanning and the new look.'}
          </div>
        </div>
        {pct === null && (
          <>
            <button type="button" onClick={update} className="no-min h-10 px-4 rounded-xl text-[13px] font-medium active:scale-[0.97] transition-transform"
              style={{ background: '#e8d47a', color: '#141414' }}>Update</button>
            <button type="button" onClick={later} aria-label="Remind me later" className="no-min w-9 h-9 grid place-items-center rounded-lg" style={{ color: 'var(--ink-3)' }}><X size={16} /></button>
          </>
        )}
      </div>
      {pct !== null && (
        <div className="grid gap-1">
          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--raised)' }}
            role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Downloading update">
            <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${pct}%`, background: '#e8d47a' }} />
          </div>
          <span className="text-xs tabular-nums" style={{ color: 'var(--ink-3)' }}>
            {pct < 100 ? `Downloading ${pct}%` : 'Opening the installer. Tap Update on the next screen'}
          </span>
        </div>
      )}
      {manual && (
        <div className="grid gap-2 text-[13px]" style={{ color: 'var(--ink-2)' }}>
          <p>This older app can't download updates by itself. One time only:</p>
          <ol className="list-decimal pl-5 grid gap-0.5">
            <li>Copy the link below</li>
            <li>Open <b>Chrome</b> (or any browser), paste it and open it</li>
            <li>Open the downloaded file and tap <b>Update</b>. Your sign-in and settings stay</li>
          </ol>
          <div className="flex items-center gap-2">
            <code className="flex-1 min-w-0 truncate text-xs px-3 py-2 rounded-lg" style={{ background: 'var(--raised)' }}>{abs}</code>
            <button type="button" className="no-min h-9 px-3 rounded-lg text-[13px] font-medium" style={{ background: 'var(--ink)', color: 'var(--card)' }}
              onClick={async () => { try { await navigator.clipboard.writeText(abs); setCopied(true); } catch { setCopied(false); window.prompt('Copy this link', abs); } }}>
              {copied ? 'Copied' : 'Copy link'}</button>
          </div>
          <p className="text-xs" style={{ color: 'var(--ink-3)' }}>After this, updates install from inside the app.</p>
        </div>
      )}
      {error && <p className="text-xs" style={{ color: 'var(--bad)' }}>{error}</p>}
    </div>
  );
}
