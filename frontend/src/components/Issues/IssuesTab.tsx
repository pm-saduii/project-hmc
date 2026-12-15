import { issues as issuesData } from '../../queries/projectData';
import React, { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useStore } from '../../store';
import { StatStrip, Card, Btn, Badge, Modal, FormRow, Input, Select, Textarea, ConfirmModal, C, TH, TD } from '../Common';
import ExternalFields from './ExternalFields';
import { fmtDate, PROCESS_STATUS_STYLE, todayISO } from '../../utils';
import type { Issue } from '../../types';

const STATUSES = ['Open', 'In Progress', 'Resolved', 'Blocked'] as const;

interface Props { projectId: string; }

const EMPTY: Issue[] = [];

export default function IssuesTab({ projectId }: Props) {
  const { members, fetchMembers } = useStore();
  const issues = issuesData.useList(projectId).data ?? EMPTY;
  const { create: createIssue, update: updateIssue, remove: deleteIssue } = issuesData.useMutations(projectId);
  const [modal, setModal]       = useState<Partial<Issue> | null>(null);
  const [deleting, setDeleting] = useState<Issue | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [windowWidth, setWindowWidth] = useState<number>(typeof window !== 'undefined' ? window.innerWidth : 1024);
  const isMobile = windowWidth < 768;

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => { fetchMembers(projectId); }, [projectId]);

  const memberNames = members.map(m => m.name);
  const sortedIssues = [...issues].sort((a, b) => {
    const ta = a.issueDate ? new Date(a.issueDate).getTime() : 0;
    const tb = b.issueDate ? new Date(b.issueDate).getTime() : 0;
    return tb - ta;
  });
  const shown = filterStatus === 'all' ? sortedIssues : sortedIssues.filter(i => i.status === filterStatus);

  const openCount = issues.filter(i => i.status === 'Open' || i.status === 'In Progress').length;

  const handleSave = async (form: Partial<Issue>) => {
    try {
      if (form.id) { await updateIssue(form.id, { ...form, projectId }); toast.success('Issue updated'); }
      else         { await createIssue({ ...form, projectId }); toast.success('Issue logged'); }
      setModal(null);
    } catch { toast.error('Failed to save issue'); }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try { await deleteIssue(deleting.id); toast.success('Deleted'); }
    catch { toast.error('Failed to delete'); }
    setDeleting(null);
  };

  return (
    <div className="p-6">
      {/* Summary */}
      <StatStrip items={[
        { label: 'Total Issues', value: issues.length,                                      color: C.primary, icon: '🔴' },
        { label: 'Open',         value: openCount,                                           color: openCount > 0 ? C.red : C.green, icon: '⚠️' },
        { label: 'Resolved',     value: issues.filter(i => i.status === 'Resolved').length, color: C.green, icon: '✅' },
      ]} />

      {/* Toolbar */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex gap-1.5">
          {['all', ...STATUSES].map(v => (
            <button key={v} onClick={() => setFilterStatus(v)}
              className="font-sans text-[11px] font-semibold py-[5px] px-3 rounded-2xl cursor-pointer" style={{ border: `1.5px solid ${filterStatus === v ? C.primary : C.border}`, background: filterStatus === v ? C.primaryBg : C.white, color: filterStatus === v ? C.primary : C.text2 }}>
              {v === 'all' ? 'All' : v}
            </button>
          ))}
        </div>
        <Btn onClick={() => setModal({})} small><Plus size={14} /> Log Issue</Btn>
      </div>

      {/* Table */}
      <Card>
        {isMobile ? (
          <div className="grid gap-2.5">
            {shown.map((issue) => {
              const ss = PROCESS_STATUS_STYLE[issue.status] ?? PROCESS_STATUS_STYLE['N/A'];
              return (
                <Card key={issue.id} style={{ padding: 10, borderRadius: 12, border: `1px solid ${C.border}`, boxShadow: 'rgba(0,0,0,0.06) 0px 1px 3px' }}>
                  <div className="flex justify-between gap-2.5 items-start flex-wrap">
                    <div className="min-w-0 flex-[1_1_160px]">
                      <div className="text-[13px] font-bold text-ink">{issue.title}</div>
                      <div className="text-[11px] text-ink-2 mt-1">{fmtDate(issue.issueDate)} · {issue.reportedBy || '—'}</div>
                    </div>
                    <Badge bg={ss.bg} color={ss.color}>{issue.status}</Badge>
                  </div>
                  <div className="grid gap-1.5 mt-2 text-[11px] text-ink-2">
                    <div><strong className="text-ink font-semibold">Assigned</strong>: {issue.assignedTo || '—'}</div>
                    <div><strong className="text-ink font-semibold">Resolved</strong>: {issue.resolvedDate ? fmtDate(issue.resolvedDate) : '—'}</div>
                    <div><strong className="text-ink font-semibold">Description</strong>: {issue.description || '—'}</div>
                  </div>
                  <div className="flex gap-2 justify-end mt-2.5">
                    <button onClick={() => setModal(issue)} className="bg-brand-light border-0 rounded-lg py-1.5 px-2.5 text-[11px] text-brand cursor-pointer font-semibold"><Pencil size={14} /></button>
                    <button onClick={() => setDeleting(issue)} className="bg-red-100 border-0 rounded-lg py-1.5 px-2.5 text-[11px] text-red-500 cursor-pointer font-semibold"><Trash2 size={14} /></button>
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <table className="w-full" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr className="bg-page">
                {['Date', 'Title', 'Description', 'Reported By', 'Assigned To', 'Status', 'Resolved', ''].map(h => (
                  <th key={h} style={TH}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((issue, i) => {
                const ss = PROCESS_STATUS_STYLE[issue.status] ?? PROCESS_STATUS_STYLE['N/A'];
                return (
                  <tr key={issue.id} style={{ background: i % 2 === 0 ? C.white : C.bg }}>
                    <td className="text-[11px] whitespace-nowrap" style={{ ...TD }}>{fmtDate(issue.issueDate)}</td>
                    <td className="font-semibold min-w-[120px]" style={{ ...TD }}>{issue.title}</td>
                    <td className="text-ink-2 max-w-[200px] overflow-hidden text-ellipsis whitespace-nowrap" style={{ ...TD }}>{issue.description || '—'}</td>
                    <td className="text-[11px]" style={{ ...TD }}>{issue.reportedBy || '—'}</td>
                    <td className="text-[11px]" style={{ ...TD }}>{issue.assignedTo || '—'}</td>
                    <td style={TD}><span className="text-[11px] font-semibold py-[3px] px-2.5 rounded-[20px]" style={{ color: ss.color, background: ss.bg }}>{issue.status}</span></td>
                    <td className="text-[11px]" style={{ ...TD }}>{issue.resolvedDate ? fmtDate(issue.resolvedDate) : '—'}</td>
                    <td style={TD}>
                      <div className="flex gap-[5px]">
                        <button onClick={() => setModal(issue)} className="bg-brand-light border-0 rounded-md py-1 px-2.5 text-[11px] text-brand cursor-pointer font-semibold"><Pencil size={11} /></button>
                        <button onClick={() => setDeleting(issue)} className="bg-red-100 border-0 rounded-md py-1 px-2.5 text-[11px] text-red-500 cursor-pointer font-semibold"><Trash2 size={11} /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {shown.length === 0 && <div className="p-10 text-center text-ink-3">No issues.</div>}
      </Card>

      {modal !== null && <IssueModal data={modal} memberNames={memberNames} onClose={() => setModal(null)} onSave={handleSave} />}
      {deleting && <ConfirmModal message={`Delete issue "${deleting.title}"?`} onConfirm={handleDelete} onCancel={() => setDeleting(null)} />}
    </div>
  );
}

function IssueModal({ data, memberNames, onClose, onSave }: { data: Partial<Issue>; memberNames: string[]; onClose: () => void; onSave: (f: Partial<Issue>) => void }) {
  const [form, setForm] = useState<Partial<Issue>>({
    issueDate: todayISO(), title: '', description: '', reportedBy: '', assignedTo: '',
    status: 'Open', resolvedDate: '', notes: '',
    ...data,
  });
  const up = (k: string, v: string) => setForm(p => ({ ...p, [k]: v }));
  const ownerOptions = memberNames.filter(Boolean);
  return (
    <Modal title={form.id ? 'Edit Issue' : 'Log Issue'} onClose={onClose} width={560}>
      <div className="grid grid-cols-[1fr_1fr] gap-3">
        <FormRow label="Issue Date"><Input autoFocus type="date" value={form.issueDate ?? ''} onChange={v => up('issueDate', v)} /></FormRow>
        <FormRow label="Status"><Select value={form.status ?? 'Open'} onChange={v => up('status', v)} options={STATUSES.map(s => ({ value: s, label: s }))} /></FormRow>
      </div>
      <FormRow label="Title" required><Input value={form.title ?? ''} onChange={v => up('title', v)} placeholder="Short issue description" /></FormRow>
      <FormRow label="Description"><Textarea value={form.description ?? ''} onChange={v => up('description', v)} rows={2} placeholder="Detailed description…" /></FormRow>
      <div className="grid grid-cols-[1fr_1fr] gap-3">
        <FormRow label="Reported By"><>
          <Input value={form.reportedBy ?? ''} onChange={v => up('reportedBy', v)} placeholder="Reported by" list="issues-member-options" />
          <datalist id="issues-member-options">
            {ownerOptions.map(name => <option key={name} value={name} />)}
          </datalist>
        </></FormRow>
        <FormRow label="Assigned To"><>
          <Input value={form.assignedTo ?? ''} onChange={v => up('assignedTo', v)} placeholder="Assigned to" list="issues-member-options" />
        </></FormRow>
      </div>
      <FormRow label="Resolved Date"><Input type="date" value={form.resolvedDate ?? ''} onChange={v => up('resolvedDate', v)} /></FormRow>
      <FormRow label="Notes"><Textarea value={form.notes ?? ''} onChange={v => up('notes', v)} rows={2} placeholder="Additional notes…" /></FormRow>
      <ExternalFields value={form} withAction onChange={(k, v) => setForm(p => ({ ...p, [k]: v }))} />
      <div className="flex gap-2.5 justify-end mt-2">
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn onClick={() => { if (!form.title?.trim()) return; onSave(form); }}>Save</Btn>
      </div>
    </Modal>
  );
}
