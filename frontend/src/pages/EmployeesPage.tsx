import React from 'react';
import toast from 'react-hot-toast';
import { Pencil, Plus, RefreshCw, UserPlus } from 'lucide-react';
import { Btn, C } from '../components/Common';
import { AdminHeader, FormModal, Pill, SearchBox, StatusDot, tw } from '../components/Admin/AdminUi';
import { formatPhoneNumber } from '../components/Members/MemberModal';
import { employeeApi } from '../services/api';
import { adminUsersApi } from '../services/adminUsers';
import { fetchTeams, invalidateEmployees, useEmployeeTeams, useEmployees } from '../queries';
import { useAuth } from '../contexts/AuthContext';
import { cx } from '../utils/cx';
import type { Employee } from '../types';
import type { TeamsData } from '../services/teams';

/**
 * /team/employees — the team's employee list: the source for internal project Members and for user accounts.
 * Seen only by the team's managers (Super Admin, Team Lead, PMs of the team's projects); the database enforces it.
 * Editing a person here updates the project Members linked to them.
 */
export default function EmployeesPage() {
  const { profile } = useAuth();
  const list = useEmployees();
  const myTeams = useEmployeeTeams();
  const [teams, setTeams] = React.useState<TeamsData | null>(null);
  const [search, setSearch] = React.useState('');
  const [status, setStatus] = React.useState<'Active' | 'Inactive' | 'all'>('Active');
  const [editing, setEditing] = React.useState<Partial<Employee> | null>(null);
  const [inviting, setInviting] = React.useState('');
  React.useEffect(() => { void fetchTeams().then(setTeams).catch(() => setTeams(null)); }, []);

  // Only Super Admin and Team Lead can create sign-in accounts (the invite API allows them only).
  const canInvite = profile?.role === 'admin' || profile?.role === 'team_lead';
  const teamIds = myTeams.data || [];
  const teamName = (id: string) => teams?.teams.find((t) => t.id === id)?.name || '…';
  const all = list.data || [];
  const q = search.trim().toLowerCase();
  const rows = all
    .filter((e) => status === 'all' || e.status === status)
    .filter((e) => !q || `${e.fullName} ${e.thaiName} ${e.nickname} ${e.email} ${e.position}`.toLowerCase().includes(q));
  const count = (s: Employee['status']) => all.filter((e) => e.status === s).length;

  const invite = async (e: Employee) => {
    if (!e.email) { toast.error('Add the email first'); return; }
    setInviting(e.id);
    try {
      await adminUsersApi.invite(e.email, e.fullName, 'member', undefined, e.teamId);
      toast.success(`Invitation sent to ${e.email}`);
      void invalidateEmployees();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send the invitation');
    } finally { setInviting(''); }
  };

  if (myTeams.isSuccess && !teamIds.length) {
    return <div className="p-8 font-sans text-[13px] text-ink-2">The employee list is for Team Leads and the PMs of the team's projects.</div>;
  }
  return (
    <div className="h-full overflow-y-auto py-6 px-8 box-border flex flex-col gap-4 font-sans [&>*]:shrink-0">
      <AdminHeader
        title={teamIds.length === 1 ? `Employees · ${teamName(teamIds[0])}` : 'Employees'}
        description="Your team's people. Pick them when adding Members to a project or creating a user; changes here update their Members in every project."
        actions={<>
          <Btn variant="ghost" onClick={() => void list.refetch()} disabled={list.isFetching} title="Refresh"><RefreshCw size={14} /></Btn>
          <Btn onClick={() => setEditing({ teamId: teamIds[0] || '', status: 'Active' })} disabled={!teamIds.length}><Plus size={14} className="mr-1.5" />Add employee</Btn>
        </>}
      />

      <section data-card="" className={cx(tw.panel, '!overflow-hidden')}>
        <div className="flex flex-wrap gap-2.5 py-3 px-3.5 border-b border-b-line items-center">
          <SearchBox value={search} onChange={setSearch} placeholder="Search name, Thai name, nickname, email or position" />
          <label className="text-[13px] text-ink-2 flex items-center gap-1.5">Status
            <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}
              className="h-[34px] border border-line rounded-lg py-0 px-2 font-sans text-[13px] bg-white text-ink">
              <option value="Active">Active ({count('Active')})</option>
              <option value="Inactive">Inactive ({count('Inactive')})</option>
              <option value="all">All ({all.length})</option>
            </select>
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px]" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th className={tw.th}>Name</th><th className={tw.th}>Nickname</th><th className={tw.th}>Email</th><th className={tw.th}>Tel</th>
                <th className={tw.th}>Position</th>{teamIds.length > 1 && <th className={tw.th}>Team</th>}<th className={tw.th}>Status</th>
                <th className={tw.th}>User account</th><th className={cx(tw.th, '!w-12')}><span className="absolute -left-[9999px]">Edit</span></th>
              </tr>
            </thead>
            <tbody>
              {list.isLoading ? (
                <tr><td colSpan={9} className={cx(tw.td, '!text-ink-2')}>Loading employees…</td></tr>
              ) : list.error ? (
                <tr><td colSpan={9} className={cx(tw.td, '!text-red-600')}>{list.error instanceof Error ? list.error.message : 'Could not load'}</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={9} className={cx(tw.td, '!text-ink-2')}>{all.length ? 'No employees match.' : 'No employees yet. Add the first one.'}</td></tr>
              ) : rows.map((e) => (
                <tr key={e.id} onClick={() => setEditing(e)} className="cursor-pointer"
                  onMouseEnter={(ev) => { ev.currentTarget.style.background = C.bg; }} onMouseLeave={(ev) => { ev.currentTarget.style.background = ''; }}>
                  <td className={tw.td} style={{ color: e.status === 'Active' ? C.text : C.text3 }}>
                    <div className="font-semibold">{e.fullName}</div>
                    {e.thaiName && <div className="text-[11px] text-ink-2">{e.thaiName}</div>}
                  </td>
                  <td className={tw.td}>{e.nickname || '—'}</td>
                  <td className={cx(tw.td, '!text-ink-2')}>{e.email || '—'}</td>
                  <td className={cx(tw.td, '!whitespace-nowrap')}>{e.tel || '—'}</td>
                  <td className={tw.td}>{e.position || '—'}</td>
                  {teamIds.length > 1 && <td className={cx(tw.td, '!text-ink-2')}>{teamName(e.teamId)}</td>}
                  <td className={tw.td}><StatusDot active={e.status === 'Active'} /></td>
                  <td className={tw.td} onClick={(ev) => ev.stopPropagation()}>
                    {e.hasUser ? <Pill bg="#DCFCE7" fg="#166534">Has account</Pill>
                      : canInvite && e.status === 'Active' && e.email
                        ? <Btn small variant="outline" onClick={() => void invite(e)} disabled={inviting === e.id}><UserPlus size={13} className="mr-1" />{inviting === e.id ? 'Sending…' : 'Create user'}</Btn>
                        : <span className="text-[12px] text-ink-3">No account</span>}
                  </td>
                  <td className={cx(tw.td, '!text-right !text-ink-3')}><Pencil size={14} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="py-2.5 px-3.5 text-[11px] text-ink-2">{rows.length ? `${rows.length} of ${all.length} employees` : ''}</div>
      </section>

      {editing && <EmployeeModal data={editing} teamIds={teamIds} teamName={teamName} onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); void invalidateEmployees(); }} />}
    </div>
  );
}

