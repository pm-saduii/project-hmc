import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useStore } from '../../store';
import { useMasterCodes, useEffortLines } from '../../queries';
import { efforts as effortsData, tasks as tasksData } from '../../queries/projectData';
import { useAuth } from '../../contexts/AuthContext';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import { StatStrip, Card, Btn, Modal, FormRow, Input, Select, ConfirmModal, ProgressBar, C, TH, TD } from '../Common';
import { fmtMoney, fmtMonth } from '../../utils';
import type { Effort, Task } from '../../types';
import { reportedEfforts, standardLineOf } from '../../utils/budgetControl';
import BudgetLinesSection from './BudgetLinesSection';
import { format, addMonths, subMonths } from 'date-fns';

interface Props {
  projectId: string;
  extraActions?: React.ReactNode;
}
const NO_EFFORTS: Effort[] = [];
const NO_TASKS: Task[] = [];
const PHASE_OPTIONS = ['Phase 1', 'Phase 2', 'Phase 3', 'Phase 4', 'Phase 5'];

export default function EffortTab({ projectId, extraActions }: Props) {
  const { activeProject } = useStore();
  const effortLines = useEffortLines();
  const masterCodes = useMasterCodes();
  const tasks = tasksData.useList(projectId).data ?? NO_TASKS;
  const projectEfforts = effortsData.useList(projectId).data ?? NO_EFFORTS;
  const { create: createEffort, update: updateEffort, remove: deleteEffort } = effortsData.useMutations(projectId);
  const updateEffortMonthly = useCallback((id: string, month: string, manday: number) => effortsData.updateMonthly(projectId, id, month, manday), [projectId]);
  // Budget Control lines (template activities) vs. the older free-form lines, which stay until copied and deleted.
  const standardEfforts = projectEfforts.filter((e) => standardLineOf(e.module));
  const efforts = projectEfforts.filter((e) => !standardLineOf(e.module));
  const counted = reportedEfforts(projectEfforts);
  const permissions = useRolePermissions();
  const canEdit = permissions.getScreenAccess('effort') === 'full';
  const [copied, setCopied] = useState<Record<string, string>>({});
  const [deletingAll, setDeletingAll] = useState(false);
  const [modal, setModal]       = useState<Partial<Effort> | null>(null);
  const [phaseSummaryOpen, setPhaseSummaryOpen] = useState(false);
  const [deleting, setDeleting] = useState<Effort | null>(null);
  const [windowWidth, setWindowWidth] = useState<number>(typeof window !== 'undefined' ? window.innerWidth : 1024);
  const isMobile = windowWidth < 768;

  useEffect(() => {
  }, [projectId]);

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Build month columns: from 3 months before earliest entry to 3 months ahead
  const getMonths = (): string[] => {
    const allMonths = new Set<string>();
    efforts.forEach(e => Object.keys(e.monthly || {}).forEach(m => allMonths.add(m)));
    const sorted = [...allMonths].sort();
    if (sorted.length === 0) {
      // Default: current -2 to +3
      const now = new Date();
      return Array.from({ length: 6 }, (_, i) => format(addMonths(subMonths(now, 2), i), 'yyyy-MM'));
    }
    // Extend range ±1 month
    const first = format(subMonths(new Date(sorted[0] + '-01'), 0), 'yyyy-MM');
    const last  = format(addMonths(new Date(sorted[sorted.length - 1] + '-01'), 1), 'yyyy-MM');
    const result: string[] = [];
    let cur = new Date(first + '-01');
    const end = new Date(last + '-01');
    while (cur <= end) {
      result.push(format(cur, 'yyyy-MM'));
      cur = addMonths(cur, 1);
    }
    return result;
  };

  const months = getMonths();

  const phaseOptions = PHASE_OPTIONS.map((phase) => ({ value: phase, label: phase }));

  const phaseKey = (phase?: string) => (phase && PHASE_OPTIONS.includes(phase) ? phase : 'Phase 1');

  // Phase Summary Modal: group level-0 tasks by raw phase name, sum effortManday
  const taskPhaseGroups = useMemo(() => {
    const map: Record<string, number> = {};
    tasks.filter((t) => t.projectId === projectId && Number(t.level || 0) === 0).forEach((t) => {
      const phase = (t.phase || '').trim();
      if (!phase) return;
      map[phase] = (map[phase] || 0) + Number(t.effortManday || 0);
    });
    return map;
  }, [tasks, projectId]);

  const phaseSummaryRows = useMemo(() => {
    const taskPhaseCodes = masterCodes
      .filter((code) => code.codeType === 'task_phase')
      .sort((a, b) => a.codeKey.localeCompare(b.codeKey));

    const rankByPhase = new Map<string, number>();
    taskPhaseCodes.forEach((code, i) => {
      const codeValue = (code.codeValue || '').trim();
      const label = (code.label || '').trim();
      const codeKey = (code.codeKey || '').trim();
      if (codeValue) rankByPhase.set(codeValue, i);
      if (label && !rankByPhase.has(label)) rankByPhase.set(label, i);
      if (codeKey && !rankByPhase.has(codeKey)) rankByPhase.set(codeKey, i);
    });

    return Object.entries(taskPhaseGroups)
      .filter(([, md]) => md >= 0)
      .sort(([phaseA], [phaseB]) => {
        const rankA = rankByPhase.get(phaseA);
        const rankB = rankByPhase.get(phaseB);
        if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
        if (rankA !== undefined) return -1;
        if (rankB !== undefined) return 1;
        return phaseA.localeCompare(phaseB);
      });
  }, [taskPhaseGroups, masterCodes]);

  // Phases and totals from Efforts table only
  const phases = useMemo(() => {
    return PHASE_OPTIONS.filter((phase) => efforts.some((e) => phaseKey(e.phase) === phase));
  }, [efforts.length, efforts.map((e) => phaseKey(e.phase)).join('|')]);

  const phaseTotals = phases.reduce((acc, phase) => {
    const list = efforts.filter((e) => phaseKey(e.phase) === phase);
    const budgetManday = list.reduce((s, e) => s + (e.budgetManday || 0), 0);
    const usedManday = list.reduce((s, e) => s + Object.values(e.monthly || {}).reduce((a, v) => a + v, 0), 0);
    acc[phase] = {
      budgetAmount: list.reduce((s, e) => s + e.budgetAmount, 0),
      budgetManday,
      usedManday,
      remaining: budgetManday - usedManday,
    };
    return acc;
  }, {} as Record<string, { budgetAmount: number; budgetManday: number; usedManday: number; remaining: number }>);

  // Totals — all from Efforts table
  const tBudAmt  = counted.reduce((s, e) => s + e.budgetAmount, 0);
  const tBudMD   = counted.reduce((s, e) => s + (e.budgetManday || 0), 0);
  const tUsedMD  = counted.reduce((s, e) => s + Object.values(e.monthly || {}).reduce((a, v) => a + v, 0), 0);
  const tRem     = tBudMD - tUsedMD;
  const pct      = tBudMD > 0 ? Math.round((tUsedMD / tBudMD) * 100) : 0;

  // Mask amounts based on role permissions
  const displayBudgetAmt = permissions.getMaskedAmount(tBudAmt);

  // Budget Control exports to the company template by these standard lines.
  const missingStandard = effortLines.filter((l) => !standardEfforts.some((e) => standardLineOf(e.module, effortLines)?.code === l.code));

  // Columns of the Budget Control grid: project start → the later of plan end, this month and the last month with data.
  const currentMonth = format(new Date(), 'yyyy-MM');
  const budgetMonths = useMemo(() => {
    const dataMonths = standardEfforts.flatMap((e) => Object.keys(e.monthly || {})).sort();
    const start = activeProject?.startDate?.slice(0, 7) || dataMonths[0] || format(subMonths(new Date(), 2), 'yyyy-MM');
    const ends = [activeProject?.endDate?.slice(0, 7) || '', currentMonth, dataMonths[dataMonths.length - 1] || ''].filter(Boolean).sort();
    const end = ends[ends.length - 1];
    const out: string[] = [];
    for (let d = new Date(`${start}-01T00:00:00`); format(d, 'yyyy-MM') <= end && out.length < 48; d = addMonths(d, 1)) out.push(format(d, 'yyyy-MM'));
    return out;
  }, [activeProject?.startDate, activeProject?.endDate, standardEfforts.map((e) => Object.keys(e.monthly || {}).join(',')).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Add an old line's budget and monthly man-days onto a Budget Control line (the old line stays until deleted). */
  const copyInto = async (from: Effort, targetId: string) => {
    const target = standardEfforts.find((e) => e.id === targetId);
    if (!target) return;
    try {
      await updateEffort(target.id, { budgetManday: (Number(target.budgetManday) || 0) + (Number(from.budgetManday) || 0) });
      Object.entries(from.monthly || {}).forEach(([m, v]) => {
        if (Number(v)) updateEffortMonthly(target.id, m, (Number(target.monthly?.[m]) || 0) + Number(v));
      });
      setCopied((c) => ({ ...c, [from.id]: target.module }));
      toast.success(`Copied into "${target.module}". Delete the old line when you are done.`);
    } catch { toast.error('Could not copy'); }
  };
  const deleteAllOld = async () => {
    try {
      for (const e of efforts) await deleteEffort(e.id);
      toast.success('Previous effort lines deleted');
    } catch { toast.error('Could not delete every line'); }
    setDeletingAll(false);
  };
  const copySelect = (e: Effort) => (
    copied[e.id]
      ? <span title={`Copied into ${copied[e.id]}`} className="text-[11px] font-bold text-[#047857] whitespace-nowrap">Copied ✓</span>
      : (
        <select value="" disabled={!standardEfforts.length} onChange={(ev) => { if (ev.target.value) void copyInto(e, ev.target.value); }}
          aria-label={`Copy ${e.module} into a Budget Control line`} title={standardEfforts.length ? 'Copy into a Budget Control line' : 'Set up the Budget Control lines first'}
          className="h-[26px] max-w-[130px] border border-line rounded-md font-sans text-[11px] text-brand bg-white">
          <option value="">Copy to…</option>
          {standardEfforts.map((t) => <option key={t.id} value={t.id}>{t.module}</option>)}
        </select>
      )
  );
  const [addingStandard, setAddingStandard] = React.useState(false);
  const addStandardLines = async () => {
    setAddingStandard(true);
    try {
      for (const line of missingStandard) await createEffort({ projectId, module: line.name, budgetManday: 0, budgetAmount: 0 } as Partial<Effort>);
      toast.success(`${missingStandard.length} standard budget line(s) added — fill in their man-days`);
    } catch { toast.error('Could not add the standard lines'); }
    finally { setAddingStandard(false); }
  };

  const handleSave = async (form: Partial<Effort>) => {
    try {
      if (form.id) { await updateEffort(form.id, form); toast.success('Task updated'); }
      else         { await createEffort({ ...form, projectId }); toast.success('Task added'); }
      setModal(null);
    } catch { toast.error('Failed to save'); }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try { await deleteEffort(deleting.id); toast.success('Deleted'); }
    catch { toast.error('Failed to delete'); }
    setDeleting(null);
  };

  // Debounced monthly update
  const handleMonthly = useCallback((id: string, month: string, val: string) => {
    const manday = Number(val) || 0;
    updateEffortMonthly(id, month, manday);
  }, [updateEffortMonthly]);

  return (
    <div className="p-6">
      {/* Summary */}
      <StatStrip items={[
        { label: 'Budget Amount', value: `฿${fmtMoney(displayBudgetAmt)}`, color: C.primary, icon: '💼' },
        { label: 'Budget Manday', value: `${tBudMD} MD`,  color: C.blue,  icon: '📅' },
        { label: 'Used Manday',   value: `${tUsedMD} MD`, color: C.amber, icon: '⚡' },
        { label: 'Remaining',     value: `${tRem} MD`,    color: tRem < 0 ? C.red : C.green, icon: tRem < 0 ? '⚠️' : '✅' },
      ]} />

      {/* Utilization bar — one compact line */}
      <div className="flex items-center gap-2.5 mb-3.5 text-[11px]">
        <span className="font-semibold text-ink-2 whitespace-nowrap">Manday Utilization</span>
        <div className="flex-1 min-w-20">
          <ProgressBar value={pct} color={pct > 90 ? C.red : pct > 70 ? C.amber : C.primary} height={6} />
        </div>
        <span className="font-bold whitespace-nowrap" style={{ color: pct > 90 ? C.red : pct > 70 ? C.amber : C.primary }}>
          {pct}% — {tUsedMD} / {tBudMD} MD
        </span>
      </div>

      <div className="mb-6">
        <BudgetLinesSection
          lines={standardEfforts}
          months={budgetMonths}
          currentMonth={currentMonth}
          canEdit={canEdit}
          missingCount={missingStandard.length}
          adding={addingStandard}
          onAddMissing={() => void addStandardLines()}
          onBudget={(e, v) => { void updateEffort(e.id, { budgetManday: v }).catch(() => toast.error('Could not save')); }}
          onMonthly={(e, m, v) => updateEffortMonthly(e.id, m, v)}
        />
      </div>

      <div className="flex items-end justify-between gap-3 flex-wrap mb-3">
        <div className="flex-[1_1_320px]">
          <h3 className="m-0 text-[16px] font-bold text-ink">Previous effort lines</h3>
          <div className="text-[13px] text-ink-2">
            {efforts.length
              ? 'Your existing data, unchanged. Use "Copy to…" on each line to move its budget and man-days into a Budget Control line above, then delete the old lines.'
              : 'No previous lines — everything is in the Budget Control lines above.'}
          </div>
        </div>
        {canEdit && efforts.length > 0 && (
          <Btn variant="danger" small onClick={() => setDeletingAll(true)}>Delete all previous lines</Btn>
        )}
      </div>

      <div className="flex justify-end mb-3" style={{ flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? 10 : 0 }}>
        <div className="flex gap-2" style={{ width: isMobile ? '100%' : 'auto' }}>
          {extraActions}
          <Btn variant="ghost" onClick={() => setPhaseSummaryOpen(true)} small style={{ width: isMobile ? '100%' : 'auto' }}>Phase Summary</Btn>
          <Btn onClick={() => setModal({})} small style={{ width: isMobile ? '100%' : 'auto' }}><Plus size={14} /> Add Task</Btn>
        </div>
      </div>

      {/* Effort grid */}
      {efforts.length === 0 ? (
        <Card style={{ padding: 40, textAlign: 'center', color: C.text3 }}>
          No previous effort lines.
        </Card>
      ) : (
        phases.map((phase) => {
          const phaseEfforts = efforts.filter((e) => phaseKey(e.phase) === phase);
          const totals = phaseTotals[phase];
          const displayPhaseBudgetAmount = permissions.getMaskedAmount(totals.budgetAmount);
          return (
            <div key={phase} style={{ marginBottom: isMobile ? 18 : 24 }}>
              <div className="flex justify-between gap-2.5 mb-3" style={{ flexDirection: isMobile ? 'column' : 'row', alignItems: isMobile ? 'flex-start' : 'center' }}>
                <div>
                  <div className="text-[13px] font-bold text-ink mb-1">{phase}</div>
                  <div className="text-[13px] text-ink-2">
                    Budget {totals.budgetManday} MD • Used {totals.usedManday} MD • Remaining {totals.remaining} MD
                  </div>
                </div>
                <div className="flex gap-2.5 flex-wrap">
                  <div className="text-[13px] text-ink-2">฿{fmtMoney(displayPhaseBudgetAmount)}</div>
                  <div className="text-[13px] text-ink-2">{phaseEfforts.length} tasks</div>
                </div>
              </div>
              {isMobile ? (
                <div className="grid gap-3">
                  {phaseEfforts.map((e) => {
                    const used = Object.values(e.monthly || {}).reduce((s, v) => s + v, 0);
                    const rem  = e.budgetManday - used;
                    return (
                      <Card key={e.id} style={{ padding: 14 }}>
                        <div className="flex justify-between gap-2.5 items-start mb-3">
                          <div className="min-w-0">
                            <div className="text-[13px] font-bold text-ink mb-1">{e.module || <span className="text-red-500 italic" title="This line lost its name in an earlier save. Copy it into the right Budget Control line, then delete it.">(no name)</span>}</div>
                            <div className="text-[13px] text-ink-2">{e.budgetManday} MD • ฿{fmtMoney(permissions.getMaskedAmount(e.budgetAmount))}</div>
                          </div>
                          <div className="flex gap-1.5 items-center">
                            {canEdit && copySelect(e)}
                            <button onClick={() => setModal(e)} className="w-[34px] h-[34px] inline-flex items-center justify-center bg-brand-light border-0 rounded-lg text-brand cursor-pointer">
                              <Pencil size={16} />
                            </button>
                            <button onClick={() => setDeleting(e)} className="w-[34px] h-[34px] inline-flex items-center justify-center bg-red-100 border-0 rounded-lg text-red-500 cursor-pointer">
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-[1fr_1fr] gap-2.5 mb-3">
                          <div className="bg-page-2 rounded-[10px] p-2.5">
                            <div className="text-[11px] text-ink-2 mb-1">Used MD</div>
                            <div className="text-[13px] font-bold text-amber-500">{used}</div>
                          </div>
                          <div className="bg-page-2 rounded-[10px] p-2.5">
                            <div className="text-[11px] text-ink-2 mb-1">Remaining</div>
                            <div className="text-[13px] font-bold" style={{ color: rem < 0 ? C.red : C.green }}>{rem}</div>
                          </div>
                        </div>
                        <div className="grid grid-cols-[repeat(auto-fit,_minmax(100px,_1fr))] gap-2">
                          {months.map(mo => (
                            <div key={mo} className="bg-white border border-line rounded-[10px] p-2.5 min-h-[72px]">
                              <div className="text-[11px] font-bold text-ink-2 mb-1.5">{fmtMonth(mo)}</div>
                              <input
                                type="number" min={0}
                                value={(e.monthly || {})[mo] || ''}
                                onChange={ev => handleMonthly(e.id, mo, ev.target.value)}
                                placeholder="—"
                                className="w-full text-center border border-line rounded-lg py-1.5 px-1.5 font-sans text-[13px] text-ink outline-none" style={{ background: ((e.monthly || {})[mo] > 0) ? C.amberBg : C.white }}
                                onFocus={ev => ev.target.style.borderColor = C.primary}
                                onBlur={ev  => ev.target.style.borderColor = C.border}
                              />
                            </div>
                          ))}
                        </div>
                      </Card>
                    );
                  })}
                </div>
              ) : (
                <Card style={{ overflowX: 'auto' }}>
                  <table className="w-full min-w-[800px]" style={{ borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                    <colgroup>
                      <col className="w-[160px]" />
                      <col className="w-[110px]" />
                      <col className="w-20" />
                      {months.map(mo => <col key={mo} className="w-[72px]" />)}
                      <col className="w-20" />
                      <col className="w-[90px]" />
                      <col className="w-[210px]" />
                    </colgroup>
                    <thead>
                      <tr className="bg-page">
                        <th style={{ ...TH }}>Task</th>
                        <th style={{ ...TH }}>Budget (฿)</th>
                        <th className="text-center" style={{ ...TH }}>Budget MD</th>
                        {months.map(mo => (
                          <th key={mo} className="bg-brand-light text-brand text-center" style={{ ...TH }}>
                            {fmtMonth(mo)}
                          </th>
                        ))}
                        <th className="bg-[#FFFBEB] text-amber-500 text-center" style={{ ...TH }}>Used MD</th>
                        <th className="bg-[#F0FDF4] text-emerald-500 text-center" style={{ ...TH }}>Remaining</th>
                        <th style={{ ...TH }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {phaseEfforts.map((e, i) => {
                        const used = Object.values(e.monthly || {}).reduce((s, v) => s + v, 0);
                        const rem  = e.budgetManday - used;
                        return (
                          <tr key={e.id} style={{ background: i % 2 === 0 ? C.white : C.bg }}>
                            <td className="font-semibold" style={{ ...TD }}>{e.module || <span className="text-red-500 italic" title="This line lost its name in an earlier save. Copy it into the right Budget Control line, then delete it.">(no name)</span>}</td>
                            <td className="font-sans text-brand font-semibold" style={{ ...TD }}>฿{fmtMoney(permissions.getMaskedAmount(e.budgetAmount))}</td>
                            <td className="text-center font-bold text-blue-500" style={{ ...TD }}>{e.budgetManday}</td>
                            {months.map(mo => (
                              <td key={mo} className="text-center py-1.5 px-1.5" style={{ ...TD }}>
                                <input
                                  type="number" min={0}
                                  value={(e.monthly || {})[mo] || ''}
                                  onChange={ev => handleMonthly(e.id, mo, ev.target.value)}
                                  placeholder="—"
                                  className="w-[54px] text-center border border-line rounded-md py-1 px-1 font-sans text-[13px] text-ink outline-none" style={{ background: ((e.monthly || {})[mo] > 0) ? C.amberBg : C.white }}
                                  onFocus={ev => ev.target.style.borderColor = C.primary}
                                  onBlur={ev  => ev.target.style.borderColor = C.border}
                                />
                              </td>
                            ))}
                            <td className="text-center font-bold text-amber-500 bg-[#FFFBEB]" style={{ ...TD }}>{used}</td>
                            <td className="text-center font-bold" style={{ ...TD, color: rem < 0 ? C.red : C.green, background: rem < 0 ? '#FFF1F2' : '#F0FDF4' }}>{rem}</td>
                            <td style={TD}>
                              <div className="flex gap-[5px] items-center">
                                {canEdit && copySelect(e)}
                                <button onClick={() => setModal(e)} className="bg-brand-light border-0 rounded-md py-1 px-2.5 text-[11px] text-brand cursor-pointer font-semibold">
                                  <Pencil size={11} />
                                </button>
                                <button onClick={() => setDeleting(e)} className="bg-red-100 border-0 rounded-md py-1 px-2.5 text-[11px] text-red-500 cursor-pointer font-semibold">
                                  <Trash2 size={11} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}

                      {phaseEfforts.length > 0 && (
                        <tr className="bg-page-2 border-t-2 border-t-line-strong">
                          <td className="font-extrabold" style={{ ...TD }}>TOTAL</td>
                          <td className="font-sans font-bold text-brand" style={{ ...TD }}>฿{fmtMoney(permissions.getMaskedAmount(totals.budgetAmount))}</td>
                          <td className="text-center font-bold text-blue-500" style={{ ...TD }}>{totals.budgetManday}</td>
                          {months.map(mo => {
                            const sum = phaseEfforts.reduce((s, e) => s + ((e.monthly || {})[mo] || 0), 0);
                            return (
                              <td key={mo} className="text-center font-bold" style={{ ...TD, color: sum > 0 ? C.amber : C.text3 }}>
                                {sum || '—'}
                              </td>
                            );
                          })}
                          <td className="text-center font-extrabold text-amber-500" style={{ ...TD }}>{totals.usedManday}</td>
                          <td className="text-center font-extrabold" style={{ ...TD, color: totals.remaining < 0 ? C.red : C.green }}>{totals.remaining}</td>
                          <td style={TD} />
                        </tr>
                      )}
                    </tbody>
                  </table>
                </Card>
              )}
            </div>
          );
        })
      )}

      {modal !== null && <EffortModal data={modal} phaseOptions={phaseOptions} isMobile={isMobile} onClose={() => setModal(null)} onSave={handleSave} />}
      {phaseSummaryOpen && (
        <Modal title="Planned Manday by Phase" onClose={() => setPhaseSummaryOpen(false)} width={420}>
          {phaseSummaryRows.map(([phase, md]) => (
              <div key={phase} className="flex justify-between items-center py-2.5 px-0 border-b border-b-line">
                <span className="text-[13px] text-ink font-semibold">{phase}</span>
                <span className="text-[13px] text-brand font-bold">{md} MD</span>
              </div>
            ))}
          {phaseSummaryRows.length === 0 && (
            <div className="py-4 px-0 text-center text-ink-3 text-[13px]">No effort manday data in tasks</div>
          )}
          <div className="flex justify-between items-center pt-3 mt-2 border-t-2 border-t-line-strong">
            <span className="text-[13px] text-ink font-bold">TOTAL</span>
            <span className="text-[13px] text-brand font-extrabold">{Object.values(taskPhaseGroups).reduce((s, v) => s + v, 0)} MD</span>
          </div>
        </Modal>
      )}
      {deletingAll && <ConfirmModal message={`Delete all ${efforts.length} previous effort line(s)? Make sure each one was copied into the Budget Control lines first. This cannot be undone.`} onConfirm={() => void deleteAllOld()} onCancel={() => setDeletingAll(false)} />}
      {deleting && <ConfirmModal message={`Delete task "${deleting.module}"?`} onConfirm={handleDelete} onCancel={() => setDeleting(null)} />}
    </div>

  );
}

// ── Effort Modal ──────────────────────────────────────────────────────────────
function EffortModal({ data, phaseOptions, isMobile, onClose, onSave }: { data: Partial<Effort>; phaseOptions: { value: string; label: string }[]; isMobile: boolean; onClose: () => void; onSave: (f: Partial<Effort>) => void }) {
  const [form, setForm] = useState<Partial<Effort>>({ phase: phaseOptions[0]?.value ?? 'Phase 1', module: '', budgetAmount: 0, budgetManday: 0, ...data });
  const up = (k: string, v: string | number) => setForm(p => ({ ...p, [k]: v }));
  return (
    <Modal title={form.id ? 'Edit Task' : 'Add Task'} onClose={onClose} width={440}>
      <FormRow label="Task Name" required>
        <Input autoFocus value={form.module ?? ''} onChange={v => up('module', v)} placeholder="e.g. Frontend Development" />
      </FormRow>
      <FormRow label="Phase" required>
        <Select
          value={phaseOptions.some((o) => o.value === form.phase) ? String(form.phase) : (phaseOptions[0]?.value ?? 'Phase 1')}
          onChange={v => up('phase', v)}
          options={phaseOptions}
        />
      </FormRow>
      <div className="grid gap-3" style={{ gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr' }}>
        <FormRow label="Budget Manday">
          <Input type="number" value={form.budgetManday ?? 0} onChange={v => {
              const md = Number(v) || 0;
              setForm(p => ({ ...p, budgetManday: md, budgetAmount: md * 15000 }));
            }} />
        </FormRow>
        <FormRow label="Budget Amount (฿)">
          <Input type="number" value={form.budgetAmount ?? 0} onChange={v => up('budgetAmount', Number(v))} />
        </FormRow>
      </div>
      <div className="flex gap-2.5 justify-end mt-2">
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn onClick={() => {
          if (!form.module?.trim()) return toast.error('Please enter task name');
          const normalizedPhase = phaseOptions.some((o) => o.value === form.phase) ? String(form.phase) : (phaseOptions[0]?.value ?? 'Phase 1');
          onSave({ ...form, phase: normalizedPhase });
        }}>Save</Btn>
      </div>
    </Modal>
  );
}
