import { useCallback, useEffect, useRef, useState } from 'react';
import { odooCall } from '../../services/odoo';
import { Check, ChevronDown, RefreshCw, Search, Zap } from 'lucide-react';

// AI providers (Google AI Studio, Groq, or another OpenAI-compatible service) and which one does each job.
// Each task has a main provider + model and an optional backup that takes over if the main one fails or is
// rate-limited, so both providers can run at the same time. Keys never come back to the browser: only whether
// one is saved and its last 4 characters.

type Provider = 'google' | 'groq' | 'custom';
interface ProviderInfo { label: string; saved: boolean; last4: string; help: string; url: string }
interface Route { provider: string; model: string; backup_provider: string; backup_model: string; more?: { provider: string; model: string }[] }
interface Settings { providers: Record<Provider, ProviderInfo>; tasks: { id: string; label: string }[]; routes: Record<string, Route>; assistant_enabled: boolean }
interface Model { id: string; name: string; context: number }

const ORDER: Provider[] = ['google', 'groq', 'custom'];
const field = 'w-full h-10 px-3 rounded-[10px] text-sm outline-none';
const fieldStyle = { background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' } as const;
const box = { background: 'var(--card)', border: '1px solid var(--line)' } as const;

// Searchable list of the models the provider really offers. A name that isn't in the list can still be typed and used.
function ModelPicker({ label, value, onChange, disabled, list, error, loading, onLoad }: {
  label: string; value: string; onChange: (v: string) => void; disabled: boolean; list: Model[] | null; error: string; loading: boolean; onLoad: (force: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const toggle = () => { if (!open) { setQ(''); onLoad(false); } setOpen(!open); };
  const pick = (id: string) => { onChange(id); setOpen(false); };
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = (list || []).filter(m => words.every(w => `${m.id} ${m.name}`.toLowerCase().includes(w)));
  const typed = q.trim();
  return (
    <div ref={root} className="grid gap-1 text-xs min-w-0 content-start" style={{ color: 'var(--ink-3)' }} onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}>
      <span>{label}</span>
      <button type="button" disabled={disabled} onClick={toggle} aria-expanded={open} aria-label={`${label}: ${value || 'not chosen'}`}
        className={`${field} flex items-center justify-between gap-2 text-left disabled:opacity-50`} style={fieldStyle}>
        <span className={`truncate ${value ? 'font-mono text-[13px]' : ''}`} style={value ? undefined : { color: 'var(--ink-3)' }}>{value || (disabled ? 'Choose a provider first' : 'Choose a model')}</span>
        <ChevronDown size={15} className="shrink-0" />
      </button>
      {open && !disabled && (
        <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--line)', background: 'var(--card)', color: 'var(--ink)' }}>
          <div className="flex items-center gap-2 px-3" style={{ borderBottom: '1px solid var(--line)' }}>
            <Search size={14} className="shrink-0" />
            <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search or type a model name" aria-label="Search models" className="flex-1 min-w-0 h-10 bg-transparent text-sm outline-none"
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (hits.length) pick(hits[0].id); else if (typed) pick(typed); } }} />
            <button type="button" onClick={() => onLoad(true)} aria-label="Reload the model list" title="Reload the model list" className="no-min p-1"><RefreshCw size={13} className={loading ? 'animate-spin' : ''} /></button>
          </div>
          <div className="max-h-60 overflow-y-auto overscroll-contain py-1">
            {hits.map(m => (
              <button key={m.id} type="button" onClick={() => pick(m.id)} className="no-min w-full px-3 py-2 flex items-center justify-between gap-3 text-left" style={m.id === value ? { background: 'var(--line)' } : undefined}>
                <span className="font-mono text-[13px] break-all">{m.id}</span>
                {m.context > 0 && <span className="shrink-0" style={{ color: 'var(--ink-3)' }}>{Math.round(m.context / 1000)}k</span>}
              </button>
            ))}
            {!hits.length && <p className="px-3 py-2" style={{ color: error ? 'var(--bad)' : 'var(--ink-3)' }}>{loading ? 'Loading models' : error || 'No model matches'}</p>}
            {typed && !(list || []).some(m => m.id === typed) && <button type="button" onClick={() => pick(typed)} className="no-min w-full px-3 py-2 text-left underline underline-offset-2">Use "{typed}"</button>}
          </div>
        </div>
      )}
      {!open && error && <span style={{ color: 'var(--bad)' }}>{error}</span>}
    </div>
  );
}

