import { useEffect } from 'react';

/**
 * Full-screen confirmation: a tick that draws itself in a circle, a title and one line, then it closes by itself
 * (or on tap). Used after a claim is queued so the person knows it went through before the next scan.
 */
export default function DoneTick({ title, sub, ms = 1700, onDone }: { title: string; sub?: string; ms?: number; onDone: () => void }) {
  useEffect(() => {
    navigator.vibrate?.([30, 40, 30]);
    const t = window.setTimeout(onDone, ms);
    return () => window.clearTimeout(t);
  }, [ms, onDone]);

  return (
    <div role="status" aria-live="assertive" onClick={onDone}
      className="fixed inset-0 z-[2147482000] grid place-items-center px-6"
      style={{ background: 'rgba(14,14,13,.55)', animation: 'dtFade .18s ease-out' }}>
      <style>{`
        @keyframes dtFade { from { opacity: 0 } to { opacity: 1 } }
        @keyframes dtPop { 0% { transform: scale(.86); opacity: 0 } 60% { transform: scale(1.03); opacity: 1 } 100% { transform: scale(1) } }
        @keyframes dtDraw { to { stroke-dashoffset: 0 } }
        .dt-card { animation: dtPop .32s cubic-bezier(.2,.9,.3,1.2) both }
        .dt-ring { stroke-dasharray: 164; stroke-dashoffset: 164; animation: dtDraw .45s ease-out .08s forwards }
        .dt-tick { stroke-dasharray: 48; stroke-dashoffset: 48; animation: dtDraw .3s ease-out .45s forwards }
        @media (prefers-reduced-motion: reduce) { .dt-card, .dt-ring, .dt-tick { animation: none; stroke-dashoffset: 0 } }
      `}</style>
      <div className="dt-card grid justify-items-center gap-3 text-center rounded-[24px] px-8 py-7 max-w-[320px] w-full"
        style={{ background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)', boxShadow: '0 20px 60px rgba(0,0,0,.25)' }}>
        <svg width="72" height="72" viewBox="0 0 60 60" fill="none" aria-hidden="true">
          <circle cx="30" cy="30" r="26" fill="#cfe6d2" />
          <circle className="dt-ring" cx="30" cy="30" r="26" stroke="#2f7d55" strokeWidth="3" strokeLinecap="round" transform="rotate(-90 30 30)" />
          <path className="dt-tick" d="M19 31l7.5 7.5L42 23" stroke="#2f7d55" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <div className="text-[17px] font-semibold">{title}</div>
        {sub && <div className="text-[13px] leading-relaxed" style={{ color: 'var(--ink-2)' }}>{sub}</div>}
      </div>
    </div>
  );
}
