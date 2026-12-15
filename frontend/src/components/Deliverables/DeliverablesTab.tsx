import { changeRequests as crData, issues as issuesData, members as membersData, milestones as msData, risks as risksData, tasks as tasksData, useProjectMembers } from '../../queries/projectData';
import { cx } from '../../utils/cx';
import React from 'react';
import toast from 'react-hot-toast';
import { BookOpen, CheckCircle2, Link2, ListPlus, Wand2, ChevronDown, ChevronRight, CircleDot, FileBarChart, FileDown, FileText, LayoutGrid, List, Lock, PenLine, Presentation, Repeat, Timer, Wallet } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { FormModal, tw } from '../Admin/AdminUi';
import { projectPath } from '../../utils/projectRoutes';
import SignoffFormModal from '../Documents/SignoffFormModal';
import MethodBoard from '../Methodology/MethodBoard';
import { CreateTasksModal, GateChecks, LinkCell, LinkTasksModal, TaskCell } from './DeliverableParts';
import { useStore } from '../../store';
import { supabase } from '../../services/supabase';
import { taskApi } from '../../services/api';
import type { SignoffForm } from '../../utils/companyDocs';
import type { Task } from '../../types';
import { Btn, C, Input, Modal } from '../Common';
import { compareWbs, fmtDate } from '../../utils';
import { useAuth } from '../../contexts/AuthContext';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import {
  OWNER_INFO, STATUS_INFO, currentPhase, hasGate, isComplete, methodologyApi, statusesFor, subtreeProgress,
  type DeliverableStatus, type MethodDeliverable, type Methodology, type Owner, type PhaseGate, type ProjectDeliverable,
} from '../../services/methodology';
import { useProjectAccess } from '../../services/access';
import { fetchMethodology, qk, queryClient } from '../../queries';

const today = () => new Date().toISOString().slice(0, 10);

/** Project › Methodology: the company methodology as a board (phases → steps → deliverables → gate), quick tools, and a list view. */
const NO_TASKS: Task[] = [];

