import { useEffect, useRef, useState } from 'react';

/**
 * Pull down from the top of any screen to refresh it (phones and tablets only).
 * An arrow follows the finger and turns over once the pull is far enough; letting go spins it while the
 * page is reloaded (`onRefresh` remounts the current screen so it fetches its data again), then it tucks away.
 * It stays out of the way when the page is not at the top, inside scrolled boxes, and under full-screen
 * overlays (scanner, claim camera, drawers), which lock the page scroll.
 */
const TRIGGER = 72;     // px of (damped) pull that triggers a refresh
const MAX = 120;

function blocked(target: EventTarget | null) {
  if (window.scrollY > 0) return true;
  if (document.body.style.overflow === 'hidden') return true;               // a full-screen overlay is open
  let el = target as HTMLElement | null;
  while (el && el !== document.body) {
    const cs = getComputedStyle(el);
    if (cs.position === 'fixed') return true;                               // drawers, dialogs, tab bar
    if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight && el.scrollTop > 0) return true;
    el = el.parentElement;
  }
  return false;
}

export default function PullToRefresh({ onRefresh }: { onRefresh: () => void }) {
  const [pull, setPull] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'pull' | 'spin' | 'done'>('idle');
  const start = useRef<{ x: number; y: number } | null>(null);
  const live = useRef(0);
  const armed = useRef(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useEffect(() => {
    if (!window.matchMedia?.('(pointer: coarse)').matches) return;
    const down = (e: TouchEvent) => {
      if (phaseRef.current === 'spin' || e.touches.length !== 1 || blocked(e.target)) { start.current = null; return; }
      start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      armed.current = false;
    };
    const move = (e: TouchEvent) => {
      if (!start.current) return;
      const dy = e.touches[0].clientY - start.current.y, dx = e.touches[0].clientX - start.current.x;
      if (dy <= 0 || window.scrollY > 0) { if (live.current) { live.current = 0; setPull(0); setPhase('idle'); } return; }
      if (!live.current && Math.abs(dx) > dy) { start.current = null; return; }   // a sideways swipe, not a pull
      e.preventDefault();                                                        // keep the page from bouncing
      const d = Math.min(MAX, dy * 0.5);
      live.current = d; setPull(d); setPhase('pull');
      const over = d >= TRIGGER;
      if (over !== armed.current) { armed.current = over; if (over) navigator.vibrate?.(12); }
    };
    const up = () => {
      if (!start.current) return;
      start.current = null;
      if (live.current >= TRIGGER) {
        setPhase('spin'); setPull(TRIGGER);
        onRefresh();
        window.setTimeout(() => { setPhase('done'); window.setTimeout(() => { setPull(0); setPhase('idle'); }, 380); }, 750);
      } else { setPull(0); setPhase('idle'); }
      live.current = 0;
    };
    window.addEventListener('touchstart', down, { passive: true });
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', up);
    window.addEventListener('touchcancel', up);
    return () => {
      window.removeEventListener('touchstart', down);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', up);
      window.removeEventListener('touchcancel', up);
    };
  }, [onRefresh]);

  if (phase === 'idle' && !pull) return null;
  const p = Math.min(1, pull / TRIGGER);
  const ready = pull >= TRIGGER;
  const dragging = phase === 'pull';
  return (
    <div aria-hidden={phase !== 'spin'} role="status" aria-label={phase === 'spin' ? 'Refreshing' : undefined}
      className="fixed left-1/2 z-[60] pointer-events-none"
      style={{ top: 'calc(env(safe-area-inset-top) + 64px)', transform: `translate(-50%, ${pull - 52}px)`,
        transition: dragging ? 'none' : 'transform .32s cubic-bezier(.2,.9,.3,1)', opacity: phase === 'pull' ? p : pull ? 1 : 0 }}>
      <style>{`
        @keyframes ptrSpin { to { transform: rotate(360deg) } }
        @keyframes ptrPop { 0% { transform: scale(.6) } 70% { transform: scale(1.12) } 100% { transform: scale(1) } }
      `}</style>
      <div className="w-11 h-11 rounded-full grid place-items-center"
        style={{ background: 'var(--card)', border: '1px solid var(--line)', boxShadow: '0 6px 20px rgba(0,0,0,.14)',
          color: ready || phase !== 'pull' ? 'var(--ink)' : 'var(--ink-3)', transform: `scale(${0.7 + 0.3 * p})`, transition: dragging ? 'none' : 'transform .2s' }}>
        {phase === 'spin' ? (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" style={{ animation: 'ptrSpin .7s linear infinite' }}>
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".18" strokeWidth="2.4" />
            <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        ) : phase === 'done' ? (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" style={{ animation: 'ptrPop .3s ease-out', color: '#2f7d55' }}>
            <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          // Arrow: draws its ring as you pull, then flips to point up when letting go will refresh.
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".14" strokeWidth="2" />
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" transform="rotate(-90 12 12)"
              strokeDasharray={56.5} strokeDashoffset={56.5 * (1 - p)} />
            <g style={{ transform: `rotate(${ready ? 180 : 0}deg)`, transformOrigin: '12px 12px', transition: 'transform .22s cubic-bezier(.2,.9,.3,1.3)' }}>
              <path d="M12 7.5v9M8.2 12.8L12 16.6l3.8-3.8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          </svg>
        )}
      </div>
    </div>
  );
}
