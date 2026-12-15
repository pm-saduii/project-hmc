import React, { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, RefreshCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import { useStore } from '../../store';
import { members as membersData, useProjectMembers } from '../../queries/projectData';
import { StatStrip, Card, Btn, Badge, Avatar, Modal, Input, Select, Textarea, ConfirmModal, C, TH, TD } from '../Common';
import { roleColor } from '../../utils';
import { imageFileToPng, imageFileToSquareJpeg } from '../../utils/imagePng';
import { ResourceAvatar } from '../Common/Resource';
import { memberCode } from '../../utils/resource';
import type { Member, ProjectRole } from '../../types';
import { PROJECT_ROLE_LABEL, clearProjectsAccess } from '../../services/access';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import { useAuth } from '../../contexts/AuthContext';
import { adminUsersApi } from '../../services/adminUsers';
import { supabase } from '../../services/supabase';

export const ROLES = [
  'Project Sponsor', 'Project Advisor', 'Project Manager', 'Project Leader',
  'Project Coordinate', 'Project Consultant', 'Development',
  'HRD User', 'HRM User', 'Key User', 'IT Support',
];

interface Props {
  projectId: string;
  extraActions?: React.ReactNode;
}

const formatPhoneNumber = (value?: string) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const hasPlus = raw.startsWith('+');
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return '';

  const formatGroups = (nums: string) => {
    if (nums.length <= 4) return nums;
    if (nums.length <= 7) return `${nums.slice(0, nums.length - 4)}-${nums.slice(-4)}`;
    const last4 = nums.slice(-4);
    const middle = nums.slice(-7, -4);
    const prefix = nums.slice(0, nums.length - 7);
    return `${prefix}-${middle}-${last4}`;
  };

  if (hasPlus) {
    return `+${formatGroups(digits)}`;
  }

  if (digits.startsWith('0') && digits.length === 9) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
  }

  if (digits.startsWith('0') && digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }

  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }

  return formatGroups(digits);
};

export default function MembersTab({ projectId, extraActions }: Props) {
  const members = useProjectMembers(projectId);
  const { create: createMember, update: updateMember, remove: deleteMember } = membersData.useMutations(projectId);
  // The PM of the project, the team's lead and Super Admins manage the member list (database rule "members" write).
  const canEdit = useRolePermissions().getScreenAccess('members') === 'full';
  const { profile: me } = useAuth();
  // Team Leads and Super Admins (acting) can send a sign-in invitation to staff who have no account yet.
  const canInvite = me?.role === 'admin' || me?.role === 'team_lead';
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

      {modal !== null && <MemberModal data={modal} people={people} onClose={() => setModal(null)} onSave={handleSave} />}
      {deleting && <ConfirmModal message={`Remove ${deleting.name}?`} onConfirm={handleDelete} onCancel={() => setDeleting(null)} />}
    </div>
  );
}

/** "Views budget · Edits effort" beyond what the role in the project gives. */
function accessExtras(m: Member): string {
  return [m.canViewBudget && m.projectRole !== 'pm' && m.projectRole !== 'advisor' ? 'Views budget' : '', m.canEditEffort && m.projectRole !== 'pm' ? 'Edits effort' : '']
    .filter(Boolean).join(' · ');
}


const ACCESS_FROM_POSITION: Record<string, ProjectRole> = { 'Project Manager': 'pm', 'Project Advisor': 'advisor', 'Project Leader': 'lead' };

/** A labelled field of the member dialog (module level so inputs keep focus while typing). */
function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 min-w-0">
      <span className="text-[11px] font-semibold text-ink-2 uppercase tracking-[0.05em]">{label}{required && <span className="text-red-500 ml-0.5">*</span>}</span>
      {children}
    </label>
  );
}

