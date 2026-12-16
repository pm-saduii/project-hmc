import { cx } from '../../utils/cx';
import React from 'react';
import toast from 'react-hot-toast';
import { FileDown, FileText, Plus, X } from 'lucide-react';
import { Btn, Input } from '../Common';
import { FormModal, input, tw } from '../Admin/AdminUi';
import { defaultSignoffForm, downloadSignoff, downloadSignoffPdf, type Participant, type SignoffAppendix, type SignoffForm } from '../../utils/companyDocs';
import type { Member, Project } from '../../types';
import { fmtDate } from '../../utils';

const area: React.CSSProperties = { ...input, height: 'auto', padding: '8px 12px', lineHeight: 1.5, resize: 'vertical' };
const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 };
type People = 'clientParticipants' | 'hmcParticipants' | 'clientSigners' | 'hmcSigners';

/**
 * Fill in the company Project Deliverable Sign-off v1.3 for one deliverable and download it as Word or PDF.
 * Everything printed — signers included — is what is saved on this form.
 */
export default function SignoffFormModal({ project, deliverableName, phaseName, members, saved, defaults, appendix, signedDate, canEdit, onSave, onClose }: {
  project: Project; deliverableName: string; phaseName: string; members: Member[]; saved: Partial<SignoffForm> | null;
  /** Starting values used when nothing is saved yet (e.g. the go-live checklist summary). */
  defaults?: Partial<SignoffForm>;
  /** A table printed on a new page after the sign-off (no signatures there), e.g. the go-live checklist. */
  appendix?: SignoffAppendix;
  signedDate: string | null; canEdit: boolean; onSave: (form: SignoffForm) => Promise<boolean>; onClose: () => void;
}) {
  const [form, setForm] = React.useState<SignoffForm>(() => ({ ...defaultSignoffForm(project, deliverableName, phaseName, members), ...(defaults || {}), ...(saved || {}) } as SignoffForm));
  const [busy, setBusy] = React.useState(false);
  const set = <K extends keyof SignoffForm>(k: K, v: SignoffForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const ro = !canEdit;

  const run = async (out: 'save' | 'word' | 'pdf') => {
    setBusy(true);
    try {
      if (canEdit && !(await onSave(form))) return;
      if (out === 'word') { await downloadSignoff(project, deliverableName, form, signedDate, appendix); toast.success('Sign-off downloaded (Word)'); }
      else if (out === 'pdf') { await downloadSignoffPdf(project, deliverableName, form, signedDate, appendix); toast.success('Sign-off downloaded (PDF)'); }
      else { toast.success('Saved'); onClose(); }
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not create the document'); }
    finally { setBusy(false); }
  };

  const people = (key: People, title: string, namePh = 'Name', titlePh = 'Title') => {
    const list = form[key] || [];
    const client = key.startsWith('client');
    const taken = new Set(list.map((p) => p.name.trim().toLowerCase()));
    const choices = members.filter((m) => (client ? m.type === 'client' : m.type !== 'client') && m.name.trim() && !taken.has(m.name.trim().toLowerCase()));
    const addMember = (id: string) => {
      const m = members.find((x) => x.id === id); if (!m) return;
      const person = { name: m.name, title: m.position || m.role || '' };
      // fill the first empty row, else add a row
      const blank = list.findIndex((p) => !p.name.trim() && !p.title.trim());
      set(key, blank >= 0 ? list.map((p, k) => (k === blank ? person : p)) : [...list, person]);
    };
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold text-ink">{title}</span>
        {list.map((p, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_32px] gap-1.5">
            <input value={p.name} readOnly={ro} placeholder={namePh} aria-label={`${title} ${i + 1} name`} className={cx(tw.input, '!h-8')}
              onChange={(e) => set(key, list.map((q, k) => (k === i ? { ...q, name: e.target.value } : q)))} />
            <input value={p.title} readOnly={ro} placeholder={titlePh} aria-label={`${title} ${i + 1} title`} className={cx(tw.input, '!h-8')}
              onChange={(e) => set(key, list.map((q, k) => (k === i ? { ...q, title: e.target.value } : q)))} />
            {canEdit && <button type="button" aria-label="Remove" onClick={() => set(key, list.filter((_, k) => k !== i))}
              className="border border-line bg-white rounded-md cursor-pointer text-ink-2 grid place-items-center"><X size={14} /></button>}
          </div>
        ))}
        {canEdit && (
          <div className="flex items-center gap-3 flex-wrap">
            <span className="relative inline-flex max-w-[260px]">
              <select value="" onChange={(e) => addMember(e.target.value)} disabled={!choices.length} aria-label={`${title}: add from Members`}
                className={cx(tw.input, '!h-8 !w-auto !pl-3 text-[13px] cursor-pointer disabled:cursor-default')}>
                <option value="">{choices.length ? `+ Add from Members (${choices.length})` : 'All members added'}</option>
                {choices.map((m) => <option key={m.id} value={m.id}>{m.name}{m.position || m.role ? ` — ${m.position || m.role}` : ''}</option>)}
              </select>
            </span>
            <button type="button" onClick={() => set(key, [...list, { name: '', title: '' } as Participant])}
              className="border-0 bg-transparent text-brand font-semibold text-[13px] cursor-pointer inline-flex items-center gap-1 p-0"><Plus size={14} />Add other person</button>
          </div>
        )}
      </div>
    );
  };

  return (
    <FormModal title={`Sign-off · ${deliverableName}`} subtitle="Project Deliverable Sign-off · company template v1.3" onClose={onClose} busy={busy} width={820}
      footer={<>
        <span className={cx(tw.hint, 'min-w-0 flex-1')}>{signedDate ? `The signing date (${fmtDate(signedDate)}) is the deliverable's completed date.` : 'Signing dates are left blank until the deliverable is Signed.'}</span>
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Close</Btn>
          {canEdit && <Btn variant="outline" onClick={() => void run('save')} disabled={busy}>Save</Btn>}
          <Btn variant="outline" onClick={() => void run('pdf')} disabled={busy}><FileDown size={14} className="mr-1.5" />{canEdit ? 'Save & PDF' : 'PDF'}</Btn>
          <Btn onClick={() => void run('word')} disabled={busy}><FileText size={14} className="mr-1.5" />{busy ? 'Working…' : canEdit ? 'Save & Word' : 'Word'}</Btn>
        </div>
      </>}>
      <div style={grid}>
        <label className={tw.fieldLabel}>Document no.<input value={form.documentNo} readOnly={ro} onChange={(e) => set('documentNo', e.target.value)} className={tw.input} /></label>
        <label className={tw.fieldLabel}>Application<input value={form.application} readOnly={ro} onChange={(e) => set('application', e.target.value)} className={tw.input} /></label>
        <label className={tw.fieldLabel}>Module<input value={form.module} readOnly={ro} onChange={(e) => set('module', e.target.value)} className={tw.input} placeholder="All modules in scope" /></label>
        <label className={tw.fieldLabel}>Project model<input value={form.projectModel} readOnly={ro} onChange={(e) => set('projectModel', e.target.value)} className={tw.input} /></label>
        <label className={tw.fieldLabel}>Project lead (client)<input value={form.leadClient || ''} readOnly={ro} onChange={(e) => set('leadClient', e.target.value)} className={tw.input} /></label>
        <label className={tw.fieldLabel}>Project lead (HMC)<input value={form.leadHmc || ''} readOnly={ro} onChange={(e) => set('leadHmc', e.target.value)} className={tw.input} /></label>
        <label className={tw.fieldLabel}>Place of service<input value={form.place} readOnly={ro} onChange={(e) => set('place', e.target.value)} className={tw.input} /></label>
        <label className={tw.fieldLabel}>Phase<input value={form.phase} readOnly={ro} onChange={(e) => set('phase', e.target.value)} className={tw.input} /></label>
        <label className={tw.fieldLabel}>Start date<Input type="date" value={form.start} disabled={ro} onChange={(v) => set('start', v)} /></label>
        <label className={tw.fieldLabel}>Completion date<Input type="date" value={form.end} disabled={ro} onChange={(v) => set('end', v)} /></label>
      </div>
      <label className={tw.fieldLabel}>Brief description of services<textarea rows={2} value={form.description} readOnly={ro} onChange={(e) => set('description', e.target.value)} style={area} /></label>
      <label className={tw.fieldLabel}>Deliverables<textarea rows={3} value={form.deliverables} readOnly={ro} onChange={(e) => set('deliverables', e.target.value)} style={area} />
        <span className={tw.hint}>One per line.</span>
      </label>
      <div style={grid}>
        {people('clientParticipants', 'Client participants')}
        {people('hmcParticipants', 'HUMANICA participants')}
      </div>
      <div className="h-px bg-line" />
      <div style={grid}>
        {people('clientSigners', 'Client signatories', 'Name', 'Title (e.g. Project Manager)')}
        {people('hmcSigners', 'HUMANICA signatories', 'Name', 'Title (e.g. Project Sponsor)')}
      </div>
      <div className={tw.hint}>Signatories are printed exactly as saved here — one signature block per row, client and HUMANICA side by side.</div>
    </FormModal>
  );
}
