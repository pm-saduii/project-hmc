import React from 'react';
import { AnimatePresence, MotionConfig, motion, useAnimate, useMotionValue, useSpring, useTransform, type MotionValue } from 'motion/react';
import { ArrowLeft, CalendarRange, Check, FileText, ListChecks, Loader2, MailCheck, ShieldCheck, Wallet } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../services/supabase';
import type { UserRole } from '../../types';

type Mode = 'login' | 'signup';
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/**
 * Sign-in page (KMS Theme, same design as project-kms): a brand panel and the form side by side.
 * Switching to "Create an account" makes the panel flow across the card like liquid and land on the
 * other side; the bubbles follow the pointer.
 */

// The panel is one SVG path (viewBox 0–100, stretched): a left edge and a right edge, each a curve.
const shape = (L: number[], R: number[]) =>
  `M${L[0]} 0 L${R[0]} 0 C${R[1]} 33 ${R[2]} 66 ${R[3]} 100 L${L[3]} 100 C${L[2]} 66 ${L[1]} 33 ${L[0]} 0 Z`;
const EDGE0 = [0, 0, 0, 0], EDGE100 = [100, 100, 100, 100];
const PANEL_LEFT = shape(EDGE0, [50, 58, 40, 48]);
const PANEL_RIGHT = shape([50, 42, 60, 52], EDGE100);
// Right edge surges across in an uneven wave, then the left edge lets go
const TO_RIGHT = [PANEL_LEFT, shape(EDGE0, [70, 92, 58, 80]), shape(EDGE0, [100, 112, 94, 104]), shape([22, 6, 34, 12], EDGE100), PANEL_RIGHT];
const TO_LEFT = [PANEL_RIGHT, shape([30, 8, 42, 20], EDGE100), shape([0, -12, 6, -4], EDGE100), shape(EDGE0, [78, 94, 66, 88]), PANEL_LEFT];
const FLOW = { duration: 0.95, times: [0, 0.28, 0.5, 0.74, 1], ease: 'easeInOut' as const };

const BUBBLES = [
  { icon: ListChecks, label: 'Tasks', size: 92, top: '12%', left: '14%', depth: 22, float: 3.2 },
  { icon: CalendarRange, label: 'Gantt', size: 68, top: '20%', left: '64%', depth: 34, float: 2.6 },
  { icon: FileText, label: 'One Page', size: 54, top: '46%', left: '38%', depth: 14, float: 3.8 },
  { icon: Wallet, label: 'Budget', size: 46, top: '44%', left: '76%', depth: 28, float: 2.9 },
];

const COMMIT = String(import.meta.env.VITE_COMMIT_ID || 'local').slice(0, 8);

const useDesktop = () => {
  const q = '(min-width: 768px)';
  const [on, setOn] = React.useState(() => window.matchMedia(q).matches);
  React.useEffect(() => {
    const m = window.matchMedia(q);
    const h = () => setOn(m.matches);
    m.addEventListener('change', h);
    return () => m.removeEventListener('change', h);
  }, []);
  return on;
};

const Logo = ({ size = 44 }: { size?: number }) => (
  <span className="grid shrink-0 place-items-center rounded-2xl bg-brand font-bold text-white shadow-lg shadow-brand/25" style={{ width: size, height: size, fontSize: size * 0.34 }}>PT</span>
);

