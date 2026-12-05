import { useState } from 'react';
import { ScanLine, Loader2 } from 'lucide-react';
import { isNative, scanBarcode } from '../../services/native';

/**
 * Camera scan button for the Android app: opens the in-app scanner (camera, red line, beep) and hands back the value.
 * Renders nothing in a desktop browser, where a USB/Bluetooth scanner types into the box instead.
 * `inline` places it inside the right edge of a `relative` input wrapper.
 */
export default function ScanButton({ onScan, label = 'Scan with camera', inline = false, className = '', size = 18 }: {
  onScan: (value: string) => void;
  label?: string;
  inline?: boolean;
  className?: string;
  size?: number;
}) {
  const [busy, setBusy] = useState(false);
  if (!isNative()) return null;
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const v = (await scanBarcode()).trim();
      if (v) onScan(v);
    } catch (e: any) {
      const m = String(e?.message || e || '');
      if (!/cancel/i.test(m)) window.alert(m || 'Scan failed');
    }
    setBusy(false);
  };
  const pos = inline ? 'absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9' : 'w-11 h-11 shrink-0';
  return (
    <button type="button" aria-label={label} title={label} onClick={run} disabled={busy}
      className={`no-min ${pos} grid place-items-center rounded-lg active:scale-95 transition-transform disabled:opacity-60 ${className}`}
      style={inline ? { color: 'var(--ink-2)' } : { background: 'var(--raised)', border: '1px solid var(--line)', color: 'var(--ink)' }}>
      {busy ? <Loader2 size={size} className="animate-spin" /> : <ScanLine size={size} strokeWidth={1.7} />}
    </button>
  );
}

/** Extra right padding for an input that holds an inline ScanButton (only in the app). */
export const scanPad = () => (isNative() ? ' pr-11' : '');
