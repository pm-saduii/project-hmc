import { cx } from '../../utils/cx';
import React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { format, isValid, parseISO } from 'date-fns';
import { ChevronRight, RefreshCw, Trash2, UserPlus } from 'lucide-react';
import { Btn, C, ConfirmModal } from '../../components/Common';
import { AdminHeader, Pill, SearchBox, FormModal, StatusDot, tw } from '../../components/Admin/AdminUi';
import {
  ROLE_INFO, ROLE_ORDER, adminUsersApi, heldRoles, projectIdsFor,
  type AdminUser, type HeldRole, type SignInInfo,
} from '../../services/adminUsers';
import { type TeamsData } from '../../services/teams';
import { useAuth } from '../../contexts/AuthContext';
import UserEditModal from './UserEditModal';
import { fetchTeams, invalidateEmployees, useEmployees } from '../../queries';

const PAGE_SIZE = 25;
const AVATAR = ['#0C4C7D', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6', '#F97316', '#14B8A6'];
const avatarColor = (s: string) => AVATAR[[...s].reduce((a, ch) => a + ch.charCodeAt(0), 0) % AVATAR.length];
const initials = (u: AdminUser) => (u.fullName || u.email).split(/[\s@.]+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const when = (v?: string | null) => { if (!v) return ''; const d = parseISO(v); return isValid(d) ? format(d, 'dd/MM/yyyy') : ''; };

type Memberships = Awaited<ReturnType<typeof adminUsersApi.memberships>>;

/** /admin/users — everyone who can sign in; /admin/users/:userId opens the edit dialog over the list. */
export default function UsersPage() {
  const navigate = useNavigate();
  const { userId = '' } = useParams();
  const [users, setUsers] = React.useState<AdminUser[]>([]);
  const [signIns, setSignIns] = React.useState<Record<string, SignInInfo>>({});
  const [memberships, setMemberships] = React.useState<Memberships | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState('');
  const [role, setRole] = React.useState<HeldRole | 'all'>('all');
  const [teams, setTeams] = React.useState<TeamsData | null>(null);
  const [status, setStatus] = React.useState<'active' | 'inactive' | 'all'>('active');
  const [page, setPage] = React.useState(0);
  const [inviting, setInviting] = React.useState(false);
  const [deleting, setDeleting] = React.useState<AdminUser | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const [list, signInMap, memberMap] = await Promise.all([adminUsersApi.list(), adminUsersApi.signIns(), adminUsersApi.memberships()]);
      setUsers(list); setSignIns(signInMap); setMemberships(memberMap);
      setTeams(await fetchTeams(true));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to load users');
    } finally { setLoading(false); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);
  React.useEffect(() => { setPage(0); }, [search, role, status]);

  const { profile } = useAuth();
  // Team Lead (acting): only the people of their own team; adds Staff, deactivates / activates them.
  const isLead = profile?.role === 'team_lead';
  const myTeam = profile?.leadTeamId || '';
  const myTeamName = teams?.teams.find((t) => t.id === myTeam)?.name || 'your team';
  const visibleUsers = isLead ? users.filter((u) => u.teamId === myTeam) : users;
  const byStatus = visibleUsers.filter((u) => status === 'all' || (status === 'active' ? u.isActive : !u.isActive));
  const counts = Object.fromEntries(ROLE_ORDER.map((r) => [r, byStatus.filter((u) => heldRoles(u).includes(r)).length])) as Record<HeldRole, number>;
  const q = search.trim().toLowerCase();
  const rows = byStatus
    .filter((u) => role === 'all' || heldRoles(u).includes(role))
    .filter((u) => !q || `${u.fullName} ${u.email}`.toLowerCase().includes(q))
    .sort((a, b) => ROLE_ORDER.indexOf(heldRoles(a)[0] || 'member') - ROLE_ORDER.indexOf(heldRoles(b)[0] || 'member') || (a.fullName || a.email).localeCompare(b.fullName || b.email));
  const pageRows = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const signInKnown = Object.keys(signIns).length > 0;
  // Never signed in (pending invitation): delete to create again. Super Admin: anyone but Super Admins; Team Lead: their Staff.
  const canDeleteNew = (u: AdminUser) => signInKnown && !signIns[u.id]?.lastSignInAt && !u.isSuperAdmin && u.id !== profile?.id
    && (!isLead || (u.teamId === myTeam && !u.leadTeamId && !u.isSponsor));
  const removeUser = async (u: AdminUser) => {
    setDeleting(null);
    try {
      await adminUsersApi.remove(u.id);
      toast.success(`${u.email} deleted. You can create the user again.`);
      void invalidateEmployees();
      void load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete the user');
    }
  };

  const chip = (key: HeldRole | 'all', label: string, count: number) => {
    const active = role === key;
    return (
      <button key={key} type="button" aria-pressed={active} onClick={() => setRole(key)}
        className="h-8 py-0 px-3 rounded-full inline-flex items-center gap-1.5 font-sans text-[13px] cursor-pointer" style={{ border: `1px solid ${active ? '#B8D3EA' : C.border}`, background: active ? C.primaryBg : C.white, color: active ? '#0A3F68' : C.text2, fontWeight: active ? 600 : 500 }}>
        {label}
        <span className="text-[11px] font-bold py-0 px-1.5 rounded-full" style={{ background: active ? '#B8D3EA' : C.bg2 }}>{count}</span>
      </button>
    );
  };

  const projectsLabel = (u: AdminUser) => {
    if (u.isSuperAdmin || u.isSponsor) return 'All projects';
    if (!memberships) return '…';
    const n = projectIdsFor(u, memberships).size;
    return n ? `${n} project${n > 1 ? 's' : ''}` : 'None';
  };
  const teamLabel = (u: AdminUser) => {
    const name = (id: string) => teams?.teams.find((t) => t.id === id)?.name || '…';
    if (u.leadTeamId) return `${name(u.leadTeamId)} · Lead`;
    return u.teamId ? name(u.teamId) : '—';
  };

  return (
    <div className="h-full overflow-y-auto py-6 px-8 box-border flex flex-col gap-4 font-sans [&>*]:shrink-0">
      <AdminHeader
        title={isLead ? `Team members · ${myTeamName}` : 'Users'}
        description="People who can sign in and the roles they hold. What they do in a project comes from their role in it (Members page)."
        actions={<>
          <Btn variant="ghost" onClick={() => void load()} disabled={loading} title="Refresh"><RefreshCw size={14} /></Btn>
          <Btn onClick={() => setInviting(true)}><UserPlus size={14} className="mr-1.5" />Invite user</Btn>
        </>}
      />

      <div className="flex gap-2 flex-wrap">
        {!isLead && chip('all', 'All', byStatus.length)}
        {!isLead && ROLE_ORDER.map((r) => chip(r, ROLE_INFO[r].label, counts[r]))}
      </div>

      <section data-card="" className={cx(tw.panel, '!overflow-hidden')}>
        <div className="flex flex-wrap gap-2.5 py-3 px-3.5 border-b border-b-line items-center">
          <SearchBox value={search} onChange={setSearch} placeholder="Search name or email" />
          <label className="text-[13px] text-ink-2 flex items-center gap-1.5">Status
            <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}
              className="h-[34px] border border-line rounded-lg py-0 px-2 font-sans text-[13px] bg-white text-ink">
              <option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option>
            </select>
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[840px]" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th className={tw.th}>User</th><th className={tw.th}>Role</th><th className={tw.th}>Projects</th><th className={tw.th}>Team</th>
                <th className={tw.th}>Status</th><th className={tw.th}>{signInKnown ? 'Last sign-in' : 'Added'}</th>
                <th className={cx(tw.th, '!w-12')}><span className="absolute -left-[9999px]">Open</span></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className={cx(tw.td, '!text-ink-2')}>Loading users…</td></tr>
              ) : pageRows.length === 0 ? (
                <tr><td colSpan={7} className={cx(tw.td, '!text-ink-2')}>No users match.</td></tr>
              ) : pageRows.map((u) => {
                const sign = signIns[u.id];
                const lastText = signInKnown
                  ? (sign?.lastSignInAt ? when(sign.lastSignInAt) : sign?.invitedAt && !sign.confirmedAt ? 'Invited, not joined' : 'Never')
                  : when(u.createdAt);
                const to = `/admin/users/${encodeURIComponent(u.id)}`;
                return (
                  <tr key={u.id} onClick={() => navigate(to)} className="cursor-pointer"
                    onMouseEnter={(e) => { e.currentTarget.style.background = C.bg; }} onMouseLeave={(e) => { e.currentTarget.style.background = ''; }}>
                    <td className={tw.td}>
                      <Link to={to} onClick={(e) => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }}>
                        <span aria-hidden="true" className="w-8 h-8 rounded-full text-[#fff] grid place-items-center text-[11px] font-bold shrink-0" style={{ background: u.isActive ? avatarColor(u.email) : C.text3 }}>{initials(u)}</span>
                        <span className="flex flex-col min-w-0">
                          <span className="text-[13px] font-semibold text-ink">{u.fullName || '(no name)'}</span>
                          <span className="text-[11px] text-ink-2">{u.email}</span>
                        </span>
                      </Link>
                    </td>
                    <td className={tw.td}><span className="flex gap-1 flex-wrap">{heldRoles(u).map((r) => <Pill key={r} bg={ROLE_INFO[r].bg} fg={ROLE_INFO[r].fg}>{ROLE_INFO[r].label}</Pill>)}</span></td>
                    <td className={tw.td}>{projectsLabel(u)}</td>
                    <td className={cx(tw.td, '!text-ink-2')}>{teamLabel(u)}</td>
                    <td className={tw.td}><StatusDot active={u.isActive} /></td>
                    <td className={cx(tw.td, '!text-ink-2 !whitespace-nowrap')}>{lastText}</td>
                    <td className={cx(tw.td, '!text-right !text-ink-3 !whitespace-nowrap')}>
                      {canDeleteNew(u) && (
                        <button type="button" title="Delete (never signed in) to create again" aria-label={`Delete ${u.email}`}
                          onClick={(e) => { e.stopPropagation(); setDeleting(u); }}
                          className="mr-1.5 inline-grid place-items-center w-7 h-7 rounded-md border border-[#FCA5A5] bg-white text-[#B91C1C] cursor-pointer align-middle"><Trash2 size={14} /></button>
                      )}
                      <ChevronRight size={16} className="align-middle inline" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex justify-between items-center gap-2 py-2.5 px-3.5 text-[11px] text-ink-2">
          <span>{rows.length ? `Showing ${page * PAGE_SIZE + 1}–${Math.min(rows.length, (page + 1) * PAGE_SIZE)} of ${rows.length}` : ''}</span>
          {pages > 1 && (
            <span className="flex gap-1.5">
              <Btn small variant="outline" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0}>Previous</Btn>
              <Btn small variant="outline" onClick={() => setPage((p) => Math.min(pages - 1, p + 1))} disabled={page >= pages - 1}>Next</Btn>
            </span>
          )}
        </div>
      </section>

      {userId && <UserEditModal key={userId} userId={userId} onClose={() => navigate('/admin/users')} onChanged={() => void load()} />}
      {deleting && <ConfirmModal message={`Delete ${deleting.fullName || deleting.email} (${deleting.email})? They have never signed in. The account is removed, and you can create the user again.`}
        onConfirm={() => void removeUser(deleting)} onCancel={() => setDeleting(null)} />}
      {inviting && <InvitePanel teams={teams} leadTeam={isLead ? myTeam : ''} onClose={() => setInviting(false)} onDone={() => { setInviting(false); void load(); }} />}
    </div>
  );
}