export default function AuthPage() {
  const desktop = useDesktop();
  const [mode, setMode] = React.useState<Mode>('login');     // which form / panel text is shown
  const [target, setTarget] = React.useState<Mode>('login'); // where the panel is flowing to
  const busyFlow = React.useRef(false);
  const [moved, setMoved] = React.useState(false);   // no flow on first load, only after a switch
  const go = (m: Mode) => {
    if (m === target || busyFlow.current) return;
    setTarget(m);
    setMoved(true);
    if (!desktop) { setMode(m); return; }
    busyFlow.current = true;
    setTimeout(() => setMode(m), FLOW.duration * 500);          // swap sides while the panel covers the card
    setTimeout(() => { busyFlow.current = false; }, FLOW.duration * 1000);
  };

  // Pointer position over the card, -1…1, smoothed
  const px = useMotionValue(0), py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 120, damping: 18 }), sy = useSpring(py, { stiffness: 120, damping: 18 });
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    px.set(((e.clientX - r.left) / r.width) * 2 - 1);
    py.set(((e.clientY - r.top) / r.height) * 2 - 1);
  };

  const panelLeft = mode === 'login';
  return (
    <MotionConfig reducedMotion="user">
      <div className="relative flex min-h-full items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_top_left,#145E96_0%,#0C4C7D_45%,#062F4F_100%)] p-4 md:p-8">
        {/* soft background glow */}
        <motion.div aria-hidden className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-sky-300/20 blur-3xl"
          animate={{ x: [0, 40, 0], y: [0, 30, 0] }} transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }} />
        <motion.div aria-hidden className="pointer-events-none absolute -bottom-40 -right-24 h-[28rem] w-[28rem] rounded-full bg-amber-300/10 blur-3xl"
          animate={{ x: [0, -30, 0], y: [0, -40, 0] }} transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }} />

        <motion.div onPointerMove={onMove} onPointerLeave={() => { px.set(0); py.set(0); }}
          initial={{ opacity: 0, y: 40, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 140, damping: 20 }}
          className="relative grid w-full max-w-[920px] overflow-hidden rounded-3xl bg-white shadow-[0_30px_80px_-20px_rgba(2,20,40,0.55)] md:min-h-[600px] md:grid-cols-2">

          {/* Desktop: the flowing panel */}
          {desktop && (
            <svg className="pointer-events-none absolute inset-0 z-10 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <defs>
                <linearGradient id="hmc-panel" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#1A6AA6" /><stop offset="55%" stopColor="#0C4C7D" /><stop offset="100%" stopColor="#073659" />
                </linearGradient>
              </defs>
              <motion.path fill="url(#hmc-panel)" initial={{ d: PANEL_LEFT, x: '-100%' }}
                animate={{ d: target === 'signup' ? TO_RIGHT : moved ? TO_LEFT : PANEL_LEFT, x: '0%' }}
                transition={{ d: FLOW, x: { type: 'spring', stiffness: 110, damping: 20, delay: 0.1 } }} />
            </svg>
          )}

          {/* Panel content: bubbles + welcome text (desktop: over the panel; mobile: a banner on top) */}
          <div className={cx('relative z-20 h-48 overflow-hidden md:h-auto', desktop ? cx('row-start-1', panelLeft ? 'col-start-1' : 'col-start-2') : 'bg-gradient-to-br from-[#1A6AA6] via-brand to-[#073659]')}>
            <AnimatePresence mode="wait">
              <motion.div key={mode} className="absolute inset-0"
                initial={{ opacity: 0, x: desktop ? (panelLeft ? -24 : 24) : 0 }} animate={{ opacity: 1, x: 0, transition: { delay: desktop ? 0.12 : 0, duration: 0.35 } }}
                exit={{ opacity: 0, transition: { duration: 0.15 } }}>
                {BUBBLES.map((b, i) => <Bubble key={b.label} {...b} i={i} sx={sx} sy={sy} compact={!desktop} />)}
                <div className="absolute inset-x-6 bottom-6 text-white md:inset-x-10 md:bottom-12">
                  <div className="mb-2 hidden items-center gap-2 text-sm font-medium text-white/70 md:flex">
                    <span className="grid h-6 w-6 place-items-center rounded-md bg-white/15 text-[10px] font-bold text-brand-accent">PT</span>Project Tracking System
                  </div>
                  <h2 className="text-2xl font-semibold leading-tight md:text-[2rem]">{mode === 'login' ? 'Welcome back' : 'Join your project'}</h2>
                  <p className="mt-1.5 max-w-xs text-sm text-white/75 md:mt-2.5 md:text-[15px]">
                    {mode === 'login' ? 'Every project, task and report in one place.' : 'Use the email your project manager added to the project.'}
                  </p>
                  <div className="mt-4 hidden items-center gap-1.5 text-xs text-white/55 md:flex"><ShieldCheck size={14} />Access is limited to people added to a project.</div>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Form side */}
          <div className={cx('relative flex items-center px-6 py-8 md:px-12', desktop && cx('row-start-1', panelLeft ? 'col-start-2' : 'col-start-1'))}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={mode} className="w-full"
                initial={{ opacity: 0, x: mode === 'login' ? -30 : 30 }} animate={{ opacity: 1, x: 0, transition: { duration: 0.3, delay: desktop ? 0.1 : 0 } }}
                exit={{ opacity: 0, x: mode === 'login' ? 30 : -30, transition: { duration: 0.18 } }}>
                {mode === 'login' ? <SignInForm onSignup={() => go('signup')} /> : <SignUpForm onBack={() => go('login')} />}
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.div>
        <div className="absolute bottom-3 right-4 font-mono text-[10px] text-white/40">{COMMIT}</div>
      </div>
    </MotionConfig>
  );
}

