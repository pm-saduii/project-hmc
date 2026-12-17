import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Btn, Modal, Input, Select, Textarea, C } from '../Common';
import { imageFileToPng, imageFileToSquareJpeg } from '../../utils/imagePng';
import { memberCode } from '../../utils/resource';
import type { Employee, Member, ProjectRole } from '../../types';
import { PROJECT_ROLE_LABEL } from '../../services/access';

/* The Add / Edit Member dialog of Project › Members (person, photo, role, access, signature). */

/** Phone number with dashes: 0x-xxx-xxxx / 0xx-xxx-xxxx, or grouped from the end (+ kept for international). */
export const formatPhoneNumber = (value?: string) => {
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

export const ROLES = [
  'Project Sponsor', 'Project Advisor', 'Project Manager', 'Project Leader',
  'Project Coordinate', 'Project Consultant', 'Development',
  'HRD User', 'HRM User', 'Key User', 'IT Support',
];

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

export default function MemberModal({ data, people, employees = [], onClose, onSave }: {
  data: Partial<Member>; people: { email: string; name: string; active: boolean }[];
  /** The team's employee list (only managers get rows): picking one fills the person and links them. */
  employees?: Employee[];
  onClose: () => void; onSave: (f: Partial<Member>) => void;
}) {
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
          {internal && employees.length > 0 && (
            <Field label="Pick from the team's employees">
              <Select value={form.employeeId || ''} onChange={(v) => {
                const e = employees.find((x) => x.id === v);
                setForm((f) => e ? { ...f, employeeId: e.id, name: e.fullName, thaiName: e.thaiName, nickname: e.nickname, email: e.email, tel: e.tel, position: e.position } : { ...f, employeeId: null });
              }}
                options={[{ value: '', label: 'Not linked — type the details below' }, ...employees
                  .filter((e) => e.status === 'Active' || e.id === form.employeeId)
                  .map((e) => ({ value: e.id, label: `${e.fullName}${e.nickname ? ` (${e.nickname})` : ''}${e.position ? ` · ${e.position}` : ''}` }))]} />
              {form.employeeId && <span className="text-[11px] text-ink-3 font-normal normal-case tracking-normal">Linked: names, nickname, email, tel and position follow the Employees page.</span>}
            </Field>
          )}
          {!form.id && internal && people.length > 0 && employees.length === 0 && (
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
        <Btn onClick={() => {
          if (!form.name?.trim()) { toast.error('Enter the name'); return; }
          // An internal person typed by hand whose email is in the employee list gets linked to it.
          const match = internal && !form.employeeId && form.email ? employees.find((e) => e.email && e.email.toLowerCase() === String(form.email).trim().toLowerCase()) : undefined;
          onSave(internal ? { ...form, employeeId: form.employeeId || match?.id || null } : { ...form, employeeId: null });
        }}>Save</Btn>
      </div>
    </Modal>
  );
}
