import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Check, Undo2 } from 'lucide-react';
import { odooCall } from '../../../services/odoo';
import { PageHeader, Segmented, StatCards } from '../../ui/Page';
import { useNav } from '../../layout/nav';

// Follow-ups: things to chase with Flipkart seller support. Nothing is sent from here: copy the ticket text,
// raise the ticket in Seller Hub, then mark it done with the ticket number (or dismiss it).

interface Mark { state: 'done' | 'dismissed'; ticket: string; note: string }
interface Ret { id: number; account: string; return_id: string; tracking_id: string; sku: string; requested: string; age: number;
  days_left: number; reason: string; mark: Mark | null; ticket_text: string }
interface Clm { id: number; account: string; order_id: string; return_id: string; sku: string; claim_id: string; status: string;
  age: number | null; amount: number; why: string; auto_closed: boolean; mark: Mark | null; ticket_text: string }
interface Data { returns: Ret[]; claims: Clm[]; counts: { returns: number; claims: number; price: number; closed: number };
  rules: { not_back_after: number; claim_window: number; stale_claim: number } }

const inr = (n: number) => '₹' + Math.round(n || 0).toLocaleString('en-IN');
const box = { background: 'var(--card)', border: '1px solid var(--line)' } as const;

export default function FollowUps() {
  const { prefix } = useNav();
  const [kind, setKind] = useState<'return' | 'claim'>('return');
  const [show, setShow] = useState<'open' | 'closed'>('open');
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState<number | null>(null);
  const [ticketFor, setTicketFor] = useState<number | null>(null);
  const [ticket, setTicket] = useState('');
  const [window_, setWindow] = useState<'all' | 'open_window' | 'expired'>('open_window');

  const load = useCallback(async () => {
    setBusy(true); setMsg('');
    try { setData(await odooCall<Data>('flipkart.followup', 'get', [], { show })); }
    catch (e: any) { setMsg(e?.message || 'Could not load follow-ups'); }
    setBusy(false);
  }, [show]);
  useEffect(() => { load(); }, [load]);

  const mark = async (ids: number[], state: 'done' | 'dismissed' | 'open', t = '') => {
    try { await odooCall('flipkart.followup', 'mark', [kind, ids, state], { ticket: t }); setTicketFor(null); setTicket(''); load(); }
    catch (e: any) { setMsg(e?.message || 'Could not save'); }
  };
  const copy = async (id: number, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(id); window.setTimeout(() => setCopied(null), 1500); }
    catch { setMsg('Copy is blocked here; select the text and copy it'); }
  };

  const returns = useMemo(() => (data?.returns || []).filter(r =>
    window_ === 'all' ? true : window_ === 'open_window' ? r.days_left > 0 : r.days_left <= 0), [data, window_]);
  const rows: (Ret | Clm)[] = kind === 'return' ? returns : (data?.claims || []);
  const inWindow = (data?.returns || []).filter(r => r.days_left > 0).length;

  return (
    <div className="grid gap-5">
      <PageHeader eyebrow="Flipkart" title="Follow-ups"
        subtitle={<>Returns that never came back and claims Flipkart closed without a decision. Copy the ticket text, raise it in Seller Hub, then mark it done. Nothing is sent from here.</>} />
      {msg && <p className="text-sm" style={{ color: 'var(--bad)' }}>{msg}</p>}
      <StatCards items={[
        { label: 'Returns not received', value: data?.counts.returns ?? '–', sub: data ? `${inWindow} still inside ${data.rules.claim_window} days` : undefined, tone: inWindow ? 'bad' : undefined },
        { label: 'Claims without a decision', value: data?.counts.claims ?? '–' },
        { label: 'Price changes to check', value: data ? <Link to={prefix('/flipkart/price-watch')} className="inline-flex items-center min-h-[44px] underline underline-offset-4">{data.counts.price}</Link> : '–' },
        { label: 'Handled', value: data?.counts.closed ?? '–' },
      ]} />
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label="Follow-up type" value={kind} onChange={v => setKind(v)} options={[{ value: 'return', label: 'Returns not received' }, { value: 'claim', label: 'Claims' }]} />
        <Segmented label="Show" value={show} onChange={v => setShow(v)} options={[{ value: 'open', label: 'To do' }, { value: 'closed', label: 'Handled' }]} />
        {kind === 'return' && (
          <Segmented label="Claim window" value={window_} onChange={v => setWindow(v)}
            options={[{ value: 'open_window', label: 'Can still claim' }, { value: 'expired', label: 'Past 60 days' }, { value: 'all', label: 'All' }]} />
        )}
      </div>

      <div className="rounded-[20px] overflow-hidden" style={box}>
        {busy && <p className="p-5 text-sm" style={{ color: 'var(--ink-3)' }}>Loading</p>}
        {!busy && rows.length === 0 && (
          <p className="p-5 text-sm" style={{ color: 'var(--ink-3)' }}>
            {show === 'closed' ? 'Nothing handled yet.' : kind === 'return' ? 'No returns waiting in this view.' : 'Every submitted claim has a decision.'}</p>
        )}
        <ul>
          {!busy && rows.map(r => {
            const isRet = kind === 'return';
            const rr = r as Ret, cc = r as Clm;
            return (
              <li key={r.id} className="grid gap-3 p-4 sm:p-5" style={{ borderTop: '1px solid var(--line)' }}>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="grid gap-0.5 min-w-0">
                    <span className="font-medium break-words">{r.sku || '—'}</span>
                    <span className="text-xs font-mono break-all" style={{ color: 'var(--ink-3)' }}>
                      {isRet ? <>Return {rr.return_id}{rr.tracking_id ? ` · ${rr.tracking_id}` : ''}</> : <>{cc.order_id}{cc.claim_id ? ` · claim ${cc.claim_id}` : ''}</>}
                    </span>
                    <span className="text-xs" style={{ color: 'var(--ink-3)' }}>{r.account}{isRet && rr.reason ? ` · ${rr.reason.replace(/_/g, ' ').toLowerCase()}` : ''}</span>
                  </div>
                  <div className="text-right grid gap-0.5 shrink-0">
                    {isRet ? (
                      <>
                        <span className="text-sm tabular-nums">{rr.age} days since request</span>
                        <span className="text-xs" style={{ color: rr.days_left > 0 ? (rr.days_left <= 15 ? 'var(--bad)' : 'var(--ink-2)') : 'var(--ink-3)' }}>
                          {rr.days_left > 0 ? `${rr.days_left} day${rr.days_left === 1 ? '' : 's'} left to claim` : 'Past the 60-day window'}</span>
                      </>
                    ) : (
                      <>
                        <span className="text-sm tabular-nums">{inr(cc.amount)}</span>
                        <span className="text-xs" style={{ color: cc.auto_closed ? 'var(--bad)' : 'var(--ink-2)' }}>{cc.why}</span>
                      </>
                    )}
                  </div>
                </div>
                {show === 'open' && (
                  <p className="text-[13px] leading-relaxed p-3 rounded-xl" style={{ background: 'var(--raised)', color: 'var(--ink-2)' }}>{r.ticket_text}</p>
                )}
                {r.mark && (
                  <p className="text-xs" style={{ color: 'var(--ink-3)' }}>{r.mark.state === 'done' ? `Ticket raised${r.mark.ticket ? ` · ${r.mark.ticket}` : ''}` : 'Dismissed'}</p>
                )}
                {ticketFor === r.id ? (
                  <form onSubmit={e => { e.preventDefault(); mark([r.id], 'done', ticket.trim()); }} className="flex flex-wrap gap-2">
                    <input autoFocus value={ticket} onChange={e => setTicket(e.target.value)} placeholder="Ticket number (optional)" aria-label="Ticket number"
                      className="flex-1 min-w-[180px] h-10 px-3 rounded-xl text-sm outline-none" style={{ background: 'var(--raised)', border: '1px solid var(--line)', color: 'var(--ink)' }} />
                    <button type="submit" className="h-10 px-4 rounded-xl text-[13px] font-medium" style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>Save</button>
                    <button type="button" onClick={() => setTicketFor(null)} className="h-10 px-3 rounded-xl text-[13px]" style={{ color: 'var(--ink-2)' }}>Cancel</button>
                  </form>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {show === 'open' ? (
                      <>
                        <button type="button" onClick={() => copy(r.id, r.ticket_text)} className="h-9 px-3 rounded-xl inline-flex items-center gap-1.5 text-[13px] font-medium" style={{ background: 'var(--primary-bg)', color: 'var(--primary-ink)' }}>
                          {copied === r.id ? <Check size={14} /> : <Copy size={14} />}{copied === r.id ? 'Copied' : 'Copy ticket text'}</button>
                        <button type="button" onClick={() => { setTicketFor(r.id); setTicket(''); }} className="h-9 px-3 rounded-xl text-[13px] font-medium" style={{ border: '1px solid var(--line)' }}>Ticket raised</button>
                        <button type="button" onClick={() => mark([r.id], 'dismissed')} className="h-9 px-3 rounded-xl text-[13px]" style={{ color: 'var(--ink-2)' }}>Dismiss</button>
                      </>
                    ) : (
                      <button type="button" onClick={() => mark([r.id], 'open')} className="h-9 px-3 rounded-xl inline-flex items-center gap-1.5 text-[13px]" style={{ border: '1px solid var(--line)' }}><Undo2 size={14} />Move back to to do</button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
