import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import type { User } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { odooLogin, userIsManager } from '../services/odoo';
import { setQueenToken } from '../services/queen';
import { Lock, Mail, Eye, EyeOff, Zap, Sun, Moon, AlertCircle, RefreshCw, ArrowLeft, CheckCircle, Building2, ShieldCheck } from 'lucide-react';
import { BRAND } from '../config/brand';

type Step = 'email' | 'password' | 'otp';

interface FoundWorkspace {
  tenantId: string;
  workspaceName: string;
  odooDb: string;
  otpEnabled: boolean;
  isQueenTenant?: boolean;
}

// The heading says what actually happened, not always "Workspace not found".
function errorTitle(msg: string | null | undefined, fallback: string) {
  const m = (msg || '').toLowerCase();
  if (/too many|rate limit|try again (in|later)|429/.test(m)) return 'Too many attempts';
  if (/network|fetch|timeout|unreachable/.test(m)) return 'Cannot reach the server';
  if (/password|credential|wrong|invalid login|access denied/.test(m)) return 'Wrong email or password';
  if (/no workspace|not found|unknown/.test(m)) return 'Workspace not found';
  return fallback;
}

export default function Login() {
  const { login, isLoading, error, clearError, setAuthUser, persistCredentials } = useAuth();
  const { isDark, toggleTheme } = useTheme();

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [workspace, setWorkspace] = useState<FoundWorkspace | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  // OTP state
  const [otpCode, setOtpCode] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [pendingUser, setPendingUser] = useState<User | null>(null);
  const [pendingEmail, setPendingEmail] = useState('');

  // ── STEP 1: Find workspace by email ────────────────────────────────────────
  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setLookupLoading(true);
    setLookupError(null);

    try {
      const r = await fetch('/api/auth/find-workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const data = await r.json();

      if (!r.ok || data.error) {
        setLookupError(data.error || 'No workspace found for this email.');
        return;
      }

      setWorkspace(data as FoundWorkspace);
      setStep('password');
      setTimeout(() => document.getElementById('biz-password-input')?.focus(), 80);
    } catch {
      setLookupError('Network error. Please try again.');
    } finally {
      setLookupLoading(false);
    }
  };

  // ── STEP 2: Authenticate ───────────────────────────────────────────────────
  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace) return;
    clearError();
    setLookupError(null);

    // Queen tenant: authenticate against port-8070 Queenfinger Odoo
    if (workspace.isQueenTenant) {
      setLookupLoading(true);
      try {
        const r = await fetch('/api/queen/authenticate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ login: email.trim().toLowerCase(), password }),
        });
        const result = await r.json();
        if (!r.ok || result.error) throw new Error(result.error || 'Invalid credentials');

        // Store the queen JWT so queenCall() can authorize against /api/queen/rpc.
        if (result.token) setQueenToken(result.token);

        const userData: User = {
          uid: result.uid,
          name: result.name || email,
          username: result.username || email,
          email: result.username || email,
          db: result.db || workspace.odooDb,
          company_id: Array.isArray(result.company_id) ? result.company_id : [1, ''],
          company_name: result.company_name || workspace.workspaceName,
          is_admin: true, // queen users bypass the WorkHoursGate
          session_id: `queen-${result.uid}-${Date.now()}`,
          is_queen_tenant: true,
        };
        setAuthUser(userData);
      } catch (err: any) {
        setLookupError(err.message || 'Authentication failed');
      } finally {
        setLookupLoading(false);
      }
      return;
    }

    // If OTP is enabled: verify credentials first without committing to auth context
    if (workspace.otpEnabled) {
      setLookupLoading(true);
      try {
        const result = await odooLogin(email.trim().toLowerCase(), password, workspace.odooDb);
        if (!result?.uid) throw new Error('Incorrect password. Please try again.');

        let isAdmin = result.is_system || result.is_admin || false;
        try { isAdmin = await userIsManager(); } catch { /* keep Odoo value */ }

        const userData: User = {
          uid: result.uid,
          name: result.name || email,
          username: result.username || email,
          email: result.username || email,
          db: result.db || workspace.odooDb,
          company_id: Array.isArray(result.company_id) ? result.company_id : [1],
          company_name: result.company_name || workspace.workspaceName,
          is_admin: isAdmin,
          session_id: `odoo-${result.uid}-${Date.now()}`,
          is_queen_tenant: workspace.isQueenTenant ?? false,
        };

        if (isAdmin) {
          // Credentials verified — save now so auto re-login works after session expiry.
          persistCredentials(email.trim().toLowerCase(), password, workspace.odooDb);
          // Admin + OTP enabled → send code, hold user pending OTP
          setPendingUser(userData);
          setPendingEmail(userData.email || email);
          setOtpCode('');
          setOtpError('');
          setOtpSending(true);
          const sr = await fetch('/api/auth/send-otp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: userData.email || email }),
          });
          const sd = await sr.json();
          if (!sr.ok) throw new Error(sd.error || 'Failed to send verification email.');
          setStep('otp');
        } else {
          // Non-admin: OTP not required, complete login immediately
          persistCredentials(email.trim().toLowerCase(), password, workspace.odooDb);
          setAuthUser(userData);
        }
      } catch (err: any) {
        setLookupError(err.message || 'Authentication failed');
      } finally {
        setLookupLoading(false);
        setOtpSending(false);
      }
      return;
    }

    // OTP disabled: regular login flow (use setAuthUser to include is_queen_tenant)
    setLookupLoading(true);
    try {
      const result = await odooLogin(email.trim().toLowerCase(), password, workspace.odooDb);
      if (!result?.uid) throw new Error('Invalid credentials — please try again.');
      let isAdmin = result.is_system || result.is_admin || false;
      try { isAdmin = await userIsManager(); } catch { /* keep Odoo value */ }
      const userData: User = {
        uid: result.uid,
        name: result.name || email,
        username: result.username || email,
        email: result.username || email,
        db: result.db || workspace.odooDb,
        company_id: Array.isArray(result.company_id) ? result.company_id : [1],
        company_name: result.company_name || workspace.workspaceName,
        is_admin: isAdmin,
        session_id: `odoo-${result.uid}-${Date.now()}`,
        is_queen_tenant: workspace.isQueenTenant ?? false,
      };
      persistCredentials(email.trim().toLowerCase(), password, workspace.odooDb);
      setAuthUser(userData);
    } catch (err: any) {
      setLookupError(err.message || 'Authentication failed');
    } finally {
      setLookupLoading(false);
    }
  };

  // ── STEP 3: OTP verify ─────────────────────────────────────────────────────
  const handleOtpVerify = async () => {
    if (!pendingUser || otpCode.length < 6) return;
    setOtpVerifying(true);
    setOtpError('');
    try {
      const r = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: pendingEmail, code: otpCode }),
      });
      const d = await r.json();
      if (!r.ok) { setOtpError(d.error || 'Verification failed.'); return; }
      setAuthUser(pendingUser);
    } catch {
      setOtpError('Network error. Try again.');
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleResendOtp = async () => {
    if (!pendingEmail || otpSending) return;
    setOtpSending(true);
    setOtpError('');
    setOtpCode('');
    try {
      await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: pendingEmail }),
      });
    } finally {
      setOtpSending(false);
    }
  };

  const goBack = () => {
    setStep('email');
    setLookupError(null);
    clearError();
    setPassword('');
    setWorkspace(null);
    setPendingUser(null);
    setOtpCode('');
    setOtpError('');
  };

  const dark = isDark;

  return (
    <div className="min-h-screen flex">

      {/* ── Left panel: what the workspace does, on glass over the backdrop ── */}
      <div className="hidden lg:flex flex-1 items-center justify-center p-12">
        <div className="glass rounded-3xl p-10 max-w-md w-full">
          <div className="flex items-center gap-3 mb-10">
            <span className="w-10 h-10 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] grid place-items-center font-semibold">B</span>
            <span className={`text-lg font-semibold ${dark ? 'text-white' : 'text-[#101820]'}`}>{BRAND}</span>
          </div>
          <h1 className={`text-[34px] leading-[1.1] font-semibold tracking-[-0.02em] mb-4 ${dark ? 'text-white' : 'text-[#101820]'}`}>Orders, labels, claims and stock for your marketplace business</h1>
          <p className={`text-[15px] leading-relaxed ${dark ? 'text-[#c3ccd6]' : 'text-[#3c4854]'}`}>Scan a parcel to see what goes in it, file SPF claims from your phone, and keep Flipkart sales, inventory and settlements in one place.</p>
          <div className="mt-8 flex flex-wrap gap-2">
            <span className="chip-awb">FMPP4499569887</span><span className="chip-awb">SPF · 135 days</span><span className="chip-awb">Labels · 3×5 in</span>
          </div>
        </div>
      </div>

      {/* ── Right panel — form ─────────────────────────────────────────────── */}
      <div className="flex-1 lg:max-w-[480px] flex flex-col items-center justify-center p-8 relative glass-strong border-y-0 border-r-0">

        <button onClick={toggleTheme}
          className={`absolute top-6 right-6 p-2.5 rounded-xl border transition-all ${dark ? 'border-[#2a3250] text-amber-400 hover:bg-[#1e2440]' : 'border-gray-200 text-[var(--accent-text)] hover:bg-gray-50'}`}>
          {dark ? <Moon size={18} /> : <Moon size={18} />}
        </button>

        <div className="w-full max-w-sm">
          {/* Mobile logo */}
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <div className="w-10 h-10 rounded-xl bg-[#e8d47a] flex items-center justify-center">
              <Zap size={20} className="text-white" />
            </div>
            <div>
              <p className={`font-black text-lg ${dark ? 'text-white' : 'text-gray-900'}`}>{BRAND}</p>
              <p className="text-[11px] text-[#e8d47a] font-semibold">Business Portal</p>
            </div>
          </div>

          {/* ── STEP 1: Email ── */}
          {step === 'email' && (
            <>
              <h2 className={`text-2xl font-black mb-1 ${dark ? 'text-white' : 'text-gray-900'}`}>Sign in to your workspace</h2>
              <p className={`text-sm mb-8 ${dark ? 'text-[#6a7a9a]' : 'text-gray-500'}`}>Enter your business email to find your workspace</p>

              {lookupError && (
                <div className="mb-5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 flex items-start gap-2.5">
                  <AlertCircle size={16} className="text-red-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-red-400">{errorTitle(lookupError, 'Workspace not found')}</p>
                    <p className="text-xs text-red-400/80 mt-0.5">{lookupError}</p>
                  </div>
                </div>
              )}

              <form onSubmit={handleEmailSubmit} className="space-y-4">
                <div>
                  <label className={`label ${dark ? 'text-[#4a5580]' : 'text-gray-500'}`}>Business Email</label>
                  <div className="relative">
                    <Mail size={16} className={`absolute left-3.5 top-1/2 -translate-y-1/2 ${dark ? 'text-[#4a5580]' : 'text-gray-400'}`} />
                    <input type="email" value={email} onChange={e => { setEmail(e.target.value); setLookupError(null); }}
                      placeholder="you@company.com" required autoFocus autoComplete="email"
                      className={`input pl-10 ${dark ? 'bg-[#1e2440] border-[#2a3250] text-white focus:border-[#e8d47a]' : 'border-gray-200 focus:border-[#e8d47a]'}`} />
                  </div>
                </div>
                <button type="submit" disabled={lookupLoading}
                  className="btn-primary w-full justify-center py-3 text-sm font-bold mt-2"
                  style={{ background: '#e8d47a' }}>
                  {lookupLoading ? <RefreshCw size={16} className="animate-spin" /> : <Mail size={16} />}
                  {lookupLoading ? 'Finding workspace...' : 'Continue →'}
                </button>
              </form>

              <p className={`text-center text-sm mt-6 ${dark ? 'text-[#6a7a9a]' : 'text-gray-500'}`}>
                New to {BRAND}? <Link to="/signup" className="text-[#e8d47a] font-bold">Create a workspace</Link>
              </p>
            </>
          )}

          {/* ── STEP 2: Password ── */}
          {step === 'password' && workspace && (
            <>
              <button onClick={goBack}
                className={`flex items-center gap-1.5 text-xs font-semibold mb-6 transition-colors ${dark ? 'text-[#5a6a8a] hover:text-[#e8d47a]' : 'text-gray-400 hover:text-violet-600'}`}>
                <ArrowLeft size={14} /> Back
              </button>

              <h2 className={`text-2xl font-black mb-1 ${dark ? 'text-white' : 'text-gray-900'}`}>Enter your password</h2>
              <p className={`text-sm mb-5 ${dark ? 'text-[#6a7a9a]' : 'text-gray-500'}`}>Signing in to your workspace</p>

              <div className={`flex items-center gap-3 rounded-xl p-3.5 mb-6 border ${dark ? 'bg-emerald-500/10 border-emerald-500/20' : 'bg-emerald-50 border-emerald-200'}`}>
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${dark ? 'bg-emerald-500/20' : 'bg-emerald-100'}`}>
                  <Building2 size={18} className="text-emerald-500" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-emerald-500 leading-tight">{workspace.workspaceName}</p>
                  <p className={`text-xs font-mono truncate mt-0.5 ${dark ? 'text-[#4a7a6a]' : 'text-emerald-600/70'}`}>db: {workspace.odooDb}</p>
                </div>
                <CheckCircle size={16} className="text-emerald-500 flex-shrink-0 ml-auto" />
              </div>

              {(error || lookupError) && (
                <div className="mb-5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 flex items-start gap-2.5">
                  <AlertCircle size={16} className="text-red-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-red-400">{errorTitle(error || lookupError, 'Sign-in failed')}</p>
                    <p className="text-xs text-red-400/80 mt-0.5">{error || lookupError}</p>
                  </div>
                </div>
              )}

              <form onSubmit={handlePasswordSubmit} className="space-y-4">
                <div>
                  <label className={`label ${dark ? 'text-[#4a5580]' : 'text-gray-500'}`}>Email</label>
                  <div className="relative">
                    <Mail size={16} className={`absolute left-3.5 top-1/2 -translate-y-1/2 ${dark ? 'text-[#4a5580]' : 'text-gray-400'}`} />
                    <input type="email" value={email} readOnly
                      className={`input pl-10 opacity-60 cursor-default select-none ${dark ? 'bg-[#1a1e30] border-[#2a3250] text-white' : 'border-gray-200 bg-gray-50'}`} />
                  </div>
                </div>
                <div>
                  <label className={`label ${dark ? 'text-[#4a5580]' : 'text-gray-500'}`}>Password</label>
                  <div className="relative">
                    <Lock size={16} className={`absolute left-3.5 top-1/2 -translate-y-1/2 ${dark ? 'text-[#4a5580]' : 'text-gray-400'}`} />
                    <input id="biz-password-input" type={showPass ? 'text' : 'password'} value={password}
                      onChange={e => { if (password !== e.target.value) { clearError(); setLookupError(null); } setPassword(e.target.value); }}
                      placeholder="••••••••" required autoComplete="current-password"
                      className={`input pl-10 pr-10 ${dark ? 'bg-[#1e2440] border-[#2a3250] text-white focus:border-[#e8d47a]' : 'border-gray-200 focus:border-[#e8d47a]'}`} />
                    <button type="button" onClick={() => setShowPass(p => !p)}
                      className={`absolute right-3.5 top-1/2 -translate-y-1/2 ${dark ? 'text-[#4a5580] hover:text-gray-300' : 'text-gray-400 hover:text-gray-600'}`}>
                      {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={isLoading || lookupLoading}
                  className="btn-primary w-full justify-center py-3 text-sm font-bold mt-2"
                  style={{ background: '#e8d47a' }}>
                  {(isLoading || lookupLoading) ? <RefreshCw size={16} className="animate-spin" /> : <Lock size={16} />}
                  {(isLoading || lookupLoading) ? 'Signing in...' : 'Sign in to Workspace'}
                </button>
              </form>
            </>
          )}

          {/* ── STEP 3: OTP ── */}
          {step === 'otp' && (
            <>
              <button onClick={() => { setStep('password'); setOtpCode(''); setOtpError(''); }}
                className={`flex items-center gap-1.5 text-xs font-semibold mb-6 transition-colors ${dark ? 'text-[#5a6a8a] hover:text-[#e8d47a]' : 'text-gray-400 hover:text-violet-600'}`}>
                <ArrowLeft size={14} /> Back
              </button>

              <div className="w-14 h-14 rounded-2xl bg-[#e8d47a]/15 flex items-center justify-center mx-auto mb-4">
                <ShieldCheck size={28} className="text-[#e8d47a]" />
              </div>
              <h2 className={`text-2xl font-black mb-1 text-center ${dark ? 'text-white' : 'text-gray-900'}`}>Admin Verification</h2>
              <p className={`text-sm mb-6 text-center ${dark ? 'text-[#6a7a9a]' : 'text-gray-500'}`}>
                A 6-digit code was sent to <strong className={dark ? 'text-white' : 'text-gray-800'}>{pendingEmail}</strong>
              </p>

              {otpError && (
                <div className="mb-4 p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 flex items-start gap-2.5">
                  <AlertCircle size={16} className="text-red-400 flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-red-400">{otpError}</p>
                </div>
              )}

              <div className="space-y-4">
                <input type="text" inputMode="numeric" maxLength={6} value={otpCode}
                  onChange={e => { setOtpCode(e.target.value.replace(/\D/g, '')); setOtpError(''); }}
                  placeholder="000000" autoFocus
                  className={`w-full text-center text-3xl font-black tracking-[0.4em] py-4 rounded-2xl border outline-none transition-all ${dark ? 'bg-[#1e2440] border-[#2a3250] text-white focus:border-[#e8d47a]' : 'bg-gray-50 border-gray-200 text-gray-900 focus:border-[#e8d47a]'}`} />

                <button onClick={handleOtpVerify} disabled={otpCode.length < 6 || otpVerifying}
                  className="btn-primary w-full justify-center py-3 text-sm font-bold"
                  style={{ background: '#e8d47a' }}>
                  {otpVerifying ? <RefreshCw size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
                  {otpVerifying ? 'Verifying…' : 'Verify & Sign In'}
                </button>

                <button onClick={handleResendOtp} disabled={otpSending}
                  className={`w-full text-center text-sm py-1 transition-colors ${dark ? 'text-[#e8d47a] hover:text-[#9d95f5]' : 'text-violet-600 hover:text-violet-800'}`}>
                  {otpSending ? 'Sending…' : 'Resend code'}
                </button>
              </div>
            </>
          )}

          <p className={`text-center text-xs mt-8 ${dark ? 'text-[#3a4a6a]' : 'text-gray-400'}`}>
            {BRAND} · Powered by Odoo 18
          </p>
        </div>
      </div>
    </div>
  );
}