function EmployeeModal({ data, teamIds, teamName, onClose, onSaved }: {
  data: Partial<Employee>; teamIds: string[]; teamName: (id: string) => string; onClose: () => void; onSaved: () => void;
}) {
  const [f, setF] = React.useState<Partial<Employee>>({ fullName: '', thaiName: '', nickname: '', email: '', tel: '', position: '', status: 'Active', ...data });
  const [busy, setBusy] = React.useState(false);
  const up = <K extends keyof Employee>(k: K, v: Employee[K]) => setF((p) => ({ ...p, [k]: v }));
  const save = async () => {
    const email = String(f.email || '').trim().toLowerCase();
    if (!String(f.fullName || '').trim()) { toast.error('Enter the full name'); return; }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast.error('Enter a valid email address'); return; }
    if (!f.teamId) { toast.error('Pick the team'); return; }
    setBusy(true);
    try {
      const body = { teamId: f.teamId, fullName: String(f.fullName).trim(), thaiName: f.thaiName || '', nickname: f.nickname || '', email, tel: f.tel || '', position: f.position || '', status: f.status || 'Active' } as Partial<Employee>;
      if (f.id) await employeeApi.update(f.id, body); else await employeeApi.create(body);
      toast.success(f.id ? 'Employee saved; their project Members were updated' : 'Employee added');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save');
    } finally { setBusy(false); }
  };
  return (
    <FormModal title={f.id ? 'Edit employee' : 'Add employee'} subtitle={f.id ? 'Changes (names, nickname, email, tel, position) also update this person in the Members of every project.' : 'Then pick them in a project\'s Members, or create their user account.'}
      onClose={onClose} busy={busy}
      footer={<>
        <span className="ml-auto" />
        <Btn variant="ghost" onClick={onClose} disabled={busy}>Cancel</Btn>
        <Btn onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn>
      </>}>
      <div className="grid grid-cols-2 gap-3">
        <label className={tw.fieldLabel}>Full name (English)<input value={f.fullName || ''} onChange={(e) => up('fullName', e.target.value)} className={tw.input} autoFocus placeholder="e.g. Pongsapat Suwankhlai" /></label>
        <label className={tw.fieldLabel}>Thai name<input value={f.thaiName || ''} onChange={(e) => up('thaiName', e.target.value)} className={tw.input} placeholder="ชื่อ นามสกุล (ไทย)" /></label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className={tw.fieldLabel}>Nickname<input value={f.nickname || ''} onChange={(e) => up('nickname', e.target.value)} className={tw.input} /></label>
        <label className={tw.fieldLabel}>Tel<input type="tel" value={f.tel || ''} onChange={(e) => up('tel', formatPhoneNumber(e.target.value))} className={tw.input} placeholder="08x-xxx-xxxx" /></label>
      </div>
      <label className={tw.fieldLabel}>Email<input type="email" value={f.email || ''} onChange={(e) => up('email', e.target.value)} className={tw.input} placeholder="name@humanica.com" />
        <span className={tw.hint}>Used to create their user account and to recognise them in projects.</span>
      </label>
      <label className={tw.fieldLabel}>Position (in the company)<input value={f.position || ''} onChange={(e) => up('position', e.target.value)} className={tw.input} placeholder="e.g. Senior Consultant" /></label>
      <div className="grid grid-cols-2 gap-3">
        {teamIds.length > 1 ? (
          <label className={tw.fieldLabel}>Team
            <select value={f.teamId || ''} onChange={(e) => up('teamId', e.target.value)} className={tw.input}>
              <option value="">Pick the team</option>
              {teamIds.map((id) => <option key={id} value={id}>{teamName(id)}</option>)}
            </select>
          </label>
        ) : <div className={tw.fieldLabel}>Team<span className="h-[38px] flex items-center text-[13px] font-normal text-ink-2">{f.teamId ? teamName(f.teamId) : '—'}</span></div>}
        <label className={tw.fieldLabel}>Status
          <select value={f.status || 'Active'} onChange={(e) => up('status', e.target.value as Employee['status'])} className={tw.input}>
            <option value="Active">Active</option><option value="Inactive">Inactive</option>
          </select>
        </label>
      </div>
    </FormModal>
  );
}