export default function DeliverablesTab({ projectId }: { projectId: string }) {
  const { profile } = useAuth();
  const permissions = useRolePermissions();
  const canWrite = permissions.getScreenAccess('checklists') === 'full';
  const access = useProjectAccess(projectId);
  const canManage = !!access?.canManage;
  const isClient = profile?.role === 'client';
  const [method, setMethod] = React.useState<Methodology | null>(null);
  const [state, setState] = React.useState<Record<string, ProjectDeliverable>>({});
  const [gates, setGates] = React.useState<PhaseGate[]>([]);
  const [open, setOpen] = React.useState<Record<string, boolean>>({});
  const [error, setError] = React.useState('');
  const [gateBusy, setGateBusy] = React.useState('');
  const [confirmGate, setConfirmGate] = React.useState<{ phaseId: string; pass: boolean } | null>(null);
  // Passing the Go-Live gate: warn when the Go-live Checklist is not ready (warning only).
  const [goLiveWarn, setGoLiveWarn] = React.useState('');
  React.useEffect(() => {
    setGoLiveWarn('');
    if (!confirmGate?.pass) return;
    const phase = method?.phases.find((p) => p.id === confirmGate.phaseId);
    if (!phase || !/go.?live/i.test(phase.name)) return;
    let alive = true;
    void import('../../services/goLive').then(async ({ goLiveApi, readiness }) => {
      const r = readiness(await goLiveApi.items(projectId));
      if (alive && !r.ready) setGoLiveWarn(r.fails || r.readinessOpen
        ? `Go-live Checklist is not ready: ${r.readinessOpen} readiness check(s) open, ${r.fails} failed.`
        : 'Go-live Checklist has not been filled in yet.');
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [confirmGate, method, projectId]);
  const [signoffFor, setSignoffFor] = React.useState<MethodDeliverable | null>(null);
  const [view, setView] = React.useState<'board' | 'list'>('board');
  const [stepOpen, setStepOpen] = React.useState<string | null>(null);
  const navigate = useNavigate();
  const activeProject = useStore((s) => s.activeProject);
  const members = useProjectMembers(projectId);
  // Tasks of this project, for linking deliverables to the plan
  const allTasks = tasksData.useList(projectId).data ?? NO_TASKS;
  const updateTask = tasksData.useMutations(projectId).update;
  const tasks = React.useMemo(() => allTasks.filter((t) => t.projectId === projectId)
    .sort((a, b) => compareWbs(String(a.wbs || ''), String(b.wbs || '')) || (a.sortOrder ?? 0) - (b.sortOrder ?? 0)), [allTasks, projectId]);
  const [finishTask, setFinishTask] = React.useState<{ task: Task; date: string; deliverable: string } | null>(null);
  const [matching, setMatching] = React.useState(false);
  const [creating, setCreating] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const [m, s] = await Promise.all([fetchMethodology(), methodologyApi.projectState(projectId)]);
      void queryClient.invalidateQueries({ queryKey: qk.phaseGates }); // gates may have changed here; other screens refetch
      setMethod(m);
      setState(Object.fromEntries(s.deliverables.map((d) => [d.deliverableId, d])));
      setGates(s.gates);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load deliverables');
    }
  }, [projectId]);
  React.useEffect(() => { void load(); }, [load]);

  const phases = (method?.phases || []).filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const current = currentPhase(phases, gates);
  React.useEffect(() => {
    if (current) setOpen((o) => (Object.keys(o).length ? o : { [current.id]: true }));
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) {
    return <div className="p-6 text-[13px] text-red-500 font-sans">{/relation|schema cache/i.test(error) ? 'Deliverables are not set up yet: run the migration 2026-11-27-methodology-and-budget-control.sql.' : error}</div>;
  }
  if (!method) return <div className="p-6 text-[13px] text-ink-2 font-sans">Loading…</div>;

  const deliverablesOf = (phaseId: string) => method.deliverables
    .filter((d) => d.active && d.phaseId === phaseId && !(isClient && d.internalOnly))
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const statusOf = (d: MethodDeliverable): DeliverableStatus => state[d.id]?.status || 'planned';
  const passed = (phaseId: string) => gates.some((g) => g.phaseId === phaseId && g.status === 'passed');
  const gateOf = (phaseId: string) => gates.find((g) => g.phaseId === phaseId);
  const stepName = (id: string | null) => method.steps.find((s) => s.id === id)?.name || '';

  const save = async (d: MethodDeliverable, patch: Partial<ProjectDeliverable>) => {
    const prev = state[d.id];
    const next: ProjectDeliverable = {
      projectId, deliverableId: d.id, status: prev?.status || 'planned', owner: prev?.owner ?? null, dueDate: prev?.dueDate ?? null,
      completedDate: prev?.completedDate ?? null, link: prev?.link || '', notes: prev?.notes || '', updatedAt: prev?.updatedAt || '', ...patch,
    };
    setState((s) => ({ ...s, [d.id]: next }));
    try {
      await methodologyApi.saveDeliverableState(projectId, d.id, {
        status: next.status, owner: next.owner, dueDate: next.dueDate || null, completedDate: next.completedDate || null, link: next.link, notes: next.notes,
        ...('taskId' in patch ? { taskId: next.taskId || null } : {}),
      });
      return true;
    } catch (e) {
      setState((s) => ({ ...s, [d.id]: prev as ProjectDeliverable }));
      const msg = e instanceof Error ? e.message : 'Could not save';
      toast.error(/task_id/i.test(msg) ? 'Run the migration 2026-12-02-deliverable-task-link.sql to link tasks.' : msg);
      return false;
    }
  };
  const taskOf = (d: MethodDeliverable): Task | null => {
    const id = state[d.id]?.taskId;
    return id ? tasks.find((t) => t.id === id) || null : null;
  };
  /** Due date: the linked task's end date, else the date typed here. */
  const dueOf = (d: MethodDeliverable) => taskOf(d)?.endDate || state[d.id]?.dueDate || '';
  /** Finish date of the linked task once it is done (actual finish, else its end date). */
  const taskFinishOf = (d: MethodDeliverable): string => {
    const t = taskOf(d);
    if (!t || !(t.status === 'Done' || (Number(t.percentComplete) || 0) >= 100)) return '';
    return String(t.actualFinish || t.endDate || '').slice(0, 10);
  };
  /** Completed date: the linked task's finish date when the task is done, else the date typed here. */
  const completedOf = (d: MethodDeliverable) => taskFinishOf(d) || state[d.id]?.completedDate || '';
  /** The phase's main task in the plan and how far the tasks under it are. */
  const phaseTaskOf = (phaseId: string): Task | null => {
    const id = gates.find((g) => g.phaseId === phaseId)?.taskId;
    return id ? tasks.find((t) => t.id === id) || null : null;
  };
  const phaseTasks = (phaseId: string) => { const t = phaseTaskOf(phaseId); return t ? subtreeProgress(t.id, tasks) : null; };
  /** Ready to pass: every deliverable complete and every task under the phase done. */
  const gateReady = (phaseId: string) => deliverablesOf(phaseId).every((d) => isComplete(statusOf(d))) && (phaseTasks(phaseId)?.open.length ?? 0) === 0;
  const changeStatus = async (d: MethodDeliverable, status: DeliverableStatus) => {
    const done = isComplete(status) && status !== 'not_required';
    const date = done ? (taskFinishOf(d) || state[d.id]?.completedDate || today()) : null;
    const ok = await save(d, { status, completedDate: date });
    // Signed / final: offer to close the linked task too
    const task = taskOf(d);
    if (ok && done && date && task && task.status !== 'Done' && canWrite) setFinishTask({ task, date, deliverable: d.shortName || d.name });
  };

  const setGate = async (phaseId: string, pass: boolean) => {
    setGateBusy(phaseId);
    try {
      await methodologyApi.setGate(projectId, phaseId, pass ? 'passed' : 'open');
      toast.success(pass ? 'Phase gate passed' : 'Phase gate reopened');
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update the gate');
    } finally { setGateBusy(''); setConfirmGate(null); }
  };

  const cell: React.CSSProperties = { padding: '8px 10px', borderBottom: `1px solid ${C.border}`, fontSize: 13, color: C.text, verticalAlign: 'middle' };
  const head: React.CSSProperties = { ...cell, fontSize: 11, fontWeight: 700, color: C.text2, background: '#F8FAFC', textAlign: 'left', whiteSpace: 'nowrap' };

  // ── Board helpers ─────────────────────────────────────────────────────────
  const stepsOf = (phaseId: string) => method.steps.filter((x) => x.phaseId === phaseId).sort((a, b) => a.sortOrder - b.sortOrder);
  const deliverablesOfStep = (stepId: string) => method.deliverables
    .filter((d) => d.active && d.stepId === stepId && !(isClient && d.internalOnly)).sort((a, b) => a.sortOrder - b.sortOrder);
  const stepState = (phaseId: string, stepId: string): 'done' | 'current' | 'upcoming' => {
    const list = deliverablesOfStep(stepId);
    if (passed(phaseId) || (list.length && list.every((d) => isComplete(statusOf(d))))) return 'done';
    if (current?.id === phaseId || list.some((d) => statusOf(d) !== 'planned')) return 'current';
    return 'upcoming';
  };
  const signoffs = method.deliverables.filter((d) => d.active && d.requiresSignoff);
  const tools: { key: string; label: string; sub: string; icon: React.ReactNode; run: () => void; show?: boolean }[] = [
    { key: 'ppt', label: 'Weekly status', sub: 'PowerPoint', icon: <Presentation size={18} />, run: () => {
      if (!activeProject) return;
      void Promise.all([import('../../utils/statusPptx'), risksData.fetch(projectId), issuesData.fetch(projectId), crData.fetch(projectId), msData.fetch(projectId), membersData.fetch(projectId), tasksData.fetch(projectId)]).then(([{ downloadWeeklyStatus }, projectRisks, projectIssues, projectCRs, projectMilestones, projectMembers, projectTasks]) => downloadWeeklyStatus({ project: activeProject, tasks: projectTasks, milestones: projectMilestones,
        issues: projectIssues, risks: projectRisks, changeRequests: projectCRs, members: projectMembers }))
        .catch((e) => toast.error(e instanceof Error ? e.message : 'Could not create the PowerPoint'));
    } },
    { key: 'onepage', label: 'Monthly report', sub: 'One Page', icon: <FileBarChart size={18} />, run: () => navigate(projectPath(projectId, 'onepage')) },
    { key: 'budget', label: 'Budget Control', sub: 'Monthly, by the 5th', icon: <Wallet size={18} />, run: () => navigate('/budget'), show: !!access?.canViewBudget },
    { key: 'cr', label: 'Change request', sub: 'CR form (Word)', icon: <Repeat size={18} />, run: () => navigate(projectPath(projectId, 'cr')) },
    { key: 'effort', label: 'Man-days', sub: 'Effort & budget lines', icon: <Timer size={18} />, run: () => navigate(projectPath(projectId, 'effort')) },
    { key: 'guide', label: 'Methodology guide', sub: 'Steps & templates', icon: <BookOpen size={18} />, run: () => navigate('/methodology') },
  ];
  const openStep = stepOpen ? method.steps.find((x) => x.id === stepOpen) || null : null;

  /** One deliverable row: name, owner, status, dates, document link (used by the list and the step dialog). */
  const rowOf = (d: MethodDeliverable) => {
                        const st = state[d.id];
                        const status = statusOf(d);
                        const owner = (st?.owner || d.owner) as Owner;
                        const info = STATUS_INFO[status];
                        return (
                          <tr key={d.id}>
                            <td style={cell}>
                              <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                                {d.name}
                                {d.requiresSignoff && <span title="Needs the customer's signature" className="inline-flex items-center gap-[3px] text-[11px] font-semibold text-[#047857] bg-emerald-100 py-0 px-1.5 rounded-full"><PenLine size={11} />Sign-off</span>}
                                {d.internalOnly && <span title="Internal — not shared with the customer" className="inline-flex items-center gap-[3px] text-[11px] font-semibold text-ink-2 bg-page-2 py-0 px-1.5 rounded-full"><Lock size={11} />Internal</span>}
                              </div>
                              <div className="text-[11px] text-ink-3 flex gap-2 flex-wrap mt-0.5">
                                {stepName(d.stepId) && <span>{stepName(d.stepId)}</span>}
                                {d.format && <span>· {d.format}</span>}
                                {d.templateUrl && <a href={d.templateUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-[3px] text-brand font-semibold"><FileDown size={11} />Template</a>}
                                {d.requiresSignoff && activeProject && (
                                  <button type="button" onClick={() => setSignoffFor(d)} title="Fill in the company sign-off form and download it as Word"
                                    className="inline-flex items-center gap-[3px] border-0 bg-transparent p-0 text-brand font-semibold font-sans text-[11px] cursor-pointer">
                                    <FileText size={11} />Sign-off form
                                  </button>
                                )}
                              </div>
                            </td>
                            <td style={cell}>
                              {canWrite ? (
                                <select value={owner} onChange={(e) => void save(d, { owner: e.target.value as Owner })} aria-label={`${d.name} owner`} className={cx(tw.input)} style={{ color: OWNER_INFO[owner].fg }}>
                                  {(Object.keys(OWNER_INFO) as Owner[]).map((o) => <option key={o} value={o}>{OWNER_INFO[o].label}</option>)}
                                </select>
                              ) : <span className="text-[11px] font-bold py-px px-2 rounded-full" style={{ background: OWNER_INFO[owner].bg, color: OWNER_INFO[owner].fg }}>{owner}</span>}
                            </td>
                            <td style={cell}>
                              {canWrite ? (
                                <select value={status} onChange={(e) => void changeStatus(d, e.target.value as DeliverableStatus)} aria-label={`${d.name} status`}
                                  className={cx(tw.input, '!w-full !font-semibold !border-transparent')} style={{ background: info.bg, color: info.fg }}>
                                  {statusesFor(d).map((s) => <option key={s} value={s}>{STATUS_INFO[s].label}</option>)}
                                </select>
                              ) : <span className="text-[11px] font-bold py-0.5 px-2 rounded-full" style={{ background: info.bg, color: info.fg }}>{info.label}</span>}
                              {taskOf(d) && status !== 'not_required' && (
                                <span className="block text-[11px] text-ink-3 mt-0.5"
                                  title="Follows the linked task: 0% Planned · 1–99% Draft · Done Final / Signed. Client review and Not required are kept.">
                                  auto from task
                                </span>
                              )}
                            </td>
                            <td style={cell}>
                              {/* Linking sets the status from the task (database trigger): reload to show it. */}
                              <TaskCell task={taskOf(d)} tasks={tasks} editable={canWrite} label={d.name} onChange={(taskId) => void save(d, { taskId }).then((ok) => { if (ok) void load(); })} />
                            </td>
                            <td style={cell}>
                              {taskOf(d)?.endDate
                                ? <span title="From the linked task — change it in Tasks">{fmtDate(taskOf(d)!.endDate)}<span className="block text-[11px] text-ink-3">from task</span></span>
                                : canWrite
                                  ? <Input type="date" value={st?.dueDate || ''} onChange={(v) => void save(d, { dueDate: v || null })} aria-label={`${d.name} due date`} style={{ minWidth: 130 }} />
                                  : fmtDate(st?.dueDate || '')}
                            </td>
                            <td style={cell}>
                              {taskFinishOf(d)
                                ? <span title="Finish date of the linked task — change it in Tasks">{fmtDate(taskFinishOf(d))}<span className="block text-[11px] text-ink-3">from task</span></span>
                                : canWrite
                                  ? <Input type="date" value={st?.completedDate || ''} onChange={(v) => void save(d, { completedDate: v || null })} aria-label={`${d.name} completed date`} style={{ minWidth: 130 }} />
                                  : fmtDate(st?.completedDate || '')}
                            </td>
                            <td style={cell}>
                              <LinkCell value={st?.link || ''} editable={canWrite} onSave={(link) => void save(d, { link })} label={d.name} />
                            </td>
                          </tr>
                        );
  };

  return (
    <div className="pt-4 px-6 pb-8 flex flex-col gap-4 font-sans">
      {/* Title, view switch */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex-1 min-w-[220px]">
          <div className="text-[16px] font-bold text-ink">Project methodology</div>
          <div className="text-[13px] text-ink-2">{current ? <>Now in <strong className="text-[#0A3F68]">{current.name}</strong>{hasGate(current) && !passed(current.id) && gateReady(current.id) && <span className="text-[#047857] font-semibold"> · gate ready to pass</span>}</> : 'All phases passed'}</div>
        </div>
        {canWrite && (
          <Btn small variant="outline" onClick={() => setCreating(true)} title="Add tasks to the plan for the methodology phases, steps and deliverables"><ListPlus size={14} className="mr-1.5" />Create tasks</Btn>
        )}
        {canWrite && tasks.length > 0 && (
          <Btn small variant="outline" onClick={() => setMatching(true)} title="Link deliverables to tasks in the plan"><Wand2 size={14} className="mr-1.5" />Link tasks</Btn>
        )}
        <div role="group" aria-label="View" className="inline-flex border border-line rounded-lg overflow-hidden">
          {([['board', 'Board', <LayoutGrid key="b" size={14} />], ['list', 'List', <List key="l" size={14} />]] as const).map(([key, label, icon]) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}
              className="inline-flex items-center gap-1.5 h-8 py-0 px-3 border-0 cursor-pointer font-sans text-[13px] font-semibold" style={{ background: view === key ? C.primary : C.white, color: view === key ? '#fff' : C.text2 }}>{icon}{label}</button>
          ))}
        </div>
      </div>

      {/* Quick tools */}
      <div className="grid grid-cols-[repeat(auto-fill,_minmax(170px,_1fr))] gap-2.5">
        {tools.filter((t) => t.show !== false).map((t) => (
          <button key={t.key} type="button" onClick={t.run}
            className="flex items-center gap-2.5 py-2.5 px-3 rounded-xl border border-line bg-white cursor-pointer text-left font-sans"
            onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#B8D3EA'; e.currentTarget.style.background = '#F8FAFF'; }}
            onMouseLeave={(e) => { e.currentTarget.style.borderColor = C.border; e.currentTarget.style.background = C.white; }}>
            <span aria-hidden="true" className="w-[34px] h-[34px] rounded-[10px] bg-brand-light text-brand grid place-items-center shrink-0">{t.icon}</span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-ink">{t.label}</span>
              <span className="block text-[11px] text-ink-3">{t.sub}</span>
            </span>
          </button>
        ))}
        {signoffs.length > 0 && activeProject && (
          <label className="flex items-center gap-2.5 py-2.5 px-3 rounded-xl border border-line bg-white font-sans">
            <span aria-hidden="true" className="w-[34px] h-[34px] rounded-[10px] bg-emerald-100 text-[#047857] grid place-items-center shrink-0"><PenLine size={18} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold text-ink">Sign-off form</span>
              <select value="" onChange={(e) => { const d = signoffs.find((x) => x.id === e.target.value); if (d) setSignoffFor(d); }} aria-label="Choose a deliverable to sign off"
                className="w-full border-0 p-0 bg-transparent font-sans text-[11px] text-brand cursor-pointer">
                <option value="">Choose a deliverable…</option>
                {signoffs.map((d) => <option key={d.id} value={d.id}>{d.shortName || d.name}</option>)}
              </select>
            </span>
          </label>
        )}
      </div>

      {view === 'board' && (
        <section className="bg-white border border-line rounded-2xl pt-1.5 px-1.5 pb-1">
          <MethodBoard
            phases={phases}
            stepsOf={stepsOf}
            deliverablesOf={deliverablesOf}
            highlight={current?.id}
            onStep={(st) => setStepOpen(st.id)}
            onDeliverable={(d) => { const st = d.stepId && method.steps.some((x) => x.id === d.stepId) ? d.stepId : null; if (st) setStepOpen(st); else setView('list'); }}
            stepMark={(p, st) => stepState(p.id, st.id)}
            deliverableTone={(d) => {
              const info = STATUS_INFO[statusOf(d)];
              const t = taskOf(d);
              return { bg: info.bg, fg: info.fg,
                title: `${d.name} · ${info.label}${t ? ` · task ${t.percentComplete || 0}%` : ''}${dueOf(d) ? ` · due ${fmtDate(dueOf(d))}` : ''}`,
                after: <>{d.requiresSignoff && <PenLine size={10} />}{t && <Link2 size={10} aria-label="linked to a task" />}</> };
            }}
            phaseExtra={(p) => {
              const list = deliverablesOf(p.id);
              const done = list.filter((d) => isComplete(statusOf(d))).length;
              const isPassed = passed(p.id);
              const isCurrent = current?.id === p.id;
              return (
                <div className="w-full flex flex-col items-center gap-1">
                  <span className="text-[10px] font-extrabold tracking-[0.06em] py-px px-2 rounded-full" style={{ background: isPassed ? C.greenBg : isCurrent ? '#FEF3C7' : C.bg2, color: isPassed ? '#047857' : isCurrent ? '#B45309' : C.text3 }}>
                    {isPassed ? 'PASSED' : isCurrent ? 'NOW' : 'UPCOMING'}
                  </span>
                  <div className="w-[80%] h-1 rounded-sm bg-page-2">
                    <div className="h-full rounded-sm" style={{ width: `${list.length ? (done / list.length) * 100 : 0}%`, background: isPassed ? C.green : C.primary }} />
                  </div>
                  <span className="text-[11px] text-ink-3">{done}/{list.length} deliverables</span>
                </div>
              );
            }}
            phaseFooter={(p) => {
              if (!hasGate(p)) return null;
              const list = deliverablesOf(p.id);
              const missing = list.filter((d) => !isComplete(statusOf(d)));
              const isPassed = passed(p.id);
              const isCurrent = current?.id === p.id;
              const gate = gateOf(p.id);
              return (
                <div className="py-2 px-2.5 rounded-[10px]" style={{ border: `1px dashed ${isPassed ? '#86EFAC' : C.border2}`, background: isPassed ? '#F0FDF4' : '#F8FAFC' }}>
                  <div className="flex items-center gap-1.5 text-[11px] font-bold" style={{ color: isPassed ? '#047857' : C.text2 }}>
                    <span aria-hidden="true" className="w-2 h-2" style={{ transform: 'rotate(45deg)', background: isPassed ? C.green : C.text3 }} />
                    GATE {isPassed && gate?.passedAt ? `· ${fmtDate(gate.passedAt.slice(0, 10))}` : ''}
                    {!isPassed && gateReady(p.id) && <span className="ml-auto text-[10px] font-extrabold text-[#047857] bg-emerald-100 py-0 px-1.5 rounded-full">READY</span>}
                  </div>
                  <div title={p.gate} className="text-[11px] text-ink-2 mt-0.5 overflow-hidden" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{p.gate}</div>
                  {!isPassed && <GateChecks deliverables={list.length - missing.length} deliverableTotal={list.length} tasks={phaseTasks(p.id)} />}
                  {canManage && isCurrent && !isPassed && (
                    <Btn small onClick={() => setConfirmGate({ phaseId: p.id, pass: true })} disabled={!!gateBusy || missing.length > 0}
                      title={missing.length ? `Waiting for: ${missing.map((d) => d.shortName || d.name).join(', ')}` : undefined}
                      style={{ marginTop: 6, width: '100%' }}>{missing.length ? `${missing.length} to complete` : 'Pass gate'}</Btn>
                  )}
                  {canManage && isPassed && (
                    <button type="button" onClick={() => setConfirmGate({ phaseId: p.id, pass: false })} disabled={!!gateBusy}
                      className="mt-1 border-0 bg-transparent p-0 font-sans text-[11px] text-ink-2 cursor-pointer underline">Reopen</button>
                  )}
                </div>
              );
            }}
          />
          <div className="flex gap-3.5 flex-wrap pt-1.5 px-3 pb-2 text-[11px] text-ink-2 border-t border-t-line">
            <span className="inline-flex items-center gap-1"><CheckCircle2 size={12} color="#047857" />Done</span>
            <span className="inline-flex items-center gap-1"><CircleDot size={12} color={C.primary} />In progress</span>
            <span className="inline-flex items-center gap-1"><PenLine size={11} />Needs sign-off</span>
            <span className="inline-flex items-center gap-1"><Link2 size={11} />Linked to a task</span>
            <span>Click a step or deliverable to update it.</span>
          </div>
        </section>
      )}

      {view === 'list' && <>
      {/* Phase stepper */}
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(1, phases.length)}, minmax(0, 1fr))` }}>
        {phases.map((p, i) => {
          const list = deliverablesOf(p.id);
          const done = list.filter((d) => isComplete(statusOf(d))).length;
          const isPassed = passed(p.id);
          const isCurrent = current?.id === p.id;
          return (
            <button key={p.id} type="button" onClick={() => setOpen((o) => ({ ...o, [p.id]: true }))}
              className="text-left py-2.5 px-3 rounded-[10px] cursor-pointer font-sans" style={{ border: `1px solid ${isCurrent ? C.primary : C.border}`, background: isPassed ? '#F0FDF4' : isCurrent ? C.primaryBg : C.white }}>
              <div className="text-[11px] font-bold" style={{ color: isPassed ? '#047857' : isCurrent ? '#0A3F68' : C.text3 }}>
                {isPassed ? 'PASSED' : isCurrent ? 'CURRENT PHASE' : `PHASE ${i + 1}`}
              </div>
              <div className="text-[13px] font-bold text-ink mt-0.5 mx-0 mb-1.5">{p.name}</div>
              <div className="h-1.5 rounded-[3px] bg-page-2 overflow-hidden">
                <div className="h-full" style={{ width: `${list.length ? (done / list.length) * 100 : 0}%`, background: isPassed ? C.green : C.primary }} />
              </div>
              <div className="text-[11px] text-ink-2 mt-1">{done} of {list.length} deliverables</div>
            </button>
          );
        })}
      </div>

      {phases.map((p) => {
        const list = deliverablesOf(p.id);
        const missing = list.filter((d) => !isComplete(statusOf(d)));
        const isPassed = passed(p.id);
        const gate = gateOf(p.id);
        const expanded = !!open[p.id];
        return (
          <section key={p.id} className="bg-white rounded-xl overflow-hidden" style={{ border: `1px solid ${current?.id === p.id ? '#B8D3EA' : C.border}` }}>
            <button type="button" onClick={() => setOpen((o) => ({ ...o, [p.id]: !expanded }))} aria-expanded={expanded}
              className="w-full flex items-center gap-2.5 py-3 px-4 border-0 bg-transparent cursor-pointer font-sans text-left">
              {expanded ? <ChevronDown size={16} color={C.text2} /> : <ChevronRight size={16} color={C.text2} />}
              <span className="text-[16px] font-bold text-ink">{p.name}</span>
              <span className="text-[13px] text-ink-2 flex-1 min-w-0 whitespace-nowrap overflow-hidden text-ellipsis">{p.description}</span>
              {isPassed
                ? <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#047857]"><CheckCircle2 size={14} />Gate passed</span>
                : <span className="text-[11px] text-ink-2">{list.length - missing.length} / {list.length} complete</span>}
            </button>
            {expanded && (
              <div className="border-t border-t-line">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1120px]" style={{ borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        <th style={head}>Deliverable</th><th style={head}>Owner</th><th className="w-[150px]" style={{ ...head }}>Status</th>
                        <th className="w-[220px]" style={{ ...head }}>Task</th><th className="w-[140px]" style={{ ...head }}>Due</th><th className="w-[140px]" style={{ ...head }}>Completed</th><th className="w-[220px]" style={{ ...head }}>Document link</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map(rowOf)}
                    </tbody>
                  </table>
                </div>
                {/* Gate (none for phases like Hypercare) */}
                {hasGate(p) && <div className="flex items-center gap-3 flex-wrap py-3 px-4" style={{ background: isPassed ? '#F0FDF4' : '#F8FAFC' }}>
                  <div className="flex-[1_1_320px] min-w-0">
                    <div className="text-[11px] font-bold text-ink-2">PHASE GATE</div>
                    <div className="text-[13px] text-ink">{p.gate || '—'}</div>
                    <div className="text-[11px] mt-0.5" style={{ color: isPassed ? '#047857' : missing.length ? '#B45309' : '#047857' }}>
                      {isPassed
                        ? `Passed${gate?.passedAt ? ` on ${fmtDate(gate.passedAt.slice(0, 10))}` : ''}`
                        : missing.length ? `Waiting for: ${missing.map((d) => d.shortName || d.name).join(', ')}`
                          : gateReady(p.id) ? 'All deliverables complete and tasks done — ready to pass' : 'All deliverables complete — tasks still open'}
                    </div>
                    {!isPassed && <GateChecks deliverables={list.length - missing.length} deliverableTotal={list.length} tasks={phaseTasks(p.id)} />}
                  </div>
                  {canManage && (isPassed
                    ? <Btn variant="ghost" small onClick={() => setConfirmGate({ phaseId: p.id, pass: false })} disabled={!!gateBusy}>Reopen gate</Btn>
                    : <Btn small onClick={() => setConfirmGate({ phaseId: p.id, pass: true })} disabled={!!gateBusy || missing.length > 0}
                        title={missing.length ? 'Complete every deliverable first (or mark it Not required)' : undefined}>Pass gate</Btn>)}
                </div>}
              </div>
            )}
          </section>
        );
      })}

      </>}

      {openStep && (
        <FormModal title={openStep.name} subtitle={`${phases.find((p) => p.id === openStep.phaseId)?.name || ''} · led by ${openStep.owner}`} onClose={() => setStepOpen(null)} width={1180}
          footer={<><span className="ml-auto" /><Btn variant="ghost" onClick={() => setStepOpen(null)}>Close</Btn></>}>
          <div className="text-[13px] text-ink">{openStep.objective}</div>
          {openStep.activities.length > 0 && (
            <ul className="m-0 pl-[18px] text-[13px] text-ink-2 leading-[1.7]">{openStep.activities.map((a, k) => <li key={k}>{a}</li>)}</ul>
          )}
          {deliverablesOfStep(openStep.id).length ? (
            <div className="overflow-x-auto border border-line rounded-[10px]">
              <table className="w-full min-w-[1080px]" style={{ borderCollapse: 'collapse' }}>
                <thead><tr>
                  <th style={head}>Deliverable</th><th style={head}>Owner</th><th className="w-[150px]" style={{ ...head }}>Status</th>
                  <th className="w-[220px]" style={{ ...head }}>Task</th><th className="w-[140px]" style={{ ...head }}>Due</th><th className="w-[140px]" style={{ ...head }}>Completed</th><th className="w-[200px]" style={{ ...head }}>Document link</th>
                </tr></thead>
                <tbody>{deliverablesOfStep(openStep.id).map(rowOf)}</tbody>
              </table>
            </div>
          ) : <div className="text-[13px] text-ink-3">No deliverables in this step.</div>}
        </FormModal>
      )}

      {signoffFor && activeProject && (
        <SignoffFormModal
          project={activeProject}
          deliverableName={signoffFor.name}
          phaseName={phases.find((p) => p.id === signoffFor.phaseId)?.name || ''}
          members={members.filter((m) => m.projectId === projectId)}
          saved={(state[signoffFor.id]?.form as Partial<SignoffForm> | undefined) || null}
          signedDate={state[signoffFor.id]?.status === 'signed' ? completedOf(signoffFor) || null : null}
          canEdit={canWrite}
          onClose={() => setSignoffFor(null)}
          onSave={async (form) => {
            const { error } = await supabase.from('project_deliverables')
              .upsert({ project_id: projectId, deliverable_id: signoffFor.id, form }, { onConflict: 'project_id,deliverable_id' });
            if (error) { toast.error(/column .*form/i.test(error.message) ? 'Run the migration 2026-11-28-document-forms.sql to save sign-off forms.' : error.message); return false; }
            setState((s) => ({ ...s, [signoffFor.id]: { ...(s[signoffFor.id] || { projectId, deliverableId: signoffFor.id, status: 'planned', owner: null, dueDate: null, completedDate: null, link: '', notes: '', updatedAt: '' }), form: form as unknown as Record<string, unknown> } }));
            return true;
          }}
        />
      )}
      {finishTask && (
        <Modal title="Close the linked task?" onClose={() => setFinishTask(null)} width={460} closeOnBackdrop={false}>
          <p className="text-[13px] text-ink-2 mt-0 mx-0 mb-5 leading-[1.6]">
            {finishTask.deliverable} is complete. Mark the task <strong className="text-ink">{finishTask.task.wbs} {finishTask.task.taskName}</strong> as Done (100%, finished {fmtDate(finishTask.date)})?
          </p>
          <div className="flex gap-2.5 justify-end">
            <Btn variant="ghost" onClick={() => setFinishTask(null)}>Not now</Btn>
            <Btn onClick={() => {
              const { task, date } = finishTask;
              setFinishTask(null);
              void updateTask(task.id, { status: 'Done', percentComplete: 100, actualFinish: date })
                .then(() => toast.success('Task marked Done'))
                .catch((e) => toast.error(e instanceof Error ? e.message : 'Could not update the task'));
            }}>Mark Done</Btn>
          </div>
        </Modal>
      )}
      {creating && (
        <CreateTasksModal
          phases={phases}
          stepsOf={stepsOf}
          deliverablesOfStep={deliverablesOfStep}
          looseDeliverables={(phaseId) => deliverablesOf(phaseId).filter((d) => !d.stepId || !method.steps.some((x) => x.id === d.stepId))}
          linkedPhases={new Set(gates.filter((g) => g.taskId && tasks.some((t) => t.id === g.taskId)).map((g) => g.phaseId))}
          hasTasks={tasks.length > 0}
          onClose={() => setCreating(false)}
          onCreate={async (nodes, deliverableKeys, phaseKeys) => {
            const { data, ids } = await taskApi.appendTree(projectId, nodes);
            tasksData.setProject(projectId, data);
            let warned = false;
            for (const [deliverableId, key] of Object.entries(deliverableKeys)) {
              try { await methodologyApi.saveDeliverableState(projectId, deliverableId, { taskId: ids[key] }); }
              catch { if (!warned) { toast.error('Tasks created, but linking needs the migration 2026-12-02-deliverable-task-link.sql.'); warned = true; } break; }
            }
            for (const [phaseId, key] of Object.entries(phaseKeys)) {
              try { await methodologyApi.setGateTask(projectId, phaseId, ids[key]); }
              catch { if (!warned) { toast.error('Tasks created, but linking phases needs the migration 2026-12-03-phase-gate-task.sql.'); warned = true; } break; }
            }
            await load();
            if (!warned) toast.success(`${nodes.length} tasks added to the plan and linked`);
          }}
        />
      )}
      {matching && (
        <LinkTasksModal
          deliverables={phases.flatMap((p) => deliverablesOf(p.id))}
          phaseNameOf={(id) => phases.find((p) => p.id === id)?.name || ''}
          linked={Object.fromEntries(Object.values(state).filter((x) => x.taskId).map((x) => [x.deliverableId, x.taskId as string]))}
          phases={phases}
          phaseLinked={Object.fromEntries(gates.filter((g) => g.taskId).map((g) => [g.phaseId, g.taskId as string]))}
          tasks={tasks}
          onClose={() => setMatching(false)}
          onApply={async (links, phaseLinks) => {
            let ok = 0;
            const total = Object.keys(links).length + Object.keys(phaseLinks).length;
            for (const [deliverableId, taskId] of Object.entries(links)) {
              const d = method.deliverables.find((x) => x.id === deliverableId);
              if (d && await save(d, { taskId: taskId || null })) ok += 1; else break;
            }
            if (ok === Object.keys(links).length) {
              for (const [phaseId, taskId] of Object.entries(phaseLinks)) {
                try { await methodologyApi.setGateTask(projectId, phaseId, taskId || null); ok += 1; }
                catch (e) { const m = e instanceof Error ? e.message : ''; toast.error(/task_id/i.test(m) ? 'Run the migration 2026-12-03-phase-gate-task.sql to link phases.' : m || 'Could not save'); break; }
              }
              await load();
            }
            if (ok) toast.success(`${ok} link${ok > 1 ? 's' : ''} updated`);
            return ok === total;
          }}
        />
      )}
      {confirmGate && (
        <Modal title={confirmGate.pass ? 'Pass phase gate' : 'Reopen phase gate'} onClose={() => !gateBusy && setConfirmGate(null)} width={440} closeOnBackdrop={false}>
          <p className="text-[13px] text-ink-2 mt-0 mx-0 mb-5 leading-[1.6]">
            {confirmGate.pass
              ? `Confirm that "${phases.find((p) => p.id === confirmGate.phaseId)?.name}" meets its gate. The project moves to the next phase.${(phaseTasks(confirmGate.phaseId)?.open.length ?? 0) > 0 ? ` Note: ${phaseTasks(confirmGate.phaseId)!.open.length} task(s) under this phase are not done yet.` : ''}`
              : 'The project goes back to this phase until the gate is passed again.'}
          </p>
          {confirmGate.pass && goLiveWarn && (
            <div role="alert" className="-mt-2 mx-0 mb-4 py-2.5 px-3 rounded-[10px] bg-amber-100 text-[#92400E] text-[13px] leading-normal">
              ⚠ {goLiveWarn} You can still pass the gate.
            </div>
          )}
          <div className="flex gap-2.5 justify-end">
            <Btn variant="ghost" onClick={() => setConfirmGate(null)} disabled={!!gateBusy}>Cancel</Btn>
            <Btn onClick={() => void setGate(confirmGate.phaseId, confirmGate.pass)} disabled={!!gateBusy}>{gateBusy ? 'Saving…' : confirmGate.pass ? 'Pass gate' : 'Reopen'}</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
