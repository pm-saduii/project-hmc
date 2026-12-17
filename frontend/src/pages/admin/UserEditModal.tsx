import { cx } from '../../utils/cx';
import React from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { format, isValid, parseISO } from 'date-fns';
import { Copy, KeyRound, RotateCcw, ShieldCheck } from 'lucide-react';
import { Btn, C, Modal } from '../../components/Common';
import { FormModal, Pill, StatusDot, tw } from '../../components/Admin/AdminUi';
import { useAuth } from '../../contexts/AuthContext';
import { useProjects } from '../../queries/projects';
import {
  ROLE_INFO, adminUsersApi, heldRoles, projectIdsFor,
  type AdminUser, type SignInInfo, type UserPatch,
} from '../../services/adminUsers';
import { type TeamsData } from '../../services/teams';
import { PROJECT_ROLE_LABEL } from '../../services/access';
import { supabase } from '../../services/supabase';
import { projectPath } from '../../utils/projectRoutes';
import type { ProjectRole } from '../../types';
import { fetchTeams } from '../../queries';

const when = (v?: string | null) => { if (!v) return ''; const d = parseISO(v); return isValid(d) ? format(d, 'dd/MM/yyyy') : ''; };

const ROLE_TEXT: Record<string, string> = { pm: 'PM', advisor: 'Project Advisor', lead: 'Project Lead', member: 'Member' };
/** One line for an audit-log entry. */
function describeAudit(action: string, d: Record<string, unknown>): string {
  const to = (d.to || {}) as Record<string, unknown>; const from = (d.from || {}) as Record<string, unknown>;
  switch (action) {
    case 'member.add': return `Added to the project as ${ROLE_TEXT[String(d.projectRole)] || 'member'}`;
    case 'member.remove': return 'Removed from the project';
    case 'member.access': {
      const parts: string[] = [];
      if (to.projectRole !== from.projectRole) parts.push(`role ${ROLE_TEXT[String(from.projectRole)] || '—'} → ${ROLE_TEXT[String(to.projectRole)] || '—'}`);
      if (to.canViewBudget !== from.canViewBudget) parts.push(to.canViewBudget ? 'can view budget' : 'cannot view budget');
      if (to.canEditEffort !== from.canEditEffort) parts.push(to.canEditEffort ? 'can edit effort' : 'cannot edit effort');
      return `Project access: ${parts.join(', ') || 'changed'}`;
    }
    case 'team_lead.add': return `Made Team Lead of ${String(d.team || 'a team')}`;
    case 'team_lead.remove': return `No longer Team Lead of ${String(d.team || 'a team')}`;
    case 'super_admin.add': return 'Made Super Admin';
    case 'super_admin.remove': return 'Super Admin removed';
    case 'sponsor.add': return 'Made Project Sponsor';
    case 'sponsor.remove': return 'Project Sponsor removed';
    case 'account.activate': return 'Account activated';
    case 'account.deactivate': return 'Account deactivated';
    default: return action;
  }
}

interface Draft { fullName: string; email: string; isSuperAdmin: boolean; isSponsor: boolean; leadTeamId: string; teamId: string }
const draftOf = (u: AdminUser): Draft => ({ fullName: u.fullName, email: u.email, isSuperAdmin: u.isSuperAdmin, isSponsor: u.isSponsor, leadTeamId: u.leadTeamId, teamId: u.teamId });

/**
 * Edit one user (opened from the Users list, /admin/users/:userId): profile, the roles they hold
 * (Super Admin, Team Lead of a team, Project Sponsor; everyone is Staff), their projects, password and status. Closes only from × or Close.
 */
