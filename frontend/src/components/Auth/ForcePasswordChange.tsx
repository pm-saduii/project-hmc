import React from 'react';
import toast from 'react-hot-toast';
import { KeyRound, LogOut } from 'lucide-react';
import { supabase } from '../../services/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { C } from '../Common';

/** After signing in with a password someone else set (Reset / Set password): choose a new one before using the app. */
export default function ForcePasswordChange() {
  const { profile, signOut } = useAuth();
  const [pw, setPw] = React.useState('');
  const [pw2, setPw2] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const problem = pw.length < 8 ? 'At least 8 characters'
    : !/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw) ? 'Use letters and numbers'
    : pw2 && pw !== pw2 ? 'The two passwords do not match' : '';
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem || pw !== pw2) { toast.error(problem || 'Type the new password twice'); return; }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pw });
      if (error) throw error;
      const { error: flagError } = await supabase.rpc('password_changed');
      if (flagError) throw flagError;
      toast.success('Password changed');
      window.location.reload();
    } catch (err) {
      const m = err instanceof Error ? err.message : String((err as { message?: string })?.message || 'Could not change the password');
      toast.error(/different from the old|PASSWORD_NOT_CHANGED/i.test(m) ? 'Choose a password different from the temporary one' : m);
      setBusy(false);
    }
  };
  const input = 'box-border h-[42px] w-full rounded-lg border-[1.5px] border-line bg-white px-3 font-sans text-[14px] text-ink outline-none';
  return (
    <div className="min-h-screen grid place-items-center p-4 font-sans" style={{ background: C.bg }}>
      <form onSubmit={(e) => void save(e)} className="w-full max-w-[420px] bg-white rounded-2xl border border-line shadow-[0_20px_50px_rgba(15,42,74,0.12)] p-7 flex flex-col gap-4">
        <span className="w-11 h-11 rounded-xl grid place-items-center text-white" style={{ background: C.primary }}><KeyRound size={20} /></span>
        <div>
          <h1 className="m-0 text-[20px] font-bold text-ink">Choose a new password</h1>
          <p className="mt-1 mb-0 text-[13px] text-ink-2">You signed in with a temporary password{profile?.email ? ` (${profile.email})` : ''}. Set your own password to continue.</p>
        </div>
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink">New password
          <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className={input} autoFocus />
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink">Type it again
          <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} className={input} />
        </label>
        <span className="text-[12px]" style={{ color: pw && problem ? C.red : C.text3 }}>{pw && problem ? problem : 'At least 8 characters, with letters and numbers.'}</span>
        <button type="submit" disabled={busy} className="h-[42px] rounded-lg border-0 text-white font-semibold text-[14px] cursor-pointer disabled:opacity-60" style={{ background: C.primary }}>
          {busy ? 'Saving…' : 'Save and continue'}
        </button>
        <button type="button" onClick={() => void signOut()} className="self-center border-0 bg-transparent text-[13px] text-ink-2 cursor-pointer inline-flex items-center gap-1.5"><LogOut size={14} />Sign out</button>
      </form>
    </div>
  );
}
