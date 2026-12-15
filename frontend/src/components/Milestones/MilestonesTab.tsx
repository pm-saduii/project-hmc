import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useStore } from '../../store';
import { milestones as msData, tasks as tasksData } from '../../queries/projectData';
import { StatStrip, Card, Btn, Badge, Modal, FormRow, Input, Select, Textarea, ConfirmModal, C, TH, TD, MILESTONE_STATUS } from '../Common';
import { compareWbs, fmtDate, fmtMoney, isoToDmy, dmyToIso } from '../../utils';
import type { Milestone } from '../../types';

const PHASES = [
  'Phase 1',
  'Phase 2',
  'Phase 3',
  'Phase 4',
  'Phase 5',
  'Phase Customize 1',
  'Phase Customize 2',
  'Phase Customize 3',
  'Phase Subscription 1',
  'Phase Subscription 2',
  'Phase Subscription 3',
];

const NO_MILESTONES: Milestone[] = [];

interface Props {
  projectId: string;
  extraActions?: React.ReactNode;
}

export default function MilestonesTab({ projectId, extraActions }: Props) {
  const milestones = msData.useList(projectId).data ?? NO_MILESTONES;
  const { create: createMilestone, update: updateMilestone, remove: deleteMilestone } = msData.useMutations(projectId);
  const [modal, setModal]       = useState<Partial<Milestone> | null>(null);
  const [deleting, setDeleting] = useState<Milestone | null>(null);
  const [editingPhaseBudget, setEditingPhaseBudget] = useState<string | null>(null);
  const [phaseBudgetDraft, setPhaseBudgetDraft] = useState<string>('0');
  const [windowWidth, setWindowWidth] = useState<number>(typeof window !== 'undefined' ? window.innerWidth : 1024);
  const isMobile = windowWidth < 768;

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const total  = milestones.reduce((s, m) => s + m.amount, 0);
  const paid   = milestones.filter(m => m.status === 'paid').reduce((s, m) => s + m.amount, 0);
  const billed = milestones.filter(m => m.status === 'billed').reduce((s, m) => s + m.amount, 0);
  const phaseBudgetByPhase = milestones.reduce((acc, m) => {
    if (m.phase && m.phaseAmount > 0 && !acc[m.phase]) acc[m.phase] = m.phaseAmount;
    return acc;
  }, {} as Record<string, number>);
  // Order phases by Phase 1..5 then any custom
  const customPhases = [...new Set(milestones.map(m => m.phase))]
    .filter(p => !PHASES.includes(p))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  const phases = PHASES.filter(p => milestones.some(m => m.phase === p))
    .concat(customPhases);

  const handleSave = async (form: Partial<Milestone>) => {
    try {
      if (form.id) { await updateMilestone(form.id, { ...form, projectId }); toast.success('Milestone updated'); }
      else         { await createMilestone({ ...form, projectId }); toast.success('Milestone added'); }
      setModal(null);
    } catch { toast.error('Failed to save milestone'); }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try { await deleteMilestone(deleting.id); toast.success('Deleted'); }
    catch { toast.error('Failed to delete'); }
    setDeleting(null);
  };

  const startEditPhaseBudget = (phase: string, currentBudget: number) => {
    setEditingPhaseBudget(phase);
    setPhaseBudgetDraft(String(currentBudget || 0));
  };

  const cancelEditPhaseBudget = () => {
    setEditingPhaseBudget(null);
    setPhaseBudgetDraft('0');
  };

  const savePhaseBudget = async (phase: string, phaseMilestones: Milestone[]) => {
    const nextBudget = Number(phaseBudgetDraft);
    if (Number.isNaN(nextBudget) || nextBudget < 0) {
      toast.error('Please enter a valid phase budget');
      return;
    }

    try {
      await Promise.all(
        phaseMilestones.map((ms) =>
          updateMilestone(ms.id, {
            phaseAmount: nextBudget,
            amount: Math.round((nextBudget * Number(ms.percent || 0)) / 100),
          })
        )
      );
      toast.success('Phase budget updated');
      setEditingPhaseBudget(null);
      setPhaseBudgetDraft('0');
    } catch {
      toast.error('Failed to update phase budget');
    }
  };

  return (
    <div className="w-full my-0 mx-auto" style={{ padding: isMobile ? 16 : 24 }}>
      {/* Summary cards */}
      <StatStrip items={[
        { label: 'Total Contract', value: `฿${fmtMoney(total)}`,             color: C.primary, icon: '💰' },
        { label: 'Paid',           value: `฿${fmtMoney(paid)}`,              color: C.green,   icon: '✅' },
        { label: 'Billed',         value: `฿${fmtMoney(billed)}`,            color: C.blue,    icon: '📄' },
        { label: 'Remaining',      value: `฿${fmtMoney(total-paid-billed)}`, color: C.amber,   icon: '⏳' },
      ]} />

      {/* Payment progress — one compact line: label · bar · legend · % */}
      <div className="flex items-center gap-2.5 mb-3.5 text-[11px]" style={{ flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
        <span className="font-semibold text-ink-2 whitespace-nowrap">Payment Progress</span>
        <div className="flex-1 min-w-20 flex h-1.5 rounded-[3px] overflow-hidden bg-page-2">
          <div className="bg-emerald-500" style={{ width: `${total > 0 ? (paid   / total) * 100 : 0}%`, transition: 'width 0.4s' }} />
          <div className="bg-blue-500" style={{ width: `${total > 0 ? (billed / total) * 100 : 0}%`, transition: 'width 0.4s' }} />
        </div>
        {[{ c: C.green, l: 'Paid' }, { c: C.blue, l: 'Billed' }, { c: C.bg2, l: 'Pending' }].map(x => (
          <span key={x.l} className="inline-flex items-center gap-1 whitespace-nowrap text-ink-2">
            <span className="w-2 h-2 rounded-sm border border-line" style={{ background: x.c }} />{x.l}
          </span>
        ))}
        <span className="font-bold text-ink whitespace-nowrap">{total > 0 ? Math.round((paid / total) * 100) : 0}% Collected</span>
      </div>

      <div className="flex justify-end mb-3.5" style={{ flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? 10 : 0, alignItems: isMobile ? 'stretch' : 'center' }}>
        {extraActions}
        <Btn onClick={() => setModal({})} small style={{ width: isMobile ? '100%' : 'auto' }}><Plus size={14} /> Add Milestone</Btn>
      </div>

      {milestones.length === 0 && (
        <Card style={{ padding: 40, textAlign: 'center', color: C.text3 }}>No milestones yet.</Card>
      )}

      {phases.map(phase => {
        const pms    = milestones.filter(m => m.phase === phase).sort((a, b) => {
          const rawDueDateA = String(a.dueDate || '').trim();
          const rawDueDateB = String(b.dueDate || '').trim();
          const dueDateA = /^\d{4}-\d{2}-\d{2}$/.test(rawDueDateA) ? rawDueDateA : dmyToIso(rawDueDateA);
          const dueDateB = /^\d{4}-\d{2}-\d{2}$/.test(rawDueDateB) ? rawDueDateB : dmyToIso(rawDueDateB);
          if (!dueDateA && dueDateB) return 1;
          if (dueDateA && !dueDateB) return -1;
          return dueDateA.localeCompare(dueDateB) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
        });
        const pTotal = pms.reduce((s, m) => s + m.amount, 0);
        const phaseBudget = phaseBudgetByPhase[phase] ?? 0;
        return (
          <div key={phase} style={{ marginBottom: isMobile ? 18 : 24 }}>
            <div className="flex gap-3 mb-2.5 flex-wrap" style={{ flexDirection: isMobile ? 'column' : 'row', alignItems: isMobile ? 'flex-start' : 'center' }}>
              <span className="text-[13px] font-bold text-ink">{phase}</span>
              <div className="h-px flex-1 bg-line min-w-20" />
              {editingPhaseBudget === phase ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] text-ink-2">Phase Budget</span>
                  <input
                    type="number"
                    value={phaseBudgetDraft}
                    onChange={(e) => setPhaseBudgetDraft(e.target.value)}
                    className="w-[110px] h-7 border border-line rounded-md py-0 px-2 text-[13px] text-ink bg-white"
                  />
                  <button
                    onClick={() => savePhaseBudget(phase, pms)}
                    className="h-7 py-0 px-2 border-0 rounded-md bg-brand text-white text-[11px] font-bold cursor-pointer"
                  >
                    Save
                  </button>
                  <button
                    onClick={cancelEditPhaseBudget}
                    className="h-7 py-0 px-2 border border-line rounded-md bg-white text-ink-2 text-[11px] font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] text-ink-2">Phase Budget ฿{fmtMoney(phaseBudget)}</span>
                  <button
                    onClick={() => startEditPhaseBudget(phase, phaseBudget)}
                    aria-label={`Edit ${phase} budget`}
                    className="w-6 h-6 inline-flex items-center justify-center bg-brand-light border-0 rounded-md text-brand cursor-pointer"
                  >
                    <Pencil size={12} />
                  </button>
                </div>
              )}
              <span className="text-[13px] text-ink-2">Milestone Total ฿{fmtMoney(pTotal)}</span>
            </div>
            {isMobile ? (
              <div className="grid grid-cols-[1fr] gap-3">
                {pms.map(ms => {
                  const ss = MILESTONE_STATUS[ms.status] ?? MILESTONE_STATUS.pending;
                  return (
                    <Card key={ms.id} style={{ padding: 14, minWidth: 0 }}>
                      <div className="flex justify-between gap-2.5 mb-2.5 items-start">
                        <div className="min-w-0">
                          <div className="text-[13px] font-bold text-ink mb-1.5 overflow-hidden text-ellipsis whitespace-nowrap">{ms.name}</div>
                          <div className="flex gap-2 flex-wrap text-ink-2 text-[13px]">
                            <span>{ms.percent}%</span>
                            <span>฿{fmtMoney(ms.amount)}</span>
                          </div>
                        </div>
                        <Badge bg={ss.bg} color={ss.color}>{ss.label}</Badge>
                      </div>
                      <div className="grid grid-cols-[1fr_1fr] gap-2 mb-2.5 text-[13px] text-ink-2">
                        <div><strong>Due</strong><br />{fmtDate(ms.dueDate)}</div>
                        <div><strong>Billing</strong><br />{fmtDate(ms.billingDate)}</div>
                      </div>
                      <div className="text-[13px] text-ink-3 mb-2.5 min-h-9">{ms.notes || 'No notes'}</div>
                      <div className="flex gap-2 items-center">
                        <button onClick={() => setModal(ms)} aria-label="Edit milestone" className="w-[34px] h-[34px] inline-flex items-center justify-center bg-brand-light border-0 rounded-lg text-brand cursor-pointer">
                          <Pencil size={16} />
                        </button>
                        <button onClick={() => setDeleting(ms)} aria-label="Delete milestone" className="w-[34px] h-[34px] inline-flex items-center justify-center bg-red-100 border-0 rounded-lg text-red-500 cursor-pointer">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            ) : (
              <Card>
                <table className="w-full text-[13px] leading-[1.35]" style={{ borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                  <colgroup>
                    <col className="w-[26%]" />
                    <col className="w-[10%]" />
                    <col className="w-[16%]" />
                    <col className="w-[14%]" />
                    <col className="w-[14%]" />
                    <col className="w-[12%]" />
                    <col className="w-[8%]" />
                  </colgroup>
                  <thead>
                    <tr className="bg-page">
                      {['Milestone', '% Value', 'Amount (฿)', 'Due Date', 'Billing Date', 'Status', 'Actions'].map(h => (
                        <th key={h} className="py-2 px-2.5 text-[11px]" style={{ ...TH }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pms.map((ms, i) => {
                      const ss = MILESTONE_STATUS[ms.status] ?? MILESTONE_STATUS.pending;
                      return (
                        <tr key={ms.id} style={{ background: i % 2 === 0 ? C.white : C.bg }}>
                          <td className="py-2 px-2.5 font-semibold" style={{ ...TD }}>{ms.name}</td>
                          <td className="py-2 px-2.5 font-bold text-brand" style={{ ...TD }}>{ms.percent}%</td>
                          <td className="py-2 px-2.5 font-sans font-semibold" style={{ ...TD }}>{fmtMoney(ms.amount)}</td>
                          <td className="py-2 px-2.5 text-ink-2" style={{ ...TD }}>{fmtDate(ms.dueDate)}</td>
                          <td className="py-2 px-2.5 text-ink-2" style={{ ...TD }}>{fmtDate(ms.billingDate)}</td>
                          <td className="py-2 px-2.5" style={{ ...TD }}><Badge bg={ss.bg} color={ss.color}>{ss.label}</Badge></td>
                          <td className="py-2 px-2.5" style={{ ...TD }}>
                            <div className="flex gap-2 justify-end items-center">
                              <button onClick={() => setModal(ms)} aria-label="Edit milestone" className="w-[34px] h-[34px] inline-flex items-center justify-center bg-brand-light border-0 rounded-lg text-brand cursor-pointer">
                                <Pencil size={16} />
                              </button>
                              <button onClick={() => setDeleting(ms)} aria-label="Delete milestone" className="w-[34px] h-[34px] inline-flex items-center justify-center bg-red-100 border-0 rounded-lg text-red-500 cursor-pointer">
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Card>
            )}
          </div>
        );
      })}

      {modal !== null && <MilestoneModal data={modal} phaseBudgetByPhase={phaseBudgetByPhase} isMobile={isMobile} onClose={() => setModal(null)} onSave={handleSave} />}
      {deleting && <ConfirmModal message={`Delete milestone "${deleting.name}"?`} onConfirm={handleDelete} onCancel={() => setDeleting(null)} />}
    </div>
  );
}

function MilestoneModal({ data, phaseBudgetByPhase, isMobile, onClose, onSave }: { data: Partial<Milestone>; phaseBudgetByPhase: Record<string, number>; isMobile: boolean; onClose: () => void; onSave: (f: Partial<Milestone>) => void }) {
  const [form, setForm] = useState<Partial<Milestone>>({ phase: 'Phase 1', name: '', percent: 0, amount: 0, phaseAmount: 0, dueDate: '', billingDate: '', notes: '', status: 'pending', ...data });
  const up = (k: string, v: string | number) => setForm(p => ({ ...p, [k]: v }));
  // Task whose progress the milestone follows (External Status · Key Milestone Tracker)
  const projectId = useStore(s => s.activeProject?.id) || data.projectId || '';
  const allTasks = tasksData.useList(projectId).data ?? [];
  const taskOptions = allTasks.filter(t => t.projectId === projectId).sort((a, b) => compareWbs(String(a.wbs || ''), String(b.wbs || '')));

  useEffect(() => {
    const phaseKey = form.phase || '';
    if (phaseKey && !form.phaseAmount && phaseBudgetByPhase[phaseKey]) {
      setForm(p => ({ ...p, phaseAmount: phaseBudgetByPhase[phaseKey] }));
    }
  }, [form.phase, phaseBudgetByPhase]);

  useEffect(() => {
    if (typeof form.percent === 'number' && form.phaseAmount && form.phaseAmount > 0) {
      setForm(p => ({ ...p, amount: Math.round((Number(p.phaseAmount) * Number(p.percent)) / 100) }));
    }
  }, [form.percent, form.phaseAmount]);

  const save = () => {
    try {
      const phaseKey = form.phase || '';
      const phaseBudget = phaseBudgetByPhase[phaseKey] ?? 0;
      const payload: Partial<Milestone> = {
        ...form,
        percent: Number(form.percent ?? 0),
        amount: Number(form.amount ?? 0),
        phaseAmount: phaseBudget > 0 ? (form.phaseAmount ? Number(form.phaseAmount ?? 0) : phaseBudget) : Number(form.phaseAmount ?? 0),
      };
      if (!payload.name?.trim() || !payload.phase?.trim()) {
        toast.error('Please enter phase and milestone name');
        return;
      }
      onSave(payload);
    } catch (err: any) {
      toast.error(err?.message || 'Invalid input');
    }
  };

  return (
    <Modal title={form.id ? 'Edit Milestone' : 'Add Milestone'} onClose={onClose} width={560}>
      <FormRow label="Phase" required>
        <Select value={form.phase ?? 'Phase 1'} onChange={v => {
            const budget = phaseBudgetByPhase[v] ?? 0;
            setForm(p => ({ ...p, phase: v, phaseAmount: budget || p.phaseAmount }));
          }}
          options={PHASES.map(p => ({ value: p, label: p }))} />
      </FormRow>
      <FormRow label="Milestone Name" required>
        <Input autoFocus value={form.name ?? ''} onChange={v => up('name', v)} placeholder="e.g. Project Kickoff" />
      </FormRow>
      <div className="grid gap-3" style={{ gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr 1fr' }}>
        {phaseBudgetByPhase[form.phase ?? ''] ? (
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-semibold text-ink-2">Phase Budget (฿)</label>
            <div className="text-[13px] font-bold text-ink">{fmtMoney(phaseBudgetByPhase[form.phase ?? ''] ?? 0)}</div>
          </div>
        ) : (
          <FormRow label="Phase Budget (฿)">
            <Input type="number" value={form.phaseAmount ?? 0} onChange={v => up('phaseAmount', Number(v))} placeholder="Total phase budget" />
          </FormRow>
        )}
        <FormRow label="% Value">
          <Input type="number" value={form.percent ?? 0} onChange={v => up('percent', Number(v))} placeholder="Percent" />
        </FormRow>
        <FormRow label="Amount (฿)">
          <Input type="number" value={form.amount ?? 0} onChange={v => up('amount', Number(v))} placeholder="Auto from phase budget" />
        </FormRow>
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr 1fr' }}>
        <FormRow label="Due Date">
          <Input type="date" value={form.dueDate ?? ''} onChange={v => up('dueDate', v)} placeholder="dd/mm/yyyy" />
        </FormRow>
        <FormRow label="Billing Date">
          <Input type="date" value={form.billingDate ?? ''} onChange={v => up('billingDate', v)} placeholder="dd/mm/yyyy" />
        </FormRow>
        <FormRow label="Status">
          <Select value={form.status ?? 'pending'} onChange={v => up('status', v)}
            options={[{ value: 'pending', label: 'Pending' }, { value: 'billed', label: 'Billed' }, { value: 'paid', label: 'Paid' }]} />
        </FormRow>
      </div>
      <FormRow label="Progress follows task">
        <select value={form.taskId || ''} onChange={e => setForm(p => ({ ...p, taskId: e.target.value || null }))} aria-label="Linked task"
          className="w-full h-[38px] border-[1.5px] border-line rounded-lg py-0 px-2.5 font-sans text-[13px] text-ink bg-white">
          <option value="">— None (Billed / Paid = complete) —</option>
          {taskOptions.map(t => <option key={t.id} value={t.id}>{'\u00A0\u00A0\u00A0'.repeat(Math.max(0, String(t.wbs || '').split('.').length - 1))}{t.wbs} {t.taskName}</option>)}
        </select>
        <div className="text-[11px] text-ink-3 mt-1">Used for progress and status on the External Status report (Key Milestone Tracker).</div>
      </FormRow>
      <FormRow label="Notes">
        <Textarea value={form.notes ?? ''} onChange={v => up('notes', v)} rows={2} placeholder="Additional notes…" />
      </FormRow>
      <div className="flex gap-2.5 justify-end mt-2">
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn onClick={save}>Save</Btn>
      </div>
    </Modal>
  );
}