function InvitePanel({ teams, leadTeam, onClose, onDone }: { teams: TeamsData | null; /** Team Lead inviting into their team ('' = Super Admin) */ leadTeam: string; onClose: () => void; onDone: () => void }) {
  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [role, setRole] = React.useState<HeldRole>('member');
  const [teamId, setTeamId] = React.useState(leadTeam);
  const [busy, setBusy] = React.useState(false);
  const roles: HeldRole[] = leadTeam ? ['member'] : ROLE_ORDER;
  // Employees of the team(s) I manage who have no account yet: pick one to fill the form.
  const employeesQ = useEmployees();
  const employees = (employeesQ.data || []).filter((e) => e.status === 'Active' && !e.hasUser && e.email && (!leadTeam || e.teamId === leadTeam));
  // "Employee": pick from the employee list (name and email come from there); "Other": type them.
  const [source, setSource] = React.useState<'employee' | 'other'>('employee');
  const fromList = source === 'employee' && employees.length > 0;
  const [employeeId, setEmployeeId] = React.useState('');
  const [find, setFind] = React.useState('');
  const pickEmployee = (id: string) => {
    setEmployeeId(id);
    const e = employees.find((x) => x.id === id);
    if (!e) return;
    setName(e.fullName); setEmail(e.email);
    if (!leadTeam) setTeamId(e.teamId);
  };
  const shown = employees.filter((e) => !find.trim() || `${e.fullName} ${e.thaiName} ${e.nickname} ${e.email} ${e.position}`.toLowerCase().includes(find.trim().toLowerCase()));

  const send = async () => {
    const clean = email.normalize('NFC').replace(/\p{Cf}/gu, '').trim().toLowerCase();
    if (fromList && !employeeId) { toast.error('Pick the employee'); return; }
    if (!name.trim() || !clean) { toast.error('Enter the name and email'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) { toast.error('Enter a valid email address'); return; }
    if (!teamId && (role === 'team_lead' || role === 'member')) { toast.error(role === 'team_lead' ? 'Pick the team they lead' : 'Pick their team'); return; }
    setBusy(true);
    try {
      await adminUsersApi.invite(clean, name.trim(), role, role === 'team_lead' ? teamId : undefined, teamId || undefined);
      toast.success(`Invitation sent to ${clean}`);
      void invalidateEmployees();
      onDone();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not send the invitation');
    } finally { setBusy(false); }
  };

  return (
    <FormModal title={leadTeam ? 'Add a team member' : 'Invite user'} subtitle="They get an email with a link to set their password." onClose={onClose} busy={busy}
      footer={<>
        <span className="ml-auto" />
        <Btn variant="ghost" onClick={onClose} disabled={busy}>Cancel</Btn>
        <Btn onClick={() => void send()} disabled={busy}>{busy ? 'Sending…' : 'Send invitation'}</Btn>
      </>}>
      <span role="radiogroup" aria-label="Who" className="inline-flex self-start border border-line rounded-lg overflow-hidden">
        {([['employee', `From Employees (${employees.length})`], ['other', 'Someone else']] as const).map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={source === v} onClick={() => { setSource(v); setEmployeeId(''); setName(''); setEmail(''); }}
            className="h-8 py-0 px-3.5 border-0 cursor-pointer text-[13px] font-semibold font-sans" style={{ background: source === v ? C.primary : C.white, color: source === v ? '#fff' : C.text2 }}>{l}</button>
        ))}
      </span>
      {source === 'employee' && (employeesQ.isLoading ? <span className={tw.hint}>Loading employees…</span>
        : employees.length === 0 ? <span className="text-[13px] text-ink-2">Every active employee of {leadTeam ? 'your team' : 'your teams'} already has an account. Add people in Employees, or choose "Someone else".</span>
        : (
          <div className="flex flex-col gap-2">
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search name, nickname, email, position" className={tw.input} aria-label="Search employees" autoFocus />
            <div role="listbox" aria-label="Employees" className="max-h-[230px] overflow-y-auto border border-line rounded-lg">
              {shown.length === 0 && <div className="py-2.5 px-3 text-[13px] text-ink-2">No employee matches.</div>}
              {shown.map((e) => {
                const on = e.id === employeeId;
                return (
                  <button key={e.id} type="button" role="option" aria-selected={on} onClick={() => pickEmployee(e.id)}
                    className="w-full flex items-center gap-2.5 py-2 px-3 border-0 border-b border-b-line last:border-b-0 text-left cursor-pointer font-sans" style={{ background: on ? C.primaryBg : C.white }}>
                    <input type="radio" readOnly checked={on} tabIndex={-1} className="accent-brand" aria-hidden="true" />
                    <span className="flex flex-col min-w-0">
                      <span className="text-[13px] font-semibold text-ink">{e.fullName}{e.nickname ? <span className="font-normal text-ink-2"> ({e.nickname})</span> : null}</span>
                      <span className="text-[11px] text-ink-2 truncate">{e.email}{e.position ? ` · ${e.position}` : ''}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      {source === 'other' && <>
        <label className={tw.fieldLabel}>Full name<input value={name} onChange={(e) => setName(e.target.value)} className={tw.input} autoFocus /></label>
        <label className={tw.fieldLabel}>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={tw.input} /></label>
      </>}
      <span className={tw.hint}>{leadTeam ? 'They join your team as Staff. Assign them to projects in each project\'s Members page; they see only those projects.' : 'Other roles can also be given later in the user\'s page.'}</span>
      <fieldset className="border-0 p-0 m-0 flex flex-col gap-2">
        <legend className="text-[13px] font-semibold text-ink mb-1.5">Role</legend>
        {roles.map((r) => (
          <label key={r} className="flex gap-2.5 items-start py-2.5 px-3 rounded-[10px] cursor-pointer" style={{ border: role === r ? `2px solid ${C.primary}` : `1px solid ${C.border}`, background: role === r ? C.primaryBg : C.white }}>
            <input type="radio" name="invite-role" checked={role === r} onChange={() => setRole(r)} className="mt-[3px] accent-brand" />
            <span><span className="text-[13px] font-bold text-ink">{ROLE_INFO[r].label}</span><br /><span className="text-[11px] text-ink-2">{ROLE_INFO[r].description}</span></span>
          </label>
        ))}
        {!leadTeam && role !== 'admin' && role !== 'sponsor' && (
          <select value={teamId} onChange={(e) => setTeamId(e.target.value)} className={tw.input} aria-label="Team">
            <option value="">{role === 'team_lead' ? 'Pick the team they lead' : 'Pick their team'}</option>
            {(teams?.teams || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        )}
      </fieldset>
    </FormModal>
  );
}
