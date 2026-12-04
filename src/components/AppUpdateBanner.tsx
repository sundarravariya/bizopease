import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Download, X } from 'lucide-react';

// Android app only: compare the installed app's build with /download/version.json and offer the new APK.
// The app loads the live site, so screens update on their own; this is for the native shell (camera,
// scanner, notifications) when a new APK is published.
interface Remote { versionCode: number; versionName: string; url: string; notes?: string }

const DISMISS_KEY = 'apk_update_dismissed';

export default function AppUpdateBanner() {
  const [remote, setRemote] = useState<Remote | null>(null);
  const [current, setCurrent] = useState('');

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
      } catch { /* offline or old shell: try again later */ }
    };
    check();
    const id = window.setInterval(check, 6 * 3600e3);
    return () => { stop = true; window.clearInterval(id); };
  }, []);

  if (!remote) return null;
  const abs = new URL(remote.url, window.location.origin).href;
  const update = () => {
    // The app keeps robifel.in pages inside itself and can't save files; Chrome downloads the APK and
    // Android then offers to install it over the current app (settings and sign-in are kept).
    window.location.href = `googlechrome://navigate?url=${encodeURIComponent(abs)}`;
  };
  const later = () => {
    try { localStorage.setItem(DISMISS_KEY, String(remote.versionCode)); } catch { /* storage blocked */ }
    setRemote(null);
  };

  return (
    <div className="mx-3 mt-3 md:mx-6 flex flex-wrap items-center gap-3 rounded-xl border border-[#2153c7]/25 bg-[#2153c7]/[0.08] px-4 py-3 text-sm">
      <Download size={18} strokeWidth={1.5} className="text-[#2153c7] dark:text-[#7aa2ff] shrink-0" />
      <div className="flex-1 min-w-[180px]">
        <div className="font-medium">BizOpease {remote.versionName} is available</div>
        <div className="text-xs opacity-70">You have {current}. {remote.notes || 'Update to get the latest camera and scanner improvements.'}</div>
        <div className="text-xs opacity-60 break-all">If Chrome doesn't open: {abs}</div>
      </div>
      <button type="button" onClick={update} className="h-9 px-4 rounded-lg bg-[#2153c7] text-white font-medium active:scale-[0.97] transition-transform">Update</button>
      <button type="button" onClick={later} aria-label="Later" className="w-9 h-9 grid place-items-center rounded-lg opacity-70"><X size={16} /></button>
    </div>
  );
}
