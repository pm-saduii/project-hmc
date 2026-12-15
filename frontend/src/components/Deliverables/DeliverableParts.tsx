import React from 'react';
import toast from 'react-hot-toast';
import { CheckCircle2, Circle, ExternalLink } from 'lucide-react';
import { FormModal } from '../Admin/AdminUi';
import type { Task } from '../../types';
import { Btn, C } from '../Common';
import {
  suggestLinks, matchScore,
  type MethodDeliverable, type MethodPhase,
} from '../../services/methodology';

/** Building blocks of the Methodology tab: link / task cells, gate checks, and the modals that link or create plan tasks. */

export function LinkCell({ value, editable, onSave, label }: { value: string; editable: boolean; onSave: (v: string) => void; label: string }) {
  const [draft, setDraft] = React.useState(value);
  const [editing, setEditing] = React.useState(false);
  React.useEffect(() => { setDraft(value); }, [value]);
  const valid = /^https?:\/\//i.test(value);
  if (editing && editable) {
    return (
      <input autoFocus value={draft} placeholder="https://…" aria-label={`${label} document link`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { setEditing(false); if (draft.trim() !== value) onSave(draft.trim()); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setDraft(value); setEditing(false); } }}
        className="h-[30px] w-full border border-brand rounded-md py-0 px-1.5 font-sans text-[13px] box-border" />
    );
  }
  return (
    <span className="flex items-center gap-1.5 min-w-0">
      {value ? (valid
        ? <a href={value} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] text-brand overflow-hidden text-ellipsis whitespace-nowrap max-w-[160px]"><ExternalLink size={12} />Open</a>
        : <span className="text-[13px] overflow-hidden text-ellipsis whitespace-nowrap max-w-[160px]">{value}</span>)
        : <span className="text-[13px] text-ink-3">—</span>}
      {editable && <button type="button" onClick={() => setEditing(true)} className="border-0 bg-transparent text-brand font-sans text-[11px] font-semibold cursor-pointer">{value ? 'Edit' : 'Add'}</button>}
    </span>
  );
}

const taskLabel = (t: Task) => `${t.wbs ? `${t.wbs} ` : ''}${t.taskName}`;
/** Dropdown option in WBS order, indented by depth (1 · 1.1 · 1.1.1). */
const taskOption = (t: Task) => {
  const depth = Math.max(0, String(t.wbs || '').split('.').filter(Boolean).length - 1);
  return <option key={t.id} value={t.id}>{'\u00A0\u00A0\u00A0'.repeat(depth)}{taskLabel(t)}</option>;
};
const TASK_STATUS_COLOR: Record<string, string> = { Done: '#047857', 'In Progress': '#0A3F68', 'Block/Delay': '#B91C1C', Todo: '#64748B' };

/** Pick the task a deliverable is produced by; shows the task's progress under it. */
export function TaskCell({ task, tasks, editable, label, onChange }: { task: Task | null; tasks: Task[]; editable: boolean; label: string; onChange: (taskId: string | null) => void }) {
  const progress = task && (
    <div className="flex items-center gap-1.5 mt-1">
      <div className="flex-1 h-1 rounded-sm bg-page-2 overflow-hidden max-w-[90px]">
        <div className="h-full" style={{ width: `${Math.min(100, task.percentComplete || 0)}%`, background: TASK_STATUS_COLOR[task.status] || C.primary }} />
      </div>
      <span className="text-[11px] whitespace-nowrap" style={{ color: TASK_STATUS_COLOR[task.status] || C.text2 }}>{task.percentComplete || 0}% · {task.status}</span>
    </div>
  );
  if (!editable) return task ? <div><div className="text-[13px]">{taskLabel(task)}</div>{progress}</div> : <span className="text-[13px] text-ink-3">—</span>;
  return (
    <div className="min-w-0">
      <select value={task?.id || ''} onChange={(e) => onChange(e.target.value || null)} aria-label={`${label} linked task`} title={task ? taskLabel(task) : 'Not linked'}
        className="h-[30px] w-full max-w-[220px] border border-line rounded-md py-0 px-1.5 font-sans text-[13px] bg-white" style={{ color: task ? C.text : C.text3 }}>
        <option value="">— Not linked —</option>
        {tasks.map(taskOption)}
      </select>
      {progress}
    </div>
  );
}