/** A glassy bubble with a module icon: pops in, floats, and shifts with the pointer by its depth. */
function Bubble({ icon: Icon, size, top, left, depth, float, i, sx, sy, compact }: (typeof BUBBLES)[number] & { i: number; sx: MotionValue<number>; sy: MotionValue<number>; compact: boolean }) {
  const x = useTransform(sx, (v) => v * depth);
  const y = useTransform(sy, (v) => v * depth);
  const s = compact ? size * 0.55 : size;
  return (
    <motion.div className="absolute" style={{ top: compact ? `calc(${top} * 0.6)` : top, left, x, y }}
      initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.25 + i * 0.09 }}>
      <motion.div animate={{ y: [0, -9, 0] }} transition={{ duration: float, repeat: Infinity, ease: 'easeInOut' }}
        className="grid place-items-center rounded-full text-white shadow-[inset_-6px_-10px_20px_rgba(0,0,0,0.25),0_12px_30px_rgba(2,20,40,0.35)] ring-1 ring-white/25 backdrop-blur-sm"
        style={{ width: s, height: s, background: 'radial-gradient(circle at 32% 28%, rgba(255,255,255,0.65), rgba(120,190,240,0.35) 38%, rgba(12,76,125,0.15) 70%)' }}>
        <Icon size={Math.round(s * 0.38)} strokeWidth={1.8} className="drop-shadow" />
      </motion.div>
    </motion.div>
  );
}

/** Input whose label floats up when focused, filled or autofilled; its own error (or note) under it. */
function FloatField({ id, label, error, note, right, ...rest }: React.InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; error?: string; note?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div>
      <div className="relative">
        <input id={id} placeholder=" " aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} {...rest}
          className={cx('peer h-[52px] w-full rounded-xl border bg-white px-3.5 pt-4 text-[15px] text-slate-900 outline-none transition focus:ring-4',
            error ? 'border-red-400 focus:border-red-500 focus:ring-red-500/10' : 'border-slate-200 focus:border-brand focus:ring-brand/10', right ? 'pr-16' : '')} />
        <label htmlFor={id}
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[15px] text-slate-400 transition-all duration-150
            peer-focus:top-[13px] peer-focus:text-[11px] peer-focus:font-medium peer-focus:text-brand
            peer-[:not(:placeholder-shown)]:top-[13px] peer-[:not(:placeholder-shown)]:text-[11px]
            peer-autofill:top-[13px] peer-autofill:text-[11px]">{label}</label>
        {right && <div className="absolute right-2 top-1/2 -translate-y-1/2">{right}</div>}
      </div>
      <AnimatePresence initial={false}>
        {error ? (
          <motion.p key="err" id={`${id}-err`} className="overflow-hidden text-xs text-red-600"
            initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto', marginTop: 4 }} exit={{ opacity: 0, height: 0, marginTop: 0 }}>{error}</motion.p>
        ) : note ? (
          <motion.p key="note" className="overflow-hidden text-xs text-emerald-700"
            initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto', marginTop: 4 }} exit={{ opacity: 0, height: 0, marginTop: 0 }}>{note}</motion.p>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const useShake = () => {
  const [scope, animate] = useAnimate<HTMLFormElement>();
  return [scope, () => { void animate(scope.current, { x: [0, -12, 11, -8, 6, -3, 0] }, { duration: 0.45 }); }] as const;
};
const friendly = (message: string) => (message === 'ACCOUNT_INACTIVE' ? 'This account is disabled. Please contact an administrator.' : message);

function SubmitButton({ busy, done, children }: { busy: boolean; done?: boolean; children: React.ReactNode }) {
  return (
    <motion.button type="submit" disabled={busy || done} whileTap={{ scale: 0.97 }}
      className={cx('relative flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-xl text-[15px] font-semibold text-white shadow-lg transition-colors',
        done ? 'bg-emerald-600 shadow-emerald-600/25' : 'bg-brand shadow-brand/25 hover:bg-brand-deep')}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={done ? 'done' : busy ? 'busy' : 'idle'} className="flex items-center gap-2"
          initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.15 }}>
          {done ? <><Check size={18} />Welcome!</> : busy ? <Loader2 size={18} className="animate-spin" /> : children}
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
}

