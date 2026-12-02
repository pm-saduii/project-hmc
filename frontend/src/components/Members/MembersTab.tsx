import React, { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, RefreshCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import { useStore } from '../../store';
import { StatStrip, Card, Btn, Badge, Avatar, Modal, FormRow, Input, Select, Textarea, ConfirmModal, C, TH, TD } from '../Common';
import { roleColor } from '../../utils';
import { imageFileToPng } from '../../utils/imagePng';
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
  const { members, fetchMembers, createMember, updateMember, deleteMember } = useStore();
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

  useEffect(() => {
    fetchMembers(projectId);
  }, [projectId]);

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
      await fetchMembers(projectId);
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
    <div style={{ padding: 24 }}>
      <StatStrip items={[
        { label: 'Internal Team',  value: internal.length, color: C.primary, icon: '👥' },
        { label: 'Client Members', value: client.length,   color: C.amber,   icon: '🏢' },
      ]} />

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          {(['all', 'internal', 'client'] as const).map(v => (
            <button key={v} onClick={() => setFilter(v)}
              style={{ fontFamily: 'Poppins, sans-serif', fontSize: 13, fontWeight: 600, padding: '6px 16px', borderRadius: 20, border: `1.5px solid ${filter === v ? C.primary : C.border}`, background: filter === v ? C.primaryBg : C.white, color: filter === v ? C.primary : C.text2, cursor: 'pointer' }}>
              {v.charAt(0).toUpperCase() + v.slice(1)} ({v === 'all' ? members.length : v === 'internal' ? internal.length : client.length})
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {extraActions}
          <Btn variant="outline" small disabled={syncing} onClick={handleSyncProjectMembers}>
            <RefreshCcw size={14} /> Sync Members
          </Btn>
          {canEdit && <Btn onClick={() => setModal({})} small><Plus size={14} /> Add Member</Btn>}
        </div>
      </div>

      <Card>
        {isMobile ? (
          <div style={{ display: 'grid', gap: 10 }}>
            {shown.map((mb) => {
              const role = mb.role || '—';
              return (
                <Card key={mb.id} style={{ padding: 10, borderRadius: 12, border: `1px solid ${C.border}`, boxShadow: 'rgba(0,0,0,0.06) 0px 1px 3px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 120px' }}>
                      <Avatar name={mb.name} size={30} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{mb.name}</div>
                        {mb.thaiName ? <div style={{ fontSize: 11, color: C.text3, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{mb.thaiName}</div> : null}
                        <div style={{ fontSize: 11, color: C.text2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{mb.email}</div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', minWidth: 90 }}>
                      <div style={{ fontSize: 11, color: C.text2 }}>Type</div>
                      <Badge bg={mb.type === 'internal' ? C.primaryBg : C.amberBg} color={mb.type === 'internal' ? C.primary : C.amber}>{mb.type === 'internal' ? 'Internal' : 'Client'}</Badge>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gap: 6, marginTop: 10, fontSize: 11, color: C.text2 }}>
                    <div><strong style={{ color: C.text, fontWeight: 600 }}>Role:</strong> <span style={{ color: roleColor(role) }}>{role}</span>{mb.type === 'internal' && mb.projectRole ? ` · Access: ${PROJECT_ROLE_LABEL[mb.projectRole]}` : ''}</div>
                    <div><strong style={{ color: C.text, fontWeight: 600 }}>Position:</strong> {mb.position || '—'}</div>
                    <div><strong style={{ color: C.text, fontWeight: 600 }}>Tel:</strong> {mb.tel || '—'}</div>
                    <div><strong style={{ color: C.text, fontWeight: 600 }}>Ext:</strong> {mb.ext || '—'}</div>
                    <div><strong style={{ color: C.text, fontWeight: 600 }}>Notes:</strong> {mb.notes || '—'}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
                    {canEdit && <><button onClick={() => setModal(mb)} style={{ background: C.primaryBg, border: 'none', borderRadius: 8, padding: '6px 10px', fontSize: 11, color: C.primary, cursor: 'pointer', fontWeight: 600 }}><Pencil size={14} /></button>
                    <button onClick={() => setDeleting(mb)} style={{ background: C.redBg, border: 'none', borderRadius: 8, padding: '6px 10px', fontSize: 11, color: C.red, cursor: 'pointer', fontWeight: 600 }}><Trash2 size={14} /></button></>}
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: '24%' }} /><col style={{ width: '18%' }} /><col style={{ width: '16%' }} /><col style={{ width: '22%' }} />
              <col style={{ width: 86 }} /><col /><col style={{ width: canEdit ? 84 : 0 }} />
            </colgroup>
            <thead>
              <tr style={{ background: C.bg }}>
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <Avatar name={mb.name} size={30} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ ...line1, fontWeight: 600 }} title={mb.name}>{mb.name}</div>
                        <div style={line2} title={sub}>{sub || '\u00a0'}</div>
                      </div>
                    </div>
                  </td>
                  {/* Role: position in the project / job title */}
                  <td style={TD}>
                    <div style={{ ...line1, fontWeight: 600, color: roleColor(mb.role || '') }} title={mb.role}>
                      <span aria-hidden="true" style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: roleColor(mb.role || ''), marginRight: 6, verticalAlign: 'middle' }} />
                      {mb.role || '—'}
                    </div>
                    <div style={line2} title={mb.position}>{mb.position || '\u00a0'}</div>
                  </td>
                  {/* Access in the system (internal staff only) */}
                  <td style={TD}>
                    {mb.type === 'internal' && mb.projectRole ? (
                      <>
                        <div style={{ ...line1, fontWeight: 600, color: C.primary }}>{PROJECT_ROLE_LABEL[mb.projectRole]}</div>
                        {noAccount ? (
                          <div style={{ ...line2, color: '#B45309' }}>
                            No account{canInvite && <> · <button type="button" onClick={() => void invite(mb)} style={{ border: 0, background: 'transparent', color: C.primary, fontSize: 11, fontWeight: 700, cursor: 'pointer', padding: 0, fontFamily: 'inherit' }}>Invite</button></>}
                          </div>
                        ) : <div style={line2}>{accessExtras(mb) || '\u00a0'}</div>}
                      </>
                    ) : <span style={{ fontSize: 12, color: C.text3 }}>—</span>}
                  </td>
                  {/* Contact: email / tel · ext */}
                  <td style={TD}>
                    <div style={{ ...line1, color: C.blue }} title={mb.email}>{mb.email || '—'}</div>
                    <div style={line2}>{contact2 || '\u00a0'}</div>
                  </td>
                  <td style={TD}>
                    <Badge bg={mb.type === 'internal' ? C.primaryBg : C.amberBg} color={mb.type === 'internal' ? C.primary : C.amber}>
                      {mb.type === 'internal' ? 'Internal' : 'Client'}
                    </Badge>
                  </td>
                  <td style={TD}>
                    <div title={mb.notes} style={{ fontSize: 12, color: mb.notes ? C.text2 : C.text3, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', lineHeight: 1.4 }}>{mb.notes || '—'}</div>
                  </td>
                  <td style={{ ...TD, padding: canEdit ? TD.padding : 0 }}>
                    {canEdit && (
                      <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                        <button onClick={() => setModal(mb)} title="Edit" aria-label={`Edit ${mb.name}`} style={{ display: 'inline-grid', placeItems: 'center', background: C.primaryBg, border: 'none', borderRadius: 8, width: 30, height: 30, color: C.primary, cursor: 'pointer' }}><Pencil size={14} /></button>
                        <button onClick={() => setDeleting(mb)} title="Remove" aria-label={`Remove ${mb.name}`} style={{ display: 'inline-grid', placeItems: 'center', background: C.redBg, border: 'none', borderRadius: 8, width: 30, height: 30, color: C.red, cursor: 'pointer' }}><Trash2 size={14} /></button>
                      </div>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {shown.length === 0 && <div style={{ padding: 40, textAlign: 'center', color: C.text3 }}>No members yet.</div>}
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
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      <span style={{ fontSize: 11, fontWeight: 600, color: C.text2, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}{required && <span style={{ color: C.red, marginLeft: 2 }}>*</span>}</span>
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
  const internal = form.type !== 'client';
  const section: React.CSSProperties = { border: `1px solid ${C.border}`, borderRadius: 12, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 };
  const head: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: C.text };
  const row2: React.CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 };
  return (
    <Modal title={form.id ? 'Edit Member' : 'Add Member'} onClose={onClose} width={960}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16, alignItems: 'start' }}>
        {/* Left: who */}
        <div style={section}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <span style={head}>Person</span>
            <span role="radiogroup" aria-label="Type" style={{ display: 'inline-flex', border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden' }}>
              {([['internal', 'Internal team'], ['client', 'Client']] as const).map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={form.type === v} onClick={() => up('type', v)}
                  style={{ height: 28, padding: '0 12px', border: 0, cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: 'Poppins, sans-serif',
                    background: form.type === v ? C.primary : C.white, color: form.type === v ? '#fff' : C.text2 }}>{l}</button>
              ))}
            </span>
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
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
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
            <div style={{ background: C.bg, borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Field label="Access in this project">
                <Select value={form.projectRole || 'member'} onChange={v => setForm(p => ({ ...p, projectRole: v as ProjectRole, ...(v === 'pm' ? { canViewBudget: true, canEditEffort: true } : v === 'advisor' ? { canViewBudget: true } : {}) }))}
                  options={(['pm', 'advisor', 'lead', 'member'] as ProjectRole[]).map((r) => ({ value: r, label: PROJECT_ROLE_LABEL[r] }))} />
              </Field>
              <div style={{ fontSize: 11, color: C.text2, lineHeight: 1.5 }}>
                {form.projectRole === 'pm' ? 'Everything in the project; adds members; prepares Budget Control.'
                  : form.projectRole === 'advisor' ? 'Reviews and approves Budget Control; works on tasks, issues, risks, CR.'
                  : form.projectRole === 'lead' ? 'Tasks, issues, risks, CR, activities, checklist, program URL.'
                  : 'Tasks, issues, activities, checklist.'}
              </div>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                  <input type="checkbox" checked={!!form.canViewBudget || form.projectRole === 'pm' || form.projectRole === 'advisor'} disabled={form.projectRole === 'pm' || form.projectRole === 'advisor'}
                    onChange={e => setForm(p => ({ ...p, canViewBudget: e.target.checked }))} style={{ accentColor: C.primary }} />
                  Can view budget
                </label>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                  <input type="checkbox" checked={!!form.canEditEffort || form.projectRole === 'pm'} disabled={form.projectRole === 'pm'}
                    onChange={e => setForm(p => ({ ...p, canEditEffort: e.target.checked }))} style={{ accentColor: C.primary }} />
                  Can edit effort
                </label>
              </div>
            </div>
          ) : (
            <div style={{ fontSize: 12, color: C.text2, background: C.bg, borderRadius: 10, padding: '10px 12px' }}>Customer contact: shown in the project and reports; no access to this system.</div>
          )}
          {isPm && (
            <Field label="Signature (Budget Control · Prepared By)">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 170, height: 54, border: `1px dashed ${C.border2}`, borderRadius: 8, background: '#fff', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
                  {form.signature
                    ? <img src={form.signature} alt="Signature" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                    : <span style={{ fontSize: 11, color: C.text3 }}>No signature</span>}
                </div>
                <span style={{ fontSize: 13, color: C.primary, fontWeight: 600, cursor: 'pointer', position: 'relative' }}>
                  {form.signature ? 'Change' : 'Upload'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} onChange={(e) => { void pickSignature(e.target.files?.[0]); e.target.value = ''; }} />
                </span>
                {form.signature && <button type="button" onClick={() => up('signature', '')} style={{ border: 0, background: 'transparent', color: C.text2, fontSize: 13, cursor: 'pointer', padding: 0 }}>Remove</button>}
              </div>
            </Field>
          )}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn onClick={() => { if (!form.name?.trim()) { toast.error('Enter the name'); return; } onSave(form); }}>Save</Btn>
      </div>
    </Modal>
  );
}