export default function AiSettings() {
  const [s, setS] = useState<Settings | null>(null);
  const [keys, setKeys] = useState<Record<Provider, string>>({ google: '', groq: '', custom: '' });
  const [customUrl, setCustomUrl] = useState('');
  const [routes, setRoutes] = useState<Record<string, Route>>({});
  const [assistant, setAssistant] = useState(false);
  const [models, setModels] = useState<Partial<Record<Provider, Model[] | string>>>({});   // list, or an error message
  const [loadingModels, setLoadingModels] = useState<Partial<Record<Provider, boolean>>>({});
  const [tests, setTests] = useState<Record<string, { ok: boolean; text: string } | 'busy'>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const apply = (r: Settings) => { setS(r); setRoutes(JSON.parse(JSON.stringify(r.routes))); setAssistant(r.assistant_enabled); setCustomUrl(r.providers.custom.url || ''); };
  useEffect(() => { odooCall<Settings>('flipkart.ai.router', 'ui_settings', [], {}).then(apply).catch(e => setMsg({ ok: false, text: e?.message || 'Could not load AI settings' })); }, []);

  const usable = (p: string) => !!p && (s?.providers[p as Provider]?.saved || !!keys[p as Provider]);
  const loadModels = useCallback(async (p: Provider, force = false) => {
    if (!force && models[p] && typeof models[p] !== 'string') return;
    setLoadingModels(m => ({ ...m, [p]: true }));
    try { const list = await odooCall<Model[]>('flipkart.ai.router', 'list_models', [p, keys[p] || null], {}); setModels(m => ({ ...m, [p]: list })); }
    catch (e: any) { setModels(m => ({ ...m, [p]: e?.message || 'Could not list models' })); }
    setLoadingModels(m => ({ ...m, [p]: false }));
  }, [keys, models]);
  // Load the model lists for every provider a task already uses.
  useEffect(() => {
    if (!s) return;
    const used = new Set<Provider>();
    Object.values(routes).forEach(r => { if (usable(r.provider)) used.add(r.provider as Provider); if (usable(r.backup_provider)) used.add(r.backup_provider as Provider); r.more?.forEach(m => { if (usable(m.provider)) used.add(m.provider as Provider); }); });
    used.forEach(p => loadModels(p));
  }, [s]); // eslint-disable-line react-hooks/exhaustive-deps

  const setRoute = (task: string, patch: Partial<Route>) => setRoutes(r => ({ ...r, [task]: { ...r[task], ...patch } }));
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await odooCall<Settings>('flipkart.ai.router', 'save_settings', [{ keys, custom_url: customUrl, routes, assistant_enabled: assistant }], {});
      apply(r); setKeys({ google: '', groq: '', custom: '' }); setMsg({ ok: true, text: 'AI settings saved' });
    } catch (e: any) { setMsg({ ok: false, text: e?.message || 'Could not save' }); }
    setBusy(false);
  };
  const removeKey = async (p: Provider) => {
    if (!window.confirm(`Remove the saved ${s?.providers[p].label} key?`)) return;
    setBusy(true);
    try { apply(await odooCall<Settings>('flipkart.ai.router', 'save_settings', [{ clear: [p] }], {})); setModels(m => ({ ...m, [p]: undefined })); }
    catch (e: any) { setMsg({ ok: false, text: e?.message || 'Could not remove' }); }
    setBusy(false);
  };
  const test = async (task: string, which: 'main' | 'backup') => {
    const r = routes[task]; const p = which === 'main' ? r.provider : r.backup_provider; const m = which === 'main' ? r.model : r.backup_model;
    const k = `${task}:${which}`;
    setTests(t => ({ ...t, [k]: 'busy' }));
    try { const res = await odooCall<{ reply: string; ms: number }>('flipkart.ai.router', 'test', [p, m, keys[p as Provider] || null], {}); setTests(t => ({ ...t, [k]: { ok: true, text: `Works · ${(res.ms / 1000).toFixed(1)} s` } })); }
    catch (e: any) { setTests(t => ({ ...t, [k]: { ok: false, text: (e?.message || 'Failed').slice(0, 160) } })); }
  };

  if (!s) return <section className="rounded-[20px] p-5 text-sm" style={{ ...box, color: 'var(--ink-3)' }}>{msg?.text || 'Loading AI settings'}</section>;

  const modelPick = ({ p, value, onChange, label }: { p: string; value: string; onChange: (v: string) => void; label: string }) => {
    const list = models[p as Provider];
    return <ModelPicker label={label} value={value} onChange={onChange} disabled={!usable(p)} list={Array.isArray(list) ? list : null}
      error={typeof list === 'string' ? list : ''} loading={!!loadingModels[p as Provider]} onLoad={force => loadModels(p as Provider, force)} />;
  };
  const providerPick = ({ value, onChange, label, allowNone }: { value: string; onChange: (v: string) => void; label: string; allowNone?: boolean }) => (
    <label className="grid gap-1 text-xs content-start" style={{ color: 'var(--ink-3)' }}>{label}
      <select value={value} onChange={e => onChange(e.target.value)} className={field} style={fieldStyle}>
        <option value="">{allowNone ? 'No backup' : 'Choose'}</option>
        {ORDER.map(p => <option key={p} value={p} disabled={!usable(p)}>{s.providers[p].label}{usable(p) ? '' : ' (add key)'}</option>)}
      </select>
    </label>
  );
  const testResult = ({ k }: { k: string }) => {
    const t = tests[k];
    if (!t) return null;
    return <span className="text-xs" style={{ color: t === 'busy' ? 'var(--ink-3)' : t.ok ? 'var(--good)' : 'var(--bad)' }}>{t === 'busy' ? 'Testing…' : t.text}</span>;
  };

  return (
    <section className="rounded-[20px] p-5 grid gap-6 content-start" style={box}>
      <div className="grid gap-1">
        <h2 className="text-[17px] font-medium">AI</h2>
        <p className="text-xs" style={{ color: 'var(--ink-3)' }}>Save a key for Google AI Studio, Groq or both, then choose which one does each job. A backup takes over when the main one fails or hits its limit. Without one, a busy Google model hands over to gemini-3.5-flash-lite.</p>
      </div>

      {/* Keys */}
      <div className="grid gap-3">
        <span className="text-[13px] font-medium">API keys</span>
        {ORDER.map(p => {
          const info = s.providers[p];
          return (
            <div key={p} className="grid gap-2 p-3 rounded-2xl" style={{ border: '1px solid var(--line)' }}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium">{info.label}</span>
                {info.saved
                  ? <span className="inline-flex items-center gap-1.5 text-xs" style={{ color: 'var(--good)' }}><Check size={13} />Saved{info.last4 ? ` ····${info.last4}` : ''}
                      <button type="button" onClick={() => removeKey(p)} className="no-min ml-1 underline underline-offset-2" style={{ color: 'var(--ink-3)' }}>Remove</button></span>
                  : <span className="text-xs" style={{ color: 'var(--ink-3)' }}>No key</span>}
              </div>
              <input type="password" autoComplete="new-password" value={keys[p]} onChange={e => setKeys(k => ({ ...k, [p]: e.target.value }))}
                placeholder={info.saved ? 'Saved · paste a new key to replace it' : `Paste the key · ${info.help}`} className={field} style={fieldStyle} />
              {p === 'custom' && (
                <input value={customUrl} onChange={e => setCustomUrl(e.target.value)} placeholder="Chat completions URL, e.g. https://openrouter.ai/api/v1/chat/completions" className={`${field} font-mono text-[12px]`} style={fieldStyle} />
              )}
            </div>
          );
        })}
      </div>

      {/* Which AI does what */}
      <div className="grid gap-3">
        <span className="text-[13px] font-medium">Which AI does what</span>
        {s.tasks.map(t => {
          const r = routes[t.id] || { provider: '', model: '', backup_provider: '', backup_model: '' };
          return (
            <div key={t.id} className="grid gap-3 p-3 rounded-2xl" style={{ border: '1px solid var(--line)' }}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[13px] font-medium">{t.label}</span>
                {t.id === 'assistant' && (
                  <label className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--ink-2)' }}>
                    <input type="checkbox" checked={assistant} onChange={e => setAssistant(e.target.checked)} />Assistant on</label>
                )}
              </div>
              <div className="grid sm:grid-cols-[230px_minmax(0,1fr)] gap-2">
                {providerPick({ label: 'Main', value: r.provider, onChange: v => { setRoute(t.id, { provider: v, model: '' }); if (usable(v)) loadModels(v as Provider); } })}
                {modelPick({ p: r.provider, label: 'Model', value: r.model, onChange: v => setRoute(t.id, { model: v }) })}
              </div>
              <div className="grid sm:grid-cols-[230px_minmax(0,1fr)] gap-2">
                {providerPick({ label: 'Backup', allowNone: true, value: r.backup_provider, onChange: v => { setRoute(t.id, { backup_provider: v, backup_model: '' }); if (usable(v)) loadModels(v as Provider); } })}
                {r.backup_provider ? modelPick({ p: r.backup_provider, label: 'Backup model', value: r.backup_model, onChange: v => setRoute(t.id, { backup_model: v }) }) : <span />}
              </div>
              {(r.more || []).map((m, i) => {
                const put = (patch: Partial<typeof m>) => setRoute(t.id, { more: r.more!.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                return (
                  <div key={i} className="grid sm:grid-cols-[230px_minmax(0,1fr)_auto] gap-2">
                    {providerPick({ label: `Then, ${i + 3}`, value: m.provider, onChange: v => { put({ provider: v, model: '' }); if (usable(v)) loadModels(v as Provider); } })}
                    {modelPick({ p: m.provider, label: `Model ${i + 3}`, value: m.model, onChange: v => put({ model: v }) })}
                    <button type="button" aria-label={`Remove model ${i + 3}`} onClick={() => setRoute(t.id, { more: r.more!.filter((_, j) => j !== i) })} className="no-min h-10 self-start sm:mt-5 px-2 text-xs underline underline-offset-2 justify-self-start" style={{ color: 'var(--ink-3)' }}>Remove</button>
                  </div>);
              })}
              {!!r.backup_provider && (r.more?.length || 0) < 4 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <button type="button" onClick={() => setRoute(t.id, { more: [...(r.more || []), { provider: '', model: '' }] })} className="no-min h-8 px-3 rounded-lg text-xs font-medium" style={{ border: '1px solid var(--line)' }}>Add another model</button>
                  {!r.more?.length && <span className="text-xs" style={{ color: 'var(--ink-3)' }}>Each model has its own daily limit. Put the best one first.</span>}
                </div>)}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <button type="button" disabled={!r.provider || !r.model} onClick={() => test(t.id, 'main')} className="no-min h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40" style={{ border: '1px solid var(--line)' }}><Zap size={12} />Test main</button>
                {testResult({ k: `${t.id}:main` })}
                {r.backup_provider && <>
                  <button type="button" disabled={!r.backup_model} onClick={() => test(t.id, 'backup')} className="no-min h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40" style={{ border: '1px solid var(--line)' }}><Zap size={12} />Test backup</button>
                  {testResult({ k: `${t.id}:backup` })}
                </>}
              </div>
            </div>
          );
        })}
      </div>

      {msg && <p className="text-sm" style={{ color: msg.ok ? 'var(--good)' : 'var(--bad)' }}>{msg.text}</p>}
      <button type="button" disabled={busy} onClick={save} className="justify-self-start h-10 px-5 rounded-xl text-[13px] font-medium disabled:opacity-50" style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>{busy ? 'Saving' : 'Save AI settings'}</button>
    </section>
  );
}