function FormError({ text }: { text?: string }) {
  return (
    <AnimatePresence initial={false}>
      {text && (
        <motion.div role="alert" className="overflow-hidden rounded-xl bg-red-50 text-sm text-red-700 ring-1 ring-red-100"
          initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
          <div className="px-3.5 py-2.5">{text}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const ShowToggle = ({ show, onToggle }: { show: boolean; onToggle: () => void }) => (
  <button type="button" onClick={onToggle} aria-label={show ? 'Hide password' : 'Show password'}
    className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-brand">{show ? 'Hide' : 'Show'}</button>
);

function SignInForm({ onSignup }: { onSignup: () => void }) {
  const { signIn } = useAuth();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [show, setShow] = React.useState(false);
  const [errs, setErrs] = React.useState<{ email?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [scope, shake] = useShake();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = {
      email: !email.trim() ? 'Enter your email' : !EMAIL.test(email.trim()) ? 'That email does not look right' : undefined,
      password: !password ? 'Enter your password' : undefined,
    };
    setErrs(next);
    if (next.email || next.password) return shake();
    setBusy(true);
    try { await signIn(email.trim(), password); setDone(true); }
    catch (err) { setErrs({ form: friendly((err as Error).message) }); shake(); }
    finally { setBusy(false); }
  };

  return (
    <form ref={scope} onSubmit={submit} noValidate>
      <div className="mb-7 flex items-center gap-3">
        <Logo />
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Sign in</h1>
          <p className="text-sm text-slate-500">Continue to your projects</p>
        </div>
      </div>
      <div className="grid gap-3.5">
        <FloatField id="auth-email" label="Email" type="email" value={email} autoComplete="email" autoFocus
          onChange={(e) => { setEmail(e.target.value); if (errs.email || errs.form) setErrs({}); }} error={errs.email} />
        <FloatField id="auth-password" label="Password" type={show ? 'text' : 'password'} value={password} autoComplete="current-password"
          onChange={(e) => { setPassword(e.target.value); if (errs.password || errs.form) setErrs({}); }} error={errs.password}
          right={<ShowToggle show={show} onToggle={() => setShow((v) => !v)} />} />
        <p className="-mt-1 text-xs text-slate-400">Forgot your password? Ask your Team Lead or an administrator to reset it; a temporary password is e-mailed to you.</p>
        <FormError text={errs.form} />
        <SubmitButton busy={busy} done={done}>Sign in</SubmitButton>
        <p className="mt-2 text-center text-sm text-slate-500">
          New here? <button type="button" onClick={onSignup} className="font-semibold text-brand hover:underline">Create an account</button>
        </p>
      </div>
    </form>
  );
}

function SignUpForm({ onBack }: { onBack: () => void }) {
  const { signUp } = useAuth();
  const [fullName, setFullName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [show, setShow] = React.useState(false);
  const [role, setRole] = React.useState<UserRole>('member');
  const [allowedRole, setAllowedRole] = React.useState<'member' | 'client' | null>(null);
  const [errs, setErrs] = React.useState<{ name?: string; email?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  const [scope, shake] = useShake();

  // The email must be in a project member list; that list decides member or client.
  const checkEmail = async (value: string) => {
    const normalized = value.trim().toLowerCase();
    if (!normalized || !EMAIL.test(normalized)) { setAllowedRole(null); return; }
    const response = await supabase.rpc('validate_member_email', { p_email: normalized });
    const members = (response.data as Array<{ email: string; type: 'internal' | 'client' }>) || [];
    if (response.error || members.length === 0) {
      setAllowedRole(null);
      setRole('member');
      setErrs((x) => ({ ...x, email: 'This email is not in any project member list. Ask your project manager to add you first.' }));
      return;
    }
    const next = members[0].type === 'client' ? 'client' : 'member';
    setAllowedRole(next);
    setRole(next);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = {
      name: !fullName.trim() ? 'Enter your full name' : undefined,
      email: !email.trim() ? 'Enter your email' : !EMAIL.test(email.trim()) ? 'That email does not look right' : errs.email,
      password: password.length < 6 ? 'At least 6 characters' : undefined,
    };
    setErrs(next);
    if (next.name || next.email || next.password) return shake();
    setBusy(true);
    try { await signUp(email.trim(), password, fullName.trim(), role); setSent(true); }
    catch (err) { setErrs({ form: friendly((err as Error).message) }); shake(); }
    finally { setBusy(false); }
  };

  return (
    <form ref={scope} onSubmit={submit} noValidate>
      <button type="button" onClick={onBack} className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-brand"><ArrowLeft size={16} />Back to sign in</button>
      <AnimatePresence mode="wait" initial={false}>
        {sent ? (
          <motion.div key="sent" className="text-center" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}>
            <motion.div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-full bg-emerald-50 text-emerald-600"
              initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }}>
              <MailCheck size={30} />
            </motion.div>
            <h1 className="text-xl font-semibold text-slate-900">Check your email</h1>
            <p className="mx-auto mt-1.5 max-w-xs text-sm text-slate-500">We sent a confirmation link to <span className="font-medium text-slate-700">{email.trim()}</span>. Open it, then sign in here.</p>
            <button type="button" onClick={onBack} className="mt-6 h-11 w-full rounded-xl bg-brand text-sm font-semibold text-white hover:bg-brand-deep">Back to sign in</button>
          </motion.div>
        ) : (
          <motion.div key="ask" exit={{ opacity: 0, scale: 0.97 }}>
            <h1 className="text-xl font-semibold text-slate-900">Create your account</h1>
            <p className="mb-6 mt-1 text-sm text-slate-500">Use the email your project manager added to the project.</p>
            <div className="grid gap-3.5">
              <FloatField id="signup-name" label="Full name" value={fullName} autoComplete="name" autoFocus
                onChange={(e) => { setFullName(e.target.value); if (errs.name || errs.form) setErrs((x) => ({ ...x, name: undefined, form: undefined })); }} error={errs.name} />
              <FloatField id="signup-email" label="Email" type="email" value={email} autoComplete="email"
                onChange={(e) => { setEmail(e.target.value); setAllowedRole(null); setErrs((x) => ({ ...x, email: undefined, form: undefined })); }}
                onBlur={() => void checkEmail(email)} error={errs.email}
                note={allowedRole && `Found in a project as ${allowedRole === 'client' ? 'a customer contact — your account will be a Client' : 'staff — your account will be a Member'}.`} />
              <FloatField id="signup-password" label="Password (at least 6 characters)" type={show ? 'text' : 'password'} value={password} autoComplete="new-password"
                onChange={(e) => { setPassword(e.target.value); if (errs.password || errs.form) setErrs((x) => ({ ...x, password: undefined, form: undefined })); }} error={errs.password}
                right={<ShowToggle show={show} onToggle={() => setShow((v) => !v)} />} />
              <FormError text={errs.form} />
              <SubmitButton busy={busy}>Create account</SubmitButton>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </form>
  );
}