export default function UserEditModal({ userId, onClose, onChanged }: { userId: string; onClose: () => void; onChanged: () => void }) {
  const { user: me, profile: myProfile } = useAuth();
  // Team Lead (acting): views their team's people and can only deactivate / activate Staff.
  const leadView = myProfile?.role === 'team_lead';
  const projects = useProjects();
  const [user, setUser] = React.useState<AdminUser | null>(null);
  const [signIn, setSignIn] = React.useState<SignInInfo | null>(null);
  const [projectIds, setProjectIds] = React.useState<string[]>([]);
  const [projectRoles, setProjectRoles] = React.useState<Record<string, ProjectRole | null>>({});
  const [teams, setTeams] = React.useState<TeamsData | null>(null);
  const [history, setHistory] = React.useState<{ at: string; actor_name: string; action: string; project_id: string | null; detail: Record<string, unknown> }[]>([]);
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [passwordOpen, setPasswordOpen] = React.useState(false);
  const [resetOpen, setResetOpen] = React.useState(false);
  const [confirm, setConfirm] = React.useState<null | 'deactivate' | 'activate' | 'delete'>(null);
  const isSelf = me?.id === userId;

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const [list, signIns, memberships] = await Promise.all([adminUsersApi.list(), adminUsersApi.signIns(), adminUsersApi.memberships()]);
      const found = list.find((u) => u.id === userId) || null;
      setUser(found);
      setDraft(found ? draftOf(found) : null);
      setSignIn(signIns[userId] || null);
      setProjectIds(found ? [...projectIdsFor(found, memberships)] : []);
      setTeams(await fetchTeams(true));
      if (found) {
        const { data } = await supabase.from('members').select('project_id,project_role').ilike('email', found.email);
        const log = await supabase.from('audit_log').select('at,actor_name,action,project_id,detail').ilike('target_email', found.email).order('at', { ascending: false }).limit(30);
        setHistory((log.data || []) as typeof history);
        setProjectRoles(Object.fromEntries(((data || []) as { project_id: string; project_role: ProjectRole | null }[]).map((r) => [r.project_id, r.project_role])));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to load the user');
    } finally { setLoading(false); }
  }, [userId]);
  React.useEffect(() => { void load(); }, [load]);

  if (!user || !draft) {
    return (
      <FormModal title={loading ? 'Loading…' : 'User not found'} onClose={onClose} width={440}
        footer={<><span className="ml-auto" /><Btn variant="ghost" onClick={onClose}>Close</Btn></>}>
        <div className="text-[13px] text-ink-2">{loading ? 'Loading the user…' : 'This user does not exist or was deleted.'}</div>
      </FormModal>
    );
  }

  const original = draftOf(user);
  const dirty = JSON.stringify(original) !== JSON.stringify(draft);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));
  const memberProjects = projectIds.map((id) => projects.find((p) => p.id === id)).filter(Boolean);

  const save = async () => {
    setSaving(true);
    try {
      const patch: UserPatch = {};
      if (draft.fullName.trim() !== user.fullName) {
        if (!draft.fullName.trim()) throw new Error('Enter a name');
        patch.fullName = draft.fullName.trim();
      }
      if (draft.email.trim().toLowerCase() !== user.email.toLowerCase()) patch.email = draft.email.trim().toLowerCase();
      if (draft.isSuperAdmin !== user.isSuperAdmin) patch.is_super_admin = draft.isSuperAdmin;
      if (draft.isSponsor !== user.isSponsor) patch.is_sponsor = draft.isSponsor;
      if (draft.leadTeamId !== user.leadTeamId) patch.lead_team_id = draft.leadTeamId || null;
      if (draft.teamId !== user.teamId && !draft.leadTeamId) patch.team_id = draft.teamId || null;
      if (Object.keys(patch).length) await adminUsersApi.update(user.id, patch);
      toast.success('Changes saved');
      onChanged();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save the changes');
    } finally { setSaving(false); }
  };

  const runConfirm = async () => {
    const action = confirm;
    if (!action) return;
    setSaving(true);
    try {
      if (action === 'delete') {
        await adminUsersApi.remove(user.id);
        toast.success('User deleted');
        onChanged();
        onClose();
        return;
      }
      await adminUsersApi.update(user.id, { is_active: action === 'activate' });
      toast.success(action === 'activate' ? 'User activated' : 'User deactivated');
      setConfirm(null);
      onChanged();
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the user');
    } finally { setSaving(false); }
  };

  const block = (title: string, children: React.ReactNode, extra?: React.ReactNode) => (
    <section className="border border-line rounded-xl py-4 px-[18px] flex flex-col gap-3 min-w-0">
      <div className="flex justify-between items-start gap-2.5 flex-wrap">
        <h3 className="m-0 text-[16px] font-bold text-ink">{title}</h3>
        {extra}
      </div>
      {children}
    </section>
  );
  // Never signed in (pending invitation): can be deleted and created again (Super Admin; Team Lead for their Staff).
  const neverSignedIn = !!signIn && !signIn.lastSignInAt;
  const subtitle = `${user.email} · Added ${when(user.createdAt) || '—'}${signIn ? ` · ${signIn.lastSignInAt ? `Last sign-in ${when(signIn.lastSignInAt)}` : signIn.invitedAt && !signIn.confirmedAt ? 'Invited, not joined yet' : 'Never signed in'}` : ''}`;

  return (
    <>
      <FormModal title={`Edit user · ${user.fullName || user.email}`} subtitle={subtitle} onClose={onClose} busy={saving} width={1040}
        footer={<>
          {heldRoles(user).map((r) => <Pill key={r} bg={ROLE_INFO[r].bg} fg={ROLE_INFO[r].fg}>{ROLE_INFO[r].label}</Pill>)}
          <StatusDot active={user.isActive} />
          {dirty && <span className="text-[13px] text-[#B45309] font-semibold">Unsaved changes</span>}
          <span className="ml-auto" />
          <Btn variant="ghost" onClick={onClose} disabled={saving}>Close</Btn>
          {!leadView && <Btn onClick={() => void save()} disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save changes'}</Btn>}
        </>}>
        <div className="grid grid-cols-[repeat(auto-fit,_minmax(380px,_1fr))] gap-4 items-start">
          <div className="flex flex-col gap-4 min-w-0">
            {block('Profile', <>
              <label className={tw.fieldLabel}>Full name<input value={draft.fullName} readOnly={leadView} onChange={(e) => set('fullName', e.target.value)} className={tw.input} /></label>
              <label className={tw.fieldLabel}>Email<input type="email" value={draft.email} readOnly={leadView} onChange={(e) => set('email', e.target.value)} className={tw.input} />
                {!leadView && <span className={tw.hint}>Changing the email changes how they sign in.</span>}
              </label>
            </>, <span className="flex gap-1.5">
              {user.isActive && user.id !== me?.id && <Btn small variant="outline" onClick={() => setResetOpen(true)} title="Generate a new temporary password and e-mail it"><RotateCcw size={13} className="mr-1.5" />Reset password</Btn>}
              {!leadView && <Btn small variant="outline" onClick={() => setPasswordOpen(true)}><KeyRound size={13} className="mr-1.5" />Set password</Btn>}
            </span>)}

            {leadView ? block('Roles', (
              <div className="flex gap-1.5 flex-wrap">
                {heldRoles(user).map((r) => <Pill key={r} bg={ROLE_INFO[r].bg} fg={ROLE_INFO[r].fg}>{ROLE_INFO[r].label}</Pill>)}
                <span className={cx(tw.hint, '!w-full')}>Only a Super Admin gives the Team Lead, Sponsor or Super Admin role.</span>
              </div>
            )) : block('Roles', <>
              {!draft.leadTeamId && (
                <label className={tw.fieldLabel}>Team (belongs to)
                  <select value={draft.teamId} onChange={(e) => set('teamId', e.target.value)} className={tw.input}>
                    <option value="">No team</option>
                    {(teams?.teams || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  <span className={tw.hint}>Their Team Lead sees and manages them. They still see only the projects they are assigned to.</span>
                </label>
              )}
              <div className="text-[11px] text-ink-2 -mt-1.5">A person can hold several roles and switches between them from their user menu. They start as the lowest one after signing in.</div>
              <label className="flex gap-2.5 items-start text-[13px]" style={{ cursor: isSelf ? 'default' : 'pointer' }}>
                <input type="checkbox" checked={draft.isSuperAdmin} disabled={isSelf} onChange={(e) => set('isSuperAdmin', e.target.checked)} className="mt-[3px] accent-brand" />
                <span><strong>{ROLE_INFO.admin.label}</strong><br /><span className="text-[11px] text-ink-2">{ROLE_INFO.admin.description}</span>{isSelf && <span className="text-[11px] text-ink-3"> · you cannot change your own</span>}</span>
              </label>
              <label className="flex gap-2.5 items-start text-[13px]">
                <ShieldCheck size={16} className="mt-0.5" style={{ color: ROLE_INFO.team_lead.fg }} />
                <span className="flex-1"><strong>{ROLE_INFO.team_lead.label}</strong><br /><span className="text-[11px] text-ink-2">{ROLE_INFO.team_lead.description}. One team per person.</span>
                  <select value={draft.leadTeamId} onChange={(e) => set('leadTeamId', e.target.value)} className={cx(tw.input, '!mt-1.5')}>
                    <option value="">Not a Team Lead</option>
                    {(teams?.teams || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </span>
              </label>
              <label className="flex gap-2.5 items-start text-[13px] cursor-pointer">
                <input type="checkbox" checked={draft.isSponsor} onChange={(e) => set('isSponsor', e.target.checked)} className="mt-[3px] accent-brand" />
                <span><strong>{ROLE_INFO.sponsor.label}</strong><br /><span className="text-[11px] text-ink-2">{ROLE_INFO.sponsor.description}</span></span>
              </label>
              <div className="flex gap-2.5 items-start text-[13px] text-ink-2">
                <input type="checkbox" checked readOnly disabled className="mt-[3px]" />
                <span><strong className="text-ink">{ROLE_INFO.member.label}</strong><br /><span className="text-[11px]">{ROLE_INFO.member.description} (always)</span></span>
              </div>
            </>)}
          </div>

          <div className="flex flex-col gap-4 min-w-0">
            {block('Projects', <>
              <div className="text-[11px] font-bold text-ink-2">MEMBER OF {memberProjects.length} PROJECT{memberProjects.length === 1 ? '' : 'S'}</div>
              {memberProjects.length === 0 && <div className="text-[13px] text-ink-3">Not in any project member list.</div>}
              {memberProjects.map((p) => p && (
                <Link key={p.id} to={projectPath(p.id, 'members')} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, padding: '5px 0', textDecoration: 'none', color: C.text, borderBottom: `1px solid ${C.bg2}` }}>
                  <span>{p.code}{p.customerAbbreviation ? ` (${p.customerAbbreviation})` : ''} <span className="text-[11px] text-ink-2">{p.name}</span></span>
                  <span className="text-[11px] font-semibold text-brand whitespace-nowrap">{projectRoles[p.id] ? PROJECT_ROLE_LABEL[projectRoles[p.id]!] : '—'}</span>
                </Link>
              ))}
              <div className={tw.hint}>The Team Lead or the PM assigns people and their role in each project's Members page.</div>
            </>)}

            {block('History', history.length === 0 ? <div className="text-[13px] text-ink-3">No changes recorded yet.</div> : (
              <div className="flex flex-col max-h-[220px] overflow-y-auto">
                {history.map((h, i) => {
                  const proj = h.project_id ? projects.find((p) => p.id === h.project_id) : null;
                  return (
                    <div key={i} className="flex gap-2.5 text-[12px] py-1.5 px-0 border-b border-b-page-2">
                      <span className="text-ink-3 whitespace-nowrap">{when(h.at)}</span>
                      <span className="flex-1">{describeAudit(h.action, h.detail)}{proj ? ` · ${proj.code}` : ''}</span>
                      <span className="text-ink-2 whitespace-nowrap">{h.actor_name}</span>
                    </div>
                  );
                })}
              </div>
            ))}

            {!user.isSuperAdmin && !isSelf && (!leadView || (!user.leadTeamId && !user.isSponsor && user.teamId === myProfile?.leadTeamId)) && (
              <section className="border border-[#FECACA] rounded-xl py-3.5 px-[18px] flex items-center gap-3 flex-wrap">
                <div className="flex-[1_1_220px]">
                  <h3 className="m-0 text-[16px] font-bold text-[#B91C1C]">{neverSignedIn ? 'Not joined yet' : user.isActive ? 'Deactivate account' : 'Inactive account'}</h3>
                  <div className="text-[13px] text-ink-2">
                    {neverSignedIn ? 'They have never signed in. Delete the account to create it again (a new invitation), or deactivate it.'
                      : user.isActive ? 'They can no longer sign in. Their history stays. An inactive account can then be deleted.' : 'This account cannot sign in. Activate it again, or delete it for good.'}
                  </div>
                </div>
                {user.isActive
                  ? <Btn variant="outline" onClick={() => setConfirm('deactivate')} style={{ color: '#B91C1C', borderColor: '#FCA5A5' }}>Deactivate</Btn>
                  : <Btn variant="outline" onClick={() => setConfirm('activate')}>Activate</Btn>}
                {(neverSignedIn || (!user.isActive && !leadView)) && <Btn variant="danger" onClick={() => setConfirm('delete')}>Delete user</Btn>}
              </section>
            )}
          </div>
        </div>
      </FormModal>

      {passwordOpen && <PasswordModal user={user} onClose={() => setPasswordOpen(false)} />}
      {resetOpen && <ResetPasswordModal user={user} onClose={() => setResetOpen(false)} />}
      {confirm && (
        <Modal title={confirm === 'delete' ? 'Delete user' : confirm === 'activate' ? 'Activate user' : 'Deactivate user'} onClose={() => !saving && setConfirm(null)} width={440} closeOnBackdrop={false}>
          <p className="text-[13px] text-ink-2 mt-0 mx-0 mb-5 leading-[1.6]">
            {confirm === 'delete' ? `${user.email} and their sign-in account will be deleted permanently.${neverSignedIn ? ' You can then create the user again from Employees or Invite user.' : ''}`
              : confirm === 'activate' ? `${user.email} will be able to sign in again.`
                : `${user.email} will no longer be able to sign in.`}
          </p>
          <div className="flex gap-2.5 justify-end">
            <Btn variant="ghost" onClick={() => setConfirm(null)} disabled={saving}>Cancel</Btn>
            <Btn variant={confirm === 'activate' ? 'primary' : 'danger'} onClick={() => void runConfirm()} disabled={saving}>
              {saving ? 'Working…' : confirm === 'delete' ? 'Delete user' : confirm === 'activate' ? 'Activate' : 'Deactivate'}
            </Btn>
          </div>
        </Modal>
      )}
    </>
  );
}

function PasswordModal({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const [password, setPassword] = React.useState('');
  const [mustChange, setMustChange] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const save = async () => {
    if (password.length < 6) { toast.error('The password must be at least 6 characters.'); return; }
    setBusy(true);
    try {
      await adminUsersApi.update(user.id, { password, mustChange });
      toast.success('Password set');
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not set the password');
    } finally { setBusy(false); }
  };
  return (
    <FormModal title="Set password" subtitle={user.email} onClose={onClose} busy={busy} width={460}
      footer={<><span className="ml-auto" /><Btn variant="ghost" onClick={onClose} disabled={busy}>Cancel</Btn><Btn onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Set password'}</Btn></>}>
      <label className={tw.fieldLabel}>New password
        <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={tw.input} autoFocus />
        <span className={tw.hint}>At least 6 characters. Tell the user over a private channel.</span>
      </label>
      <label className="flex gap-2 items-center text-[13px] text-ink">
        <input type="checkbox" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} className="accent-brand" />
        They must choose a new password at next sign-in
      </label>
    </FormModal>
  );
}

/** Reset password: the server generates a temporary one, e-mails it, and shows it here once; the user must change it at sign-in. */
function ResetPasswordModal({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const [sendEmail, setSendEmail] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<Awaited<ReturnType<typeof adminUsersApi.resetPassword>> | null>(null);
  const run = async () => {
    setBusy(true);
    try {
      const r = await adminUsersApi.resetPassword(user.id, sendEmail);
      setResult(r);
      if (r.emailed) toast.success(`New password e-mailed to ${r.email}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not reset the password');
    } finally { setBusy(false); }
  };
  const copy = () => { void navigator.clipboard?.writeText(result?.password || '').then(() => toast.success('Copied')); };
  return (
    <FormModal title="Reset password" subtitle={user.fullName ? `${user.fullName} · ${user.email}` : user.email} onClose={onClose} busy={busy} width={480}
      footer={<><span className="ml-auto" />
        {result ? <Btn onClick={onClose}>Done</Btn> : <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn onClick={() => void run()} disabled={busy}>{busy ? 'Resetting…' : 'Reset password'}</Btn>
        </>}
      </>}>
      {!result ? <>
        <p className="m-0 text-[13px] text-ink">The system makes a new temporary password. Their current password stops working, and they must choose a new one right after signing in.</p>
        <label className="flex gap-2 items-center text-[13px] text-ink">
          <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} className="accent-brand" />
          E-mail the new password to {user.email}
        </label>
      </> : <>
        <div className="rounded-xl border border-line bg-page p-4 flex flex-col gap-2">
          <span className="text-[11px] font-semibold text-ink-2 uppercase tracking-[0.05em]">Temporary password</span>
          <div className="flex items-center gap-2">
            <code className="text-[20px] font-bold tracking-[0.08em] text-ink select-all">{result.password}</code>
            <Btn small variant="outline" onClick={copy}><Copy size={13} className="mr-1" />Copy</Btn>
          </div>
          <span className={tw.hint}>Shown only now. They must change it at their next sign-in.</span>
        </div>
        <div className={cx('text-[13px] rounded-lg py-2 px-3', result.emailed ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800')}>
          {result.emailed ? `E-mailed to ${result.email}.`
            : result.emailError === 'not requested' ? 'Not e-mailed: give it to them over a private channel.'
            : `The e-mail could not be sent (${result.emailError}). Give the password to them over a private channel.`}
        </div>
      </>}
    </FormModal>
  );
}