/**
 * Link deliverables and phases to tasks: pick an item on the left, then click a task in the plan on the right.
 * Phases link to a main (top-level) task; the gate checks every task under it.
 */
export function LinkTasksModal({ deliverables, phaseNameOf, linked, phases, phaseLinked, tasks, onClose, onApply }: {
  deliverables: MethodDeliverable[]; phaseNameOf: (phaseId: string) => string; linked: Record<string, string>;
  phases: MethodPhase[]; phaseLinked: Record<string, string>; tasks: Task[];
  onClose: () => void; onApply: (links: Record<string, string>, phaseLinks: Record<string, string>) => Promise<boolean>;
}) {
  type Item = { key: string; kind: 'phase' | 'deliverable'; id: string; name: string; sub: string };
  const mainTasks = React.useMemo(() => tasks.filter((t) => !t.parentId), [tasks]);
  // Suggestions for items not linked yet
  const suggestions = React.useMemo(() => {
    const out: Record<string, { taskId: string; score: number }> = {};
    Object.entries(suggestLinks(deliverables.filter((d) => !linked[d.id]), phaseNameOf, tasks)).forEach(([id, v]) => { out[`d:${id}`] = v; });
    phases.filter((p) => !phaseLinked[p.id]).forEach((p) => {
      let best: { taskId: string; score: number } | null = null;
      mainTasks.forEach((t) => { const sc = matchScore({ name: p.name, shortName: '' }, '', t); if (sc >= 0.5 && (!best || sc > best.score)) best = { taskId: t.id, score: sc }; });
      if (best) out[`p:${p.id}`] = best;
    });
    return out;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const original: Record<string, string> = React.useMemo(() => ({
    ...Object.fromEntries(Object.entries(phaseLinked).map(([k, v]) => [`p:${k}`, v])),
    ...Object.fromEntries(Object.entries(linked).map(([k, v]) => [`d:${k}`, v])),
  }), [linked, phaseLinked]);
  const [choice, setChoice] = React.useState<Record<string, string>>(() => ({ ...original, ...Object.fromEntries(Object.entries(suggestions).map(([k, v]) => [k, v.taskId])) }));
  const [onlyUnlinked, setOnlyUnlinked] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const items: Item[] = React.useMemo(() => phases.flatMap((p) => [
    { key: `p:${p.id}`, kind: 'phase' as const, id: p.id, name: p.name, sub: 'Phase → main task' },
    ...deliverables.filter((d) => d.phaseId === p.id).map((d) => ({ key: `d:${d.id}`, kind: 'deliverable' as const, id: d.id, name: d.shortName || d.name, sub: d.name })),
  ]), [phases, deliverables]);
  const visible = items.filter((it) => !onlyUnlinked || !original[it.key]);
  const [selected, setSelected] = React.useState<string>(() => (items.find((it) => !original[it.key]) || items[0])?.key || '');
  const sel = items.find((it) => it.key === selected) || null;

  const changes = Object.keys({ ...original, ...choice }).filter((k) => (choice[k] || '') !== (original[k] || ''));
  const taskById = React.useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const usedBy = React.useMemo(() => {
    const m = new Map<string, string[]>();
    items.forEach((it) => { const t = choice[it.key]; if (t) m.set(t, [...(m.get(t) || []), it.name]); });
    return m;
  }, [choice, items]);

  const assign = (taskId: string) => {
    if (!sel) return;
    setChoice((c) => ({ ...c, [sel.key]: taskId }));
    // move on to the next item in the list
    const i = visible.findIndex((it) => it.key === sel.key);
    if (taskId && i >= 0 && i < visible.length - 1) setSelected(visible[i + 1].key);
  };
  const apply = () => {
    const links: Record<string, string> = {}; const phaseLinks: Record<string, string> = {};
    changes.forEach((k) => { if (k.startsWith('d:')) links[k.slice(2)] = choice[k] || ''; else phaseLinks[k.slice(2)] = choice[k] || ''; });
    setBusy(true);
    void onApply(links, phaseLinks).then((ok) => { setBusy(false); if (ok) onClose(); });
  };

  const q = query.trim().toLowerCase();
  const taskList = tasks.filter((t) => !q || taskLabel(t).toLowerCase().includes(q));
  const tag = (it: Item) => {
    const now = choice[it.key] || ''; const was = original[it.key] || '';
    if (now !== was) return now ? (suggestions[it.key]?.taskId === now && !was ? { text: `Suggested ${Math.round(suggestions[it.key].score * 100)}%`, fg: '#B45309', bg: '#FFFBEB' } : { text: 'Changed', fg: C.primary, bg: C.primaryBg }) : { text: 'Unlink', fg: '#B91C1C', bg: '#FEF2F2' };
    return now ? { text: 'Linked', fg: '#047857', bg: C.greenBg } : { text: 'Not linked', fg: C.text3, bg: C.bg2 };
  };
  const colHead: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderBottom: `1px solid ${C.border}`, background: '#F8FAFC', fontSize: 11, fontWeight: 700, color: C.text2, letterSpacing: '0.04em', flexShrink: 0 };
  const col: React.CSSProperties = { display: 'flex', flexDirection: 'column', minHeight: 0, border: `1px solid ${C.border}`, borderRadius: 10, overflow: 'hidden' };

  return (
    <FormModal title="Link tasks" subtitle="Pick a phase or deliverable on the left, then click its task on the right" onClose={onClose} busy={busy} width={1160}
      footer={<>
        <span className="text-[11px] text-ink-2">Suggestions are pre-filled from matching names — check them before applying.</span>
        <span className="ml-auto" />
        <Btn variant="ghost" onClick={onClose} disabled={busy}>Close</Btn>
        <Btn disabled={!changes.length || busy} onClick={apply}>{busy ? 'Saving…' : `Apply ${changes.length || ''} change${changes.length === 1 ? '' : 's'}`}</Btn>
      </>}>
      <div className="grid grid-cols-[minmax(0,_1fr)_minmax(0,_1.2fr)] gap-3 h-[min(64vh,_680px)]">
        {/* Left: phases and deliverables */}
        <div style={col}>
          <div style={colHead}>
            <span className="flex-1">PHASES &amp; DELIVERABLES</span>
            <label className="flex items-center gap-1.5 font-normal tracking-[0px] cursor-pointer">
              <input type="checkbox" checked={onlyUnlinked} onChange={(e) => setOnlyUnlinked(e.target.checked)} className="accent-brand" />Not linked only
            </label>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            {visible.map((it) => {
              const t = taskById.get(choice[it.key] || '');
              const tg = tag(it);
              const active = it.key === selected;
              return (
                <button key={it.key} type="button" onClick={() => setSelected(it.key)}
                  className="w-full text-left block border-0 border-b border-b-page-2 cursor-pointer font-sans" style={{ padding: it.kind === 'phase' ? '10px 12px' : '8px 12px 8px 26px', background: active ? C.primaryBg : it.kind === 'phase' ? '#F8FAFC' : C.white, boxShadow: active ? `inset 3px 0 0 ${C.primary}` : 'none' }}>
                  <div className="flex items-center gap-2">
                    <span className="flex-1 min-w-0 text-[13px] text-ink overflow-hidden text-ellipsis whitespace-nowrap" style={{ fontWeight: it.kind === 'phase' ? 700 : 600 }} title={it.sub}>
                      {it.kind === 'phase' ? it.name.toUpperCase() : it.name}
                    </span>
                    <span className="text-[10px] font-bold py-px px-[7px] rounded-full whitespace-nowrap" style={{ color: tg.fg, background: tg.bg }}>{tg.text}</span>
                  </div>
                  <div className="text-[11px] mt-0.5 overflow-hidden text-ellipsis whitespace-nowrap" style={{ color: t ? C.text2 : C.text3 }}>
                    {t ? <>→ {taskLabel(t)}</> : it.kind === 'phase' ? 'No main task' : 'No task'}
                  </div>
                </button>
              );
            })}
            {!visible.length && <div className="p-4 text-[13px] text-ink-3">Everything is linked.</div>}
          </div>
        </div>

        {/* Right: the plan */}
        <div style={col}>
          <div style={colHead}>
            <span className="whitespace-nowrap">TASKS (WBS)</span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tasks" aria-label="Search tasks"
              className="flex-1 min-w-0 h-7 border border-line rounded-md py-0 px-2 font-sans text-[13px] font-normal tracking-[0px] bg-white" />
          </div>
          {sel && (
            <div className="flex items-center gap-2 py-2 px-3 border-b border-b-line text-[13px] text-ink-2 shrink-0">
              <span className="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                Linking <strong className="text-ink">{sel.name}</strong>{sel.kind === 'phase' ? ' — main tasks only' : ''}
              </span>
              {choice[sel.key] && <button type="button" onClick={() => assign('')} className="border-0 bg-transparent text-[#B91C1C] font-sans text-[13px] font-semibold cursor-pointer p-0">Unlink</button>}
            </div>
          )}
          <div className="flex-1 min-h-0 overflow-y-auto">
            {taskList.map((t) => {
              const depth = Math.max(0, String(t.wbs || '').split('.').filter(Boolean).length - 1);
              const disabled = !sel || (sel.kind === 'phase' && !!t.parentId);
              const picked = !!sel && choice[sel.key] === t.id;
              const users = usedBy.get(t.id) || [];
              return (
                <button key={t.id} type="button" disabled={disabled} onClick={() => assign(t.id)}
                  className="w-full flex items-center gap-2 text-left border-0 border-b border-b-page-2 font-sans" style={{ padding: `6px 12px 6px ${12 + depth * 18}px`, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.45 : 1, background: picked ? C.primaryBg : C.white, boxShadow: picked ? `inset 3px 0 0 ${C.primary}` : 'none' }}>
                  <span className="text-[11px] text-ink-3 min-w-[34px]">{t.wbs}</span>
                  <span className="flex-1 min-w-0 text-[13px] text-ink overflow-hidden text-ellipsis whitespace-nowrap" style={{ fontWeight: depth === 0 ? 700 : 400 }}>{t.taskName}</span>
                  {users.length > 0 && <span title={users.join(', ')} className="text-[10px] font-bold text-brand bg-brand-light py-px px-1.5 rounded-full max-w-[140px] overflow-hidden text-ellipsis whitespace-nowrap">{users.join(', ')}</span>}
                  {picked && <CheckCircle2 size={14} color={C.primary} />}
                </button>
              );
            })}
            {!taskList.length && <div className="p-4 text-[13px] text-ink-3">No tasks match.</div>}
          </div>
        </div>
      </div>
    </FormModal>
  );
}

/** Gate checklist: deliverables complete, tasks under the phase done. */
export function GateChecks({ deliverables, deliverableTotal, tasks }: { deliverables: number; deliverableTotal: number; tasks: { total: number; done: number } | null }) {
  const item = (ok: boolean, text: string) => (
    <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: ok ? '#047857' : C.text2 }}>
      {ok ? <CheckCircle2 size={12} /> : <Circle size={12} />}{text}
    </span>
  );
  return (
    <div className="flex flex-wrap gap-y-0.5 gap-x-2.5 mt-1">
      {item(deliverables === deliverableTotal, `Deliverables ${deliverables}/${deliverableTotal}`)}
      {tasks ? item(tasks.done === tasks.total, `Tasks ${tasks.done}/${tasks.total}`) : <span className="text-[11px] text-ink-3">No phase task linked</span>}
    </div>
  );
}