function MemberModal({ data, people, onClose, onSave }: { data: Partial<Member>; people: { email: string; name: string; active: boolean }[]; onClose: () => void; onSave: (f: Partial<Member>) => void }) {
  const [form, setForm] = useState<Partial<Member>>({ name: '', thaiName: '', nickname: '', role: '', position: '', email: '', tel: '', ext: '', type: 'internal', notes: '', ...data });
  const up = (k: string, v: string) => setForm(p => ({ ...p, [k]: v }));
  const isPm = /project manager/i.test(form.role ?? '') && form.type !== 'client';
  const pickSignature = async (file?: File | null) => {
    if (!file) return;
    try { up('signature', await imageFileToPng(file, 600, 200)); } catch { toast.error('That image could not be read'); }
  };
  const pickPhoto = async (file?: File | null) => {
    if (!file) return;
    try { up('photo', await imageFileToSquareJpeg(file, 160)); } catch { toast.error('That image could not be read'); }
  };
  const internal = form.type !== 'client';
  const section: React.CSSProperties = { border: `1px solid ${C.border}`, borderRadius: 12, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 };
  const head: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: C.text };
  const row2: React.CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 };
  return (
    <Modal title={form.id ? 'Edit Member' : 'Add Member'} onClose={onClose} width={960}>
      <div className="grid grid-cols-[repeat(auto-fit,_minmax(360px,_1fr))] gap-4 items-start">
        {/* Left: who */}
        <div style={section}>
          <div className="flex justify-between items-center gap-2.5">
            <span style={head}>Person</span>
            <span role="radiogroup" aria-label="Type" className="inline-flex border border-line rounded-lg overflow-hidden">
              {([['internal', 'Internal team'], ['client', 'Client']] as const).map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={form.type === v} onClick={() => up('type', v)}
                  className="h-7 py-0 px-3 border-0 cursor-pointer text-[12px] font-semibold font-sans" style={{ background: form.type === v ? C.primary : C.white, color: form.type === v ? '#fff' : C.text2 }}>{l}</button>
              ))}
            </span>
          </div>
          <div className="flex items-center gap-3">
            {form.photo
              ? <img src={form.photo} alt="Photo" className="w-14 h-14 rounded-full object-cover border border-line" />
              : <span className="w-14 h-14 rounded-full grid place-items-center text-white text-[17px] font-semibold" style={{ background: internal ? C.primary : '#B5650F' }}>{form.code || memberCode({ code: '', name: form.name || '' }) || '?'}</span>}
            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex items-center gap-3">
                <span className="text-[13px] text-brand font-semibold cursor-pointer relative">
                  {form.photo ? 'Change photo' : 'Upload photo'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Photo" className="absolute inset-0 opacity-[0] cursor-pointer" onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
                </span>
                {form.photo && <button type="button" onClick={() => up('photo', '')} className="border-0 bg-transparent text-ink-2 text-[13px] cursor-pointer p-0">Remove</button>}
              </div>
              <span className="text-[11px] text-ink-3">Resource code: <b className="text-ink-2">{form.code || 'set when saved'}</b> — from the English first + last name; shown in the task plan instead of the photo when there is none.</span>
            </div>
          </div>
          {!form.id && internal && people.length > 0 && (
            <Field label="Pick a person (people who can sign in)">
              <Select value="" onChange={(v) => { const p = people.find((x) => x.email === v); if (p) setForm((f) => ({ ...f, email: p.email, name: f.name || p.name })); }}
                options={[{ value: '', label: 'Choose… or type the details below' }, ...people.filter((p) => p.active).sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email))
                  .map((p) => ({ value: p.email, label: `${p.name || p.email} · ${p.email}` }))]} />
            </Field>
          )}
          <div style={row2}>
            <Field label="Full name" required><Input autoFocus value={form.name ?? ''} onChange={v => up('name', v)} placeholder="e.g. John Smith" /></Field>
            <Field label="Thai name"><Input value={form.thaiName ?? ''} onChange={v => up('thaiName', v)} placeholder="Thai name" /></Field>
          </div>
          <div style={row2}>
            <Field label="Nickname"><Input value={form.nickname ?? ''} onChange={v => up('nickname', v)} placeholder="e.g. John" /></Field>
            <Field label="Email"><Input type="email" value={form.email ?? ''} onChange={v => up('email', v)} placeholder="email@example.com" /></Field>
          </div>
          <div className="grid grid-cols-[2fr_1fr] gap-2.5">
            <Field label="Tel"><Input type="tel" value={form.tel ?? ''} onChange={v => up('tel', formatPhoneNumber(v))} placeholder="+66-81-234-5678" /></Field>
            <Field label="Ext"><Input value={form.ext ?? ''} onChange={v => up('ext', v.replace(/[^0-9]/g, '').slice(0, 6))} placeholder="123" /></Field>
          </div>
          <Field label="Notes"><Textarea value={form.notes ?? ''} onChange={v => up('notes', v)} rows={2} placeholder="Additional remarks…" /></Field>
        </div>

        {/* Right: role in the project */}
        <div style={section}>
          <span style={head}>Role in this project</span>
          <div style={row2}>
            <Field label="Role">
              <Select value={form.role ?? ''} onChange={v => setForm(p => ({ ...p, role: v, ...(p.type !== 'client' && !p.id ? { projectRole: ACCESS_FROM_POSITION[v] || 'member', canViewBudget: ['pm', 'advisor'].includes(ACCESS_FROM_POSITION[v] || ''), canEditEffort: ACCESS_FROM_POSITION[v] === 'pm' } : {}) }))}
                options={[{ value: '', label: 'Select role…' }, ...ROLES.map(r => ({ value: r, label: r }))]} />
            </Field>
            <Field label="Position"><Input value={form.position ?? ''} onChange={v => up('position', v)} placeholder="e.g. Senior Consultant" /></Field>
          </div>
          {internal ? (
            <div className="bg-page rounded-[10px] py-2.5 px-3 flex flex-col gap-2">
              <Field label="Access in this project">
                <Select value={form.projectRole || 'member'} onChange={v => setForm(p => ({ ...p, projectRole: v as ProjectRole, ...(v === 'pm' ? { canViewBudget: true, canEditEffort: true } : v === 'advisor' ? { canViewBudget: true } : {}) }))}
                  options={(['pm', 'advisor', 'lead', 'member'] as ProjectRole[]).map((r) => ({ value: r, label: PROJECT_ROLE_LABEL[r] }))} />
              </Field>
              <div className="text-[11px] text-ink-2 leading-normal">
                {form.projectRole === 'pm' ? 'Everything in the project; adds members; prepares Budget Control.'
                  : form.projectRole === 'advisor' ? 'Reviews and approves Budget Control; works on tasks, issues, risks, CR.'
                  : form.projectRole === 'lead' ? 'Tasks, issues, risks, CR, activities, checklist, program URL.'
                  : 'Tasks, issues, activities, checklist.'}
              </div>
              <div className="flex gap-4 flex-wrap">
                <label className="flex gap-1.5 items-center text-[13px]">
                  <input type="checkbox" checked={!!form.canViewBudget || form.projectRole === 'pm' || form.projectRole === 'advisor'} disabled={form.projectRole === 'pm' || form.projectRole === 'advisor'}
                    onChange={e => setForm(p => ({ ...p, canViewBudget: e.target.checked }))} className="accent-brand" />
                  Can view budget
                </label>
                <label className="flex gap-1.5 items-center text-[13px]">
                  <input type="checkbox" checked={!!form.canEditEffort || form.projectRole === 'pm'} disabled={form.projectRole === 'pm'}
                    onChange={e => setForm(p => ({ ...p, canEditEffort: e.target.checked }))} className="accent-brand" />
                  Can edit effort
                </label>
              </div>
            </div>
          ) : (
            <div className="text-[12px] text-ink-2 bg-page rounded-[10px] py-2.5 px-3">Customer contact: shown in the project and reports; no access to this system.</div>
          )}
          {isPm && (
            <Field label="Signature (Budget Control · Prepared By)">
              <div className="flex items-center gap-3">
                <div className="w-[170px] h-[54px] border border-line-strong border-dashed rounded-lg bg-[#fff] grid place-items-center overflow-hidden">
                  {form.signature
                    ? <img src={form.signature} alt="Signature" className="max-w-full max-h-full" style={{ objectFit: 'contain' }} />
                    : <span className="text-[11px] text-ink-3">No signature</span>}
                </div>
                <span className="text-[13px] text-brand font-semibold cursor-pointer relative">
                  {form.signature ? 'Change' : 'Upload'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="absolute inset-0 opacity-[0] cursor-pointer" onChange={(e) => { void pickSignature(e.target.files?.[0]); e.target.value = ''; }} />
                </span>
                {form.signature && <button type="button" onClick={() => up('signature', '')} className="border-0 bg-transparent text-ink-2 text-[13px] cursor-pointer p-0">Remove</button>}
              </div>
            </Field>
          )}
        </div>
      </div>
      <div className="flex gap-2.5 justify-end mt-4">
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn onClick={() => { if (!form.name?.trim()) { toast.error('Enter the name'); return; } onSave(form); }}>Save</Btn>
      </div>
    </Modal>
  );
}
