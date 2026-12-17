import React, { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, RefreshCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import { useStore } from '../../store';
import { members as membersData, useProjectMembers } from '../../queries/projectData';
import { StatStrip, Card, Btn, Badge, Avatar, ConfirmModal, C, TH, TD } from '../Common';
import { roleColor } from '../../utils';
import { ResourceAvatar } from '../Common/Resource';
import { memberCode } from '../../utils/resource';
import type { Member } from '../../types';
import { PROJECT_ROLE_LABEL, clearProjectsAccess } from '../../services/access';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import { useAuth } from '../../contexts/AuthContext';
import { adminUsersApi } from '../../services/adminUsers';
import { supabase } from '../../services/supabase';
import { useEmployees } from '../../queries';

import MemberModal, { formatPhoneNumber } from './MemberModal';
export { ROLES } from './MemberModal';

interface Props {
  projectId: string;
  extraActions?: React.ReactNode;
}


export default function MembersTab({ projectId, extraActions }: Props) {
  const members = useProjectMembers(projectId);
  const { create: createMember, update: updateMember, remove: deleteMember } = membersData.useMutations(projectId);
  // The PM of the project, the team's lead and Super Admins manage the member list (database rule "members" write).
  const canEdit = useRolePermissions().getScreenAccess('members') === 'full';
  const { profile: me } = useAuth();
  // Team Leads and Super Admins (acting) can send a sign-in invitation to staff who have no account yet.
  const canInvite = me?.role === 'admin' || me?.role === 'team_lead';
  // The project's team employees (the database returns rows only to that team's managers).
  const employees = useEmployees(canEdit);
  const projectTeam = useStore((s) => s.activeProject?.teamId) || '';
  const teamEmployees = (employees.data || []).filter((e) => !projectTeam || e.teamId === projectTeam);
  const [people, setPeople] = useState<{ email: string; name: string; active: boolean }[]>([]);
  const loadPeople = React.useCallback(async () => {
    const { data } = await supabase.from('profiles').select('email,full_name,is_active,role');
    setPeople(((data || []) as { email: string; full_name: string; is_active: boolean; role: string }[])
      .filter((p) => p.role !== 'client').map((p) => ({ email: String(p.email || '').toLowerCase(), name: p.full_name || '', active: p.is_active !== false })));
  }, []);
  React.useEffect(() => { void loadPeople(); }, [loadPeople]);
  const accountOf = (email: string) => people.find((p) => p.email === String(email || '').trim().toLowerCase());
  const invite = async (mb: Member) => {
    try {
      await adminUsersApi.invite(mb.email.trim().toLowerCase(), mb.name, 'member', undefined, useStore.getState().activeProject?.teamId || undefined);
      toast.success(`Invitation sent to ${mb.email}`);
      await loadPeople();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not send the invitation'); }
  };
  const [filter, setFilter]     = useState<'all' | 'internal' | 'client'>('all');
  const [modal, setModal]       = useState<Partial<Member> | null>(null);
  const [deleting, setDeleting] = useState<Member | null>(null);
  const [syncing, setSyncing]   = useState(false);
  const [windowWidth, setWindowWidth] = useState<number>(typeof window !== 'undefined' ? window.innerWidth : 1024);
  const isMobile = windowWidth < 768;

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const typeOrder: Record<string, number> = { internal: 0, client: 1 };
  const roleOrder: Record<string, number> = {
    'Project Sponsor': 0,
    'Project Advisor': 1,
    'Project Manager': 2,
    'Project Leader': 3,
    'Project Coordinate': 4,
    'Project Consultant': 5,
    'Development': 6,
    'HRD User': 7,
    'HRM User': 8,
    'Key User': 9,
    'IT Support': 10,
  };

  const sortMembers = (a: Member, b: Member) => {
    const ta = typeOrder[a.type] ?? 99;
    const tb = typeOrder[b.type] ?? 99;
    if (ta !== tb) return ta - tb;
    const ra = roleOrder[a.role || ''] ?? 99;
    const rb = roleOrder[b.role || ''] ?? 99;
    if (ra !== rb) return ra - rb;
    return String(a.name || '').localeCompare(String(b.name || ''));
  };

  const shownUnsorted = filter === 'all' ? members : members.filter(m => m.type === filter);
  const shown = [...shownUnsorted].sort(sortMembers);
  const internal = members.filter(m => m.type === 'internal').sort(sortMembers);
  const client   = members.filter(m => m.type === 'client').sort(sortMembers);

  const authHeaders = async (): Promise<Record<string, string>> => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token
      ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
      : { 'Content-Type': 'application/json' };
  };

  const syncMemberEmail = async (email: string) => {
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized) return;
    try {
      const response = await fetch('/api/link-member', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ email: normalized }),
      });
      if (!response.ok) {
        const body = await response.text();
        console.warn('link-member failed', response.status, body);
      }
    } catch (e) {
      console.warn('link-member failed', e);
    }
  };

  const handleSave = async (form: Partial<Member>) => {
    try {
      const normalizedTel = formatPhoneNumber(form.tel);
      const normalizedForm: Partial<Member> = {
        ...form,
        tel: normalizedTel,
        ext: form.ext?.trim() || '',
        projectId,
      };
      if (form.id) {
        await updateMember(form.id, normalizedForm);
        toast.success('Member updated');
      } else {
        await createMember(normalizedForm);
        toast.success('Member added');
        if (form.email) await syncMemberEmail(form.email);
      }
      clearProjectsAccess();   // a changed role in the project changes what people may do
      setModal(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      toast.error(/signature/i.test(msg) ? 'Run the migration 2026-12-01-member-signature.sql to save signatures.' : 'Failed to save');
    }
  };

  const handleSyncProjectMembers = async () => {
    if (!projectId) return;
    setSyncing(true);
    try {
      const response = await fetch('/api/sync-project-members', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ projectId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Sync failed');
      toast.success(`Sync completed: ${result.insertedCount || 0} added, ${result.deletedCount || 0} removed`);
      await membersData.fetch(projectId, true);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Failed to sync';
      toast.error(message);
    } finally {
      setSyncing(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try { await deleteMember(deleting.id); toast.success('Removed'); }
    catch { toast.error('Failed to delete'); }
    setDeleting(null);
  };

  return (
    <div className="p-6">
      <StatStrip items={[
        { label: 'Internal Team',  value: internal.length, color: C.primary, icon: '👥' },
        { label: 'Client Members', value: client.length,   color: C.amber,   icon: '🏢' },
      ]} />

      <div className="flex items-center justify-between mb-4">
        <div className="flex gap-1.5">
          {(['all', 'internal', 'client'] as const).map(v => (
            <button key={v} onClick={() => setFilter(v)}
              className="font-sans text-[13px] font-semibold py-1.5 px-4 rounded-[20px] cursor-pointer" style={{ border: `1.5px solid ${filter === v ? C.primary : C.border}`, background: filter === v ? C.primaryBg : C.white, color: filter === v ? C.primary : C.text2 }}>
              {v.charAt(0).toUpperCase() + v.slice(1)} ({v === 'all' ? members.length : v === 'internal' ? internal.length : client.length})
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          {extraActions}
          <Btn variant="outline" small disabled={syncing} onClick={handleSyncProjectMembers}>
            <RefreshCcw size={14} /> Sync Members
          </Btn>
          {canEdit && <Btn onClick={() => setModal({})} small><Plus size={14} /> Add Member</Btn>}
        </div>
      </div>

      <Card>
        {isMobile ? (
          <div className="grid gap-2.5">
            {shown.map((mb) => {
              const role = mb.role || '—';
              return (
                <Card key={mb.id} style={{ padding: 10, borderRadius: 12, border: `1px solid ${C.border}`, boxShadow: 'rgba(0,0,0,0.06) 0px 1px 3px' }}>
                  <div className="flex justify-between gap-2.5 flex-wrap items-center">
                    <div className="flex items-center gap-2.5 min-w-0 flex-[1_1_120px]">
                      <Avatar name={mb.name} size={30} />
                      <div className="min-w-0">
                        <div className="text-[13px] font-bold text-ink overflow-hidden text-ellipsis whitespace-nowrap">{mb.name}</div>
                        {mb.thaiName ? <div className="text-[11px] text-ink-3 mt-0.5 overflow-hidden text-ellipsis whitespace-nowrap">{mb.thaiName}</div> : null}
                        <div className="text-[11px] text-ink-2 overflow-hidden text-ellipsis whitespace-nowrap">{mb.email}</div>
                      </div>
                    </div>
                    <div className="text-right min-w-[90px]">
                      <div className="text-[11px] text-ink-2">Type</div>
                      <Badge bg={mb.type === 'internal' ? C.primaryBg : C.amberBg} color={mb.type === 'internal' ? C.primary : C.amber}>{mb.type === 'internal' ? 'Internal' : 'Client'}</Badge>
                    </div>
                  </div>
                  <div className="grid gap-1.5 mt-2.5 text-[11px] text-ink-2">
                    <div><strong className="text-ink font-semibold">Role:</strong> <span style={{ color: roleColor(role) }}>{role}</span>{mb.type === 'internal' && mb.projectRole ? ` · Access: ${PROJECT_ROLE_LABEL[mb.projectRole]}` : ''}</div>
                    <div><strong className="text-ink font-semibold">Position:</strong> {mb.position || '—'}</div>
                    <div><strong className="text-ink font-semibold">Tel:</strong> {mb.tel || '—'}</div>
                    <div><strong className="text-ink font-semibold">Ext:</strong> {mb.ext || '—'}</div>
                    <div><strong className="text-ink font-semibold">Notes:</strong> {mb.notes || '—'}</div>
                  </div>
                  <div className="flex gap-2 justify-end mt-2.5">
                    {canEdit && <><button onClick={() => setModal(mb)} className="bg-brand-light border-0 rounded-lg py-1.5 px-2.5 text-[11px] text-brand cursor-pointer font-semibold"><Pencil size={14} /></button>
                    <button onClick={() => setDeleting(mb)} className="bg-red-100 border-0 rounded-lg py-1.5 px-2.5 text-[11px] text-red-500 cursor-pointer font-semibold"><Trash2 size={14} /></button></>}
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <table className="w-full" style={{ borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <colgroup>
              <col className="w-[24%]" /><col className="w-[18%]" /><col className="w-[16%]" /><col className="w-[22%]" />
              <col className="w-[86px]" /><col /><col style={{ width: canEdit ? 84 : 0 }} />
            </colgroup>
            <thead>
              <tr className="bg-page">
                {['Member', 'Role', 'Access', 'Contact', 'Type', 'Notes', ''].map((h, k) => (
                  <th key={k} style={TH}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((mb, i) => {
                const line1: React.CSSProperties = { fontSize: 13, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
                const line2: React.CSSProperties = { fontSize: 11, color: C.text3, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
                const noAccount = mb.type === 'internal' && !!mb.email && !accountOf(mb.email);
                const sub = [mb.thaiName, mb.nickname ? `“${mb.nickname}”` : ''].filter(Boolean).join(' · ');
                const contact2 = [mb.tel, mb.ext ? `ext ${mb.ext}` : ''].filter(Boolean).join(' · ');
                return (
                <tr key={mb.id} style={{ background: i % 2 === 0 ? C.white : C.bg }}
                  onMouseEnter={e => e.currentTarget.style.background = C.primaryBg}
                  onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? C.white : C.bg}>
                  {/* Member: name / Thai name · nickname */}
                  <td style={TD}>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ResourceAvatar item={{ kind: 'person', token: memberCode(mb), code: memberCode(mb), member: mb }} size={30} ring={false} />
                      <div className="min-w-0">
                        <div className="font-semibold" style={{ ...line1 }} title={mb.name}>{mb.name} <span className="ml-1 text-[11px] font-bold text-ink-3" title="Resource code (used in the task plan)">{memberCode(mb)}</span></div>
                        <div style={line2} title={sub}>{sub || '\u00a0'}</div>
                      </div>
                    </div>
                  </td>
                  {/* Role: position in the project / job title */}
                  <td style={TD}>
                    <div className="font-semibold" style={{ ...line1, color: roleColor(mb.role || '') }} title={mb.role}>
                      <span aria-hidden="true" className="inline-block w-[7px] h-[7px] rounded-full mr-1.5 align-middle" style={{ background: roleColor(mb.role || '') }} />
                      {mb.role || '—'}
                    </div>
                    <div style={line2} title={mb.position}>{mb.position || '\u00a0'}</div>
                  </td>
                  {/* Access in the system (internal staff only) */}
                  <td style={TD}>
                    {mb.type === 'internal' && mb.projectRole ? (
                      <>
                        <div className="font-semibold text-brand" style={{ ...line1 }}>{PROJECT_ROLE_LABEL[mb.projectRole]}</div>
                        {noAccount ? (
                          <div className="text-[#B45309]" style={{ ...line2 }}>
                            No account{canInvite && <> · <button type="button" onClick={() => void invite(mb)} className="border-0 bg-transparent text-brand text-[11px] font-bold cursor-pointer p-0 [font-family:inherit]">Invite</button></>}
                          </div>
                        ) : <div style={line2}>{accessExtras(mb) || '\u00a0'}</div>}
                      </>
                    ) : <span className="text-[12px] text-ink-3">—</span>}
                  </td>
                  {/* Contact: email / tel · ext */}
                  <td style={TD}>
                    <div className="text-blue-500" style={{ ...line1 }} title={mb.email}>{mb.email || '—'}</div>
                    <div style={line2}>{contact2 || '\u00a0'}</div>
                  </td>
                  <td style={TD}>
                    <Badge bg={mb.type === 'internal' ? C.primaryBg : C.amberBg} color={mb.type === 'internal' ? C.primary : C.amber}>
                      {mb.type === 'internal' ? 'Internal' : 'Client'}
                    </Badge>
                  </td>
                  <td style={TD}>
                    <div title={mb.notes} className="text-[12px] overflow-hidden leading-[1.4]" style={{ color: mb.notes ? C.text2 : C.text3, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{mb.notes || '—'}</div>
                  </td>
                  <td style={{ ...TD, padding: canEdit ? TD.padding : 0 }}>
                    {canEdit && (
                      <div className="flex gap-1 justify-end">
                        <button onClick={() => setModal(mb)} title="Edit" aria-label={`Edit ${mb.name}`} className="inline-grid place-items-center bg-brand-light border-0 rounded-lg w-[30px] h-[30px] text-brand cursor-pointer"><Pencil size={14} /></button>
                        <button onClick={() => setDeleting(mb)} title="Remove" aria-label={`Remove ${mb.name}`} className="inline-grid place-items-center bg-red-100 border-0 rounded-lg w-[30px] h-[30px] text-red-500 cursor-pointer"><Trash2 size={14} /></button>
                      </div>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {shown.length === 0 && <div className="p-10 text-center text-ink-3">No members yet.</div>}
      </Card>

      {modal !== null && <MemberModal data={modal} people={people} employees={teamEmployees} onClose={() => setModal(null)} onSave={handleSave} />}
      {deleting && <ConfirmModal message={`Remove ${deleting.name}?`} onConfirm={handleDelete} onCancel={() => setDeleting(null)} />}
    </div>
  );
}

/** "Views budget · Edits effort" beyond what the role in the project gives. */
function accessExtras(m: Member): string {
  return [m.canViewBudget && m.projectRole !== 'pm' && m.projectRole !== 'advisor' ? 'Views budget' : '', m.canEditEffort && m.projectRole !== 'pm' ? 'Edits effort' : '']
    .filter(Boolean).join(' · ');
}