type TreeNode = { key: string; parentKey: string | null; taskName: string };

/** Build Phase → Step (→ Deliverable) tasks from the methodology and link them. */
export function CreateTasksModal({ phases, stepsOf, deliverablesOfStep, looseDeliverables, linkedPhases, hasTasks, onClose, onCreate }: {
  phases: MethodPhase[]; stepsOf: (phaseId: string) => { id: string; name: string }[]; deliverablesOfStep: (stepId: string) => MethodDeliverable[];
  looseDeliverables: (phaseId: string) => MethodDeliverable[]; linkedPhases: Set<string>; hasTasks: boolean; onClose: () => void;
  onCreate: (nodes: TreeNode[], deliverableKeys: Record<string, string>, phaseKeys: Record<string, string>) => Promise<void>;
}) {
  const [detail, setDetail] = React.useState<'steps' | 'deliverables'>('deliverables');
  const [picked, setPicked] = React.useState<Set<string>>(() => new Set(phases.filter((p) => !linkedPhases.has(p.id)).map((p) => p.id)));
  const [busy, setBusy] = React.useState(false);
  const plan = React.useMemo(() => {
    const nodes: TreeNode[] = []; const deliverableKeys: Record<string, string> = {}; const phaseKeys: Record<string, string> = {};
    phases.forEach((p) => {
      if (!picked.has(p.id)) return;
      const pk = `p:${p.id}`;
      nodes.push({ key: pk, parentKey: null, taskName: p.name });
      phaseKeys[p.id] = pk;
      stepsOf(p.id).forEach((st) => {
        const sk = `s:${st.id}`;
        nodes.push({ key: sk, parentKey: pk, taskName: st.name });
        deliverablesOfStep(st.id).forEach((d) => {
          if (detail === 'deliverables') {
            const dk = `d:${d.id}`;
            nodes.push({ key: dk, parentKey: sk, taskName: d.name });
            deliverableKeys[d.id] = dk;
          } else deliverableKeys[d.id] = sk;
        });
      });
      looseDeliverables(p.id).forEach((d) => {
        const dk = `d:${d.id}`;
        nodes.push({ key: dk, parentKey: pk, taskName: d.name });
        deliverableKeys[d.id] = dk;
      });
    });
    return { nodes, deliverableKeys, phaseKeys };
  }, [picked, detail]); // eslint-disable-line react-hooks/exhaustive-deps

  const radio = (value: 'steps' | 'deliverables', title: string, sub: string) => (
    <label className="flex-1 flex gap-2 py-2.5 px-3 rounded-[10px] cursor-pointer" style={{ border: `1px solid ${detail === value ? C.primary : C.border}`, background: detail === value ? C.primaryBg : C.white }}>
      <input type="radio" name="detail" checked={detail === value} onChange={() => setDetail(value)} className="accent-brand mt-0.5" />
      <span><span className="block text-[13px] font-semibold text-ink">{title}</span><span className="text-[11px] text-ink-2">{sub}</span></span>
    </label>
  );
  return (
    <FormModal title="Create tasks from the methodology" subtitle="Tasks are added after the existing plan, without dates — then set dates and resources in Tasks" onClose={onClose} busy={busy} width={720}
      footer={<>
        <span className="text-[11px] text-ink-2">{plan.nodes.length} tasks · deliverables and phase gates are linked automatically</span>
        <span className="ml-auto" />
        <Btn variant="ghost" onClick={onClose} disabled={busy}>Cancel</Btn>
        <Btn disabled={!plan.nodes.length || busy} onClick={() => {
          setBusy(true);
          void onCreate(plan.nodes, plan.deliverableKeys, plan.phaseKeys)
            .then(() => onClose())
            .catch((e) => toast.error(e instanceof Error ? e.message : 'Could not create the tasks'))
            .finally(() => setBusy(false));
        }}>{busy ? 'Creating…' : `Create ${plan.nodes.length} tasks`}</Btn>
      </>}>
      {hasTasks && <div className="text-[13px] text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg py-2 px-3">This project already has tasks. New tasks go after them; phases already linked to a task are unticked. To link existing tasks instead, use “Link tasks”.</div>}
      <div className="flex gap-2.5 flex-wrap">
        {radio('deliverables', 'Phases, steps and deliverables', 'A task for each deliverable, under its step')}
        {radio('steps', 'Phases and steps', 'Deliverables link to their step task')}
      </div>
      <div className="border border-line rounded-[10px] overflow-hidden">
        {phases.map((p, i) => {
          const steps = stepsOf(p.id);
          const dels = steps.reduce((n, st) => n + deliverablesOfStep(st.id).length, 0) + looseDeliverables(p.id).length;
          return (
            <label key={p.id} className="flex items-center gap-2.5 py-2 px-3 border-b border-b-page-2 cursor-pointer">
              <input type="checkbox" checked={picked.has(p.id)} onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} className="accent-brand" />
              <span className="flex-1 text-[13px] font-semibold text-ink">{i + 1}. {p.name}</span>
              <span className="text-[11px] text-ink-2">{steps.length} steps · {dels} deliverables</span>
              {linkedPhases.has(p.id) && <span className="text-[11px] font-semibold text-[#047857] bg-emerald-100 py-0 px-1.5 rounded-full">Linked</span>}
            </label>
          );
        })}
      </div>
    </FormModal>
  );
}
