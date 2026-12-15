import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useStore } from '../../store';
import { Btn, Modal, FormRow, Input, Select, C } from '../Common';
import { hasChildren, calcDuration, compareWbs, formatNameWithLastInitial } from '../../utils';
import type { Task } from '../../types';
import { EFFORT_STEP, PHASE_OPTIONS, PhaseOption, TASK_DEPENDENCY_OPTIONS, normalizeTaskDateRange, roundEffortManday, toDependencyType } from './taskUtils';

function formatDmyInput(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function TaskModal({ tasks, selectedTask, preset, phaseOptions, onClose, onSave }: { tasks:Task[]; selectedTask: Task | null; preset: { anchorId: string | null; mode: 'main' | 'sub'; position: 'before' | 'after' | 'append' }; phaseOptions: PhaseOption[]; onClose:()=>void; onSave:(f:Partial<Task>)=>void }) {
  const { members, activeProject } = useStore();
  const todayIso    = new Date().toISOString().split('T')[0];
  const nextWeekIso = new Date(Date.now()+7*86400000).toISOString().split('T')[0];
  const [form, setForm] = useState<Partial<Task>>({
    taskName:'',
    effortManday: 0,
    startDate: todayIso,
    endDate: nextWeekIso,
    resource:'',
    parentId:'',
    relatedTask:'',
    relatedTaskType: 'FS',
    relatedTaskLagDays: 0,
    phase: selectedTask?.phase || phaseOptions[0]?.value,
  });
  const phaseDropdownOptions = form.phase && !phaseOptions.some((option) => option.value === String(form.phase))
    ? [{ value: String(form.phase), label: String(form.phase) }, ...phaseOptions]
    : phaseOptions;
  useEffect(() => {
    if (phaseOptions.length === 0) return;
    if (!form.phase || (PHASE_OPTIONS.some((p) => p === String(form.phase)) && !phaseOptions.some((option) => option.value === String(form.phase)))) {
      setForm((prev) => ({
        ...prev,
        phase: selectedTask?.phase ? String(selectedTask.phase) : phaseOptions[0]?.value,
      }));
    }
  }, [phaseOptions, selectedTask?.phase, form.phase]);
  const [insertType, setInsertType] = useState<'main' | 'sub'>(preset.mode);
  const [insertPosition, setInsertPosition] = useState<'before' | 'after' | 'append'>(preset.position);
  const up = (k:string,v:string|number) => setForm(p=>({...p,[k]:v}));
  const sortedTasks = [...tasks].sort((a, b) => compareWbs(a.wbs, b.wbs));
  const dur = calcDuration(String(form.startDate || ''), String(form.endDate || ''));
  return (
    <Modal title="New Task" onClose={onClose} width={980}>
      <FormRow label="Task Name" required>
        <input autoFocus value={form.taskName??''} onChange={e=>up('taskName',e.target.value)} placeholder="Enter task name"
          style={{ fontFamily:'Poppins, sans-serif', fontSize:13, padding:'8px 12px', border:`1.5px solid ${C.border}`, borderRadius:8, outline:'none', width:'100%', boxSizing:'border-box' }}
          onFocus={e=>e.target.style.borderColor=C.primary} onBlur={e=>e.target.style.borderColor=C.border} />
      </FormRow>

      <div style={{ marginBottom: 10 }}>
        <FormRow label="Insert Type">
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={() => setInsertType('main')}
              style={{ padding:'6px 12px', borderRadius:8, border:`1px solid ${insertType==='main'?C.primary:C.border}`, background:insertType==='main'?C.primaryBg:C.white, color:insertType==='main'?C.primary:C.text2, cursor:'pointer', fontFamily:'Poppins, sans-serif', fontSize:13, fontWeight:600 }}>
              Main Task
            </button>
            <button type="button" onClick={() => setInsertType('sub')}
              style={{ padding:'6px 12px', borderRadius:8, border:`1px solid ${insertType==='sub'?C.primary:C.border}`, background:insertType==='sub'?C.primaryBg:C.white, color:insertType==='sub'?C.primary:C.text2, cursor:'pointer', fontFamily:'Poppins, sans-serif', fontSize:13, fontWeight:600 }}>
              Sub Task
            </button>
          </div>
        </FormRow>
        {insertType === 'main' && (
          <FormRow label="Phase" required>
            <Select value={String(form.phase || phaseOptions[0]?.value)} onChange={v => setForm(f => ({ ...f, phase: v }))}
              options={phaseDropdownOptions.map((p) => ({ value: p.value, label: p.label }))} />
          </FormRow>
        )}

        <FormRow label="Insert Position">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {([
              { id: 'before', label: 'Before Anchor' },
              { id: 'after', label: 'After Anchor' },
              { id: 'append', label: 'Append End' },
            ] as const).map(p => (
              <button key={p.id} type="button" onClick={() => setInsertPosition(p.id)}
                style={{ padding:'6px 10px', borderRadius:8, border:`1px solid ${insertPosition===p.id?C.primary:C.border}`, background:insertPosition===p.id?C.primaryBg:C.white, color:insertPosition===p.id?C.primary:C.text2, cursor:'pointer', fontFamily:'Poppins, sans-serif', fontSize:11, fontWeight:600 }}>
                {p.label}
              </button>
            ))}
          </div>
        </FormRow>

        <div style={{ fontSize: 13, color: C.text2, marginTop: 4 }}>
          Anchor: {selectedTask ? `${selectedTask.wbs} ${selectedTask.taskName}` : 'No selected task'}
        </div>
      </div>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(3, minmax(0, 1fr))', gap:12 }}>
        <FormRow label="Start Date"><Input type="date" value={form.startDate ?? ''} onChange={v => up('startDate', v)} /></FormRow>
        <FormRow label="End Date"><Input type="date" value={form.endDate ?? ''} onChange={v => up('endDate', v)} /></FormRow>
        <FormRow label="Actual Finish Date"><Input type="date" value={form.actualFinish ?? ''} onChange={v => up('actualFinish', v)} /></FormRow>

        <FormRow label="Effort Manday">
          {insertType === 'main' ? (
            <input
              type="number"
              value={0}
              disabled
              style={{ fontFamily:'Poppins',fontSize:13,padding:'8px 12px',border:`1.5px solid ${C.border}`,borderRadius:8,outline:'none',width:'100%',boxSizing:'border-box',opacity:0.6,background:C.bg }}
            />
          ) : (
            <input
              type="number"
              min={0}
              step={EFFORT_STEP}
              value={Number(form.effortManday ?? 0)}
              onChange={e => up('effortManday', e.target.value)}
              placeholder="0"
              style={{ fontFamily:'Poppins',fontSize:13,padding:'8px 12px',border:`1.5px solid ${C.border}`,borderRadius:8,outline:'none',width:'100%',boxSizing:'border-box' }}
            />
          )}
        </FormRow>

        <FormRow label="Resource">
          <>
            <input value={form.resource??''} onChange={e=>up('resource',e.target.value)} placeholder="Assigned person"
              list="task-resource-options"
              style={{ fontFamily:'Poppins',fontSize:13,padding:'8px 12px',border:`1.5px solid ${C.border}`,borderRadius:8,outline:'none',width:'100%',boxSizing:'border-box' }}
              onFocus={e=>e.target.style.borderColor=C.primary} onBlur={e=>e.target.style.borderColor=C.border}/>
            <datalist id="task-resource-options">
              {members.filter(m => m.projectId === activeProject?.id).map((member) => {
                const displayName = formatNameWithLastInitial(member.name || member.nickname || '');
                return <option key={member.id} value={displayName} />;
              })}
            </datalist>
          </>
        </FormRow>

        <FormRow label="Parent Task">
          <Select value={form.parentId??''} onChange={v=>up('parentId',v)} options={[{value:'',label:'— None —'},...sortedTasks.map(t=>({value:t.id,label:`${t.wbs||''} ${t.taskName}`.trim()}))]} />
        </FormRow>

        <FormRow label="Predecessor">
          <Select value={form.relatedTask??''} onChange={v=>up('relatedTask',v)} options={[{value:'',label:'— None —'},...sortedTasks.map(t=>({value:t.id,label:`${t.wbs||''} ${t.taskName}`.trim()}))]} />
        </FormRow>

        <FormRow label="Dependency Type">
          <Select
            value={String(form.relatedTaskType || 'FS')}
            onChange={v => up('relatedTaskType', v)}
            disabled={!form.relatedTask}
            options={TASK_DEPENDENCY_OPTIONS.map((type) => ({ value: type, label: type }))}
          />
        </FormRow>

        <FormRow label="Lag / Lead (days)">
          <input
            type="number"
            step={1}
            value={String(form.relatedTaskLagDays ?? 0)}
            disabled={!form.relatedTask}
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === '' || raw === '-') {
                up('relatedTaskLagDays', raw);
                return;
              }
              const parsed = Number(raw);
              up('relatedTaskLagDays', Number.isFinite(parsed) ? Math.trunc(parsed) : 0);
            }}
            placeholder="0"
            style={{ fontFamily:'Poppins',fontSize:13,padding:'8px 12px',border:`1.5px solid ${C.border}`,borderRadius:8,outline:'none',width:'100%',boxSizing:'border-box' }}
          />
        </FormRow>
      </div>
      <div style={{ fontSize: 11, color: C.text3, marginTop: -4, marginBottom: 8 }}>
        {insertType === 'main' ? 'Main task effort is auto-calculated and locked (0 when no child).' : `Use increments of ${EFFORT_STEP} MD`}
      </div>
      {dur>0&&<p style={{ fontSize:13, color:C.primary, marginBottom:12 }}>Duration: <strong>{dur} days</strong></p>}
      <div style={{ display:'flex', gap:10, justifyContent:'flex-end', marginTop:8 }}>
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn onClick={()=>{
          if(!form.taskName?.trim()) return;
          const startDate = String(form.startDate || '');
          const endDate = String(form.endDate || '');
          if (!startDate || !endDate) {
            toast.error('Please choose start and end dates');
            return;
          }
          const normalized = normalizeTaskDateRange(startDate, endDate);

          let parentId = '';
          let sortOrder: number | undefined;

          if (insertType === 'main') {
            parentId = '';
            if (selectedTask && !selectedTask.parentId && insertPosition !== 'append') {
              sortOrder = Number(selectedTask.sortOrder || 0) + (insertPosition === 'before' ? -0.5 : 0.5);
            }
            else {
              const roots = tasks.filter(t => !t.parentId);
              const maxSortOrder = roots.reduce((m, t) => Math.max(m, Number(t.sortOrder || 0)), 0);
              sortOrder = maxSortOrder + 1;
            }
          } else {
            parentId = (form.parentId as string) || selectedTask?.id || '';
            if (!parentId) {
              toast.error('A sub task needs a parent task');
              return;
            }
            const siblings = tasks.filter(t => (t.parentId || '') === parentId);
            const maxSortOrder = siblings.reduce((m, t) => Math.max(m, Number(t.sortOrder || 0)), 0);
            if (selectedTask && (selectedTask.parentId || '') === parentId && insertPosition !== 'append') {
              sortOrder = Number(selectedTask.sortOrder || 0) + (insertPosition === 'before' ? -0.5 : 0.5);
            } else {
              sortOrder = maxSortOrder + 1;
            }
          }

          const selectedParent = tasks.find(t => t.id === (form.parentId as string));
          onSave({
            ...form,
            parentId,
            sortOrder,
            effortManday: insertType === 'main' ? 0 : roundEffortManday(Number(form.effortManday || 0)),
            relatedTaskType: form.relatedTask ? toDependencyType(form.relatedTaskType) : 'FS',
            relatedTaskLagDays: form.relatedTask ? Math.trunc(Number(form.relatedTaskLagDays || 0)) : 0,
            startDate: normalized.startDate,
            endDate: normalized.endDate,
            duration: calcDuration(normalized.startDate, normalized.endDate),
            phase: String(
              form.phase ||
              selectedParent?.phase ||
              selectedTask?.phase ||
              phaseOptions[0]?.value
            ),
          });
          if (normalized.adjusted) {
            toast.success('End date was moved so it is not before the start date');
          }
        }}>Create Task</Btn>
      </div>
    </Modal>
  );
}

export function TaskEditModal({ task, tasks, phaseOptions, onClose, onSave, onInsertBefore, onInsertAfter }: { task:Task; tasks:Task[]; phaseOptions: PhaseOption[]; onClose:()=>void; onSave:(f:Partial<Task>)=>void; onInsertBefore: () => void; onInsertAfter: () => void }) {
  const { members, activeProject } = useStore();
  const isParentTask = hasChildren(tasks, task.id);
  const canEditEffort = !isParentTask && !!task.parentId;
  const [form, setForm] = useState<Partial<Task>>({
    ...task,
    startDate: task.startDate ?? '',
    endDate: task.endDate ?? '',
    actualFinish: task.actualFinish ?? '',
    relatedTaskType: task.relatedTaskType ?? 'FS',
    relatedTaskLagDays: task.relatedTaskLagDays ?? 0,
    phase: task.phase ?? phaseOptions[0]?.value,
  });
  const phaseDropdownOptions = form.phase && !phaseOptions.some((option) => option.value === String(form.phase))
    ? [{ value: String(form.phase), label: String(form.phase) }, ...phaseOptions]
    : phaseOptions;
  useEffect(() => {
    if (phaseOptions.length === 0) return;
    if (!form.phase || (PHASE_OPTIONS.some((p) => p === String(form.phase)) && !phaseOptions.some((option) => option.value === String(form.phase)))) {
      setForm((prev) => ({
        ...prev,
        phase: phaseOptions[0]?.value,
      }));
    }
  }, [phaseOptions, form.phase]);
  const up = (k:string,v:string|number) => setForm(p=>({...p,[k]:v}));
  const dur = calcDuration(String(form.startDate || ''), String(form.endDate || ''));
  const sortedTasks = [...tasks].sort((a, b) => compareWbs(a.wbs, b.wbs));
  // Exclude this task and everything under it from the parent choices (would create a loop).
  const blockedParentIds = new Set<string>([task.id]);
  for (let grew = true; grew;) {
    grew = false;
    tasks.forEach((t) => {
      if (t.parentId && blockedParentIds.has(t.parentId) && !blockedParentIds.has(t.id)) {
        blockedParentIds.add(t.id);
        grew = true;
      }
    });
  }
  const parentChoices = sortedTasks.filter((t) => !blockedParentIds.has(t.id));
  return (
    <Modal title="Edit Task" onClose={onClose} width={980}>
      <FormRow label="Task Name" required>
        <input autoFocus value={form.taskName??''} onChange={e=>up('taskName',e.target.value)}
          style={{ fontFamily:'Poppins',fontSize:13,padding:'8px 12px',border:`1.5px solid ${C.border}`,borderRadius:8,outline:'none',width:'100%',boxSizing:'border-box' }}
          onFocus={e=>e.target.style.borderColor=C.primary} onBlur={e=>e.target.style.borderColor=C.border}/>
      </FormRow>
      <label style={{ display:'flex', alignItems:'center', gap:8, margin:'-4px 0 10px', fontSize:13, color:C.text, cursor:'pointer' }}>
        <input type="checkbox" checked={!!form.isMilestone} onChange={e => setForm(p => ({ ...p, isMilestone: e.target.checked }))} style={{ accentColor: C.primary }} />
        <span><b style={{ color: C.primary }}>◆</b> Key milestone <span style={{ fontSize:11, color:C.text3 }}>— shown on the External Status report (Key Milestone Tracker); target = this task's end date</span></span>
      </label>
      <label style={{ display:'flex', alignItems:'center', gap:8, margin:'-4px 0 10px', fontSize:13, color:C.text, cursor:'pointer' }}>
        <input type="checkbox" checked={form.visibility === 'internal'} onChange={e => setForm(p => ({ ...p, visibility: e.target.checked ? 'internal' : 'external' }))} style={{ accentColor: '#475569' }} />
        <span>🔒 Internal task <span style={{ fontSize:11, color:C.text3 }}>— HMC only: not shown to the customer (External Status, Weekly status, customer PDF); tasks under it are hidden too</span></span>
      </label>
      <FormRow label="Phase">
        <Select value={String(form.phase || phaseOptions[0]?.value)} onChange={v => up('phase', v)}
          options={phaseDropdownOptions.map((p) => ({ value: p.value, label: p.label }))} />
      </FormRow>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(3, minmax(0, 1fr))', gap:12 }}>
        <FormRow label="Start Date"><Input type="date" value={form.startDate ?? ''} onChange={v => up('startDate', v)} /></FormRow>
        <FormRow label="End Date"><Input type="date" value={form.endDate ?? ''} onChange={v => up('endDate', v)} /></FormRow>
        <FormRow label="Actual Finish Date">
          <Input type="date" value={form.actualFinish ?? ''} onChange={v => up('actualFinish', v)} />
        </FormRow>

        <FormRow label="% Complete">
          <input type="number" min={0} max={100} value={form.percentComplete??0} onChange={e=>up('percentComplete',Math.min(100,Math.max(0,Number(e.target.value))))}
            style={{ fontFamily:'Poppins',fontSize:13,padding:'8px 12px',border:`1.5px solid ${C.border}`,borderRadius:8,outline:'none',width:'100%',boxSizing:'border-box' }}/>
        </FormRow>

        <FormRow label="Effort Manday">
          {canEditEffort ? (
            <input
              type="number"
              min={0}
              step={EFFORT_STEP}
              value={Number(form.effortManday ?? 0)}
              onChange={e => up('effortManday', e.target.value)}
              placeholder="0"
              style={{ fontFamily:'Poppins',fontSize:13,padding:'8px 12px',border:`1.5px solid ${C.border}`,borderRadius:8,outline:'none',width:'100%',boxSizing:'border-box' }}
            />
          ) : (
            <input
              type="number"
              value={Number(task.effortManday || 0)}
              disabled
              style={{ fontFamily:'Poppins',fontSize:13,padding:'8px 12px',border:`1.5px solid ${C.border}`,borderRadius:8,outline:'none',width:'100%',boxSizing:'border-box',opacity:0.6,background:C.bg }}
            />
          )}
        </FormRow>

        <FormRow label="Resource">
          <>
            <input value={form.resource??''} onChange={e=>up('resource',e.target.value)} placeholder="Assigned person"
              list="task-resource-options"
              style={{ fontFamily:'Poppins',fontSize:13,padding:'8px 12px',border:`1.5px solid ${C.border}`,borderRadius:8,outline:'none',width:'100%',boxSizing:'border-box' }}
              onFocus={e=>e.target.style.borderColor=C.primary} onBlur={e=>e.target.style.borderColor=C.border}/>
            <datalist id="task-resource-options">
              {members.filter(m => m.projectId === activeProject?.id).map((member) => {
                const displayName = formatNameWithLastInitial(member.name || member.nickname || '');
                return <option key={member.id} value={displayName} />;
              })}
            </datalist>
          </>
        </FormRow>

        <FormRow label="Parent Task (change to restructure)">
          <Select value={form.parentId??''} onChange={v=>up('parentId',v)}
            options={[{value:'',label:'— None (Root) —'},...parentChoices.map(t=>({value:t.id,label:`${t.wbs||''} ${t.taskName}`.trim()}))]} />
        </FormRow>

        <FormRow label="Predecessor">
          <Select value={form.relatedTask??''} onChange={v=>up('relatedTask',v)}
            options={[{value:'',label:'— None —'},...sortedTasks.filter(t=>t.id!==task.id).map(t=>({value:t.id,label:`${t.wbs||''} ${t.taskName}`.trim()}))]} />
        </FormRow>

        <FormRow label="Dependency Type">
          <Select
            value={String(form.relatedTaskType || 'FS')}
            onChange={v => up('relatedTaskType', v)}
            disabled={!form.relatedTask}
            options={TASK_DEPENDENCY_OPTIONS.map((type) => ({ value: type, label: type }))}
          />
        </FormRow>

        <FormRow label="Lag / Lead (days)">
          <input
            type="number"
            step={1}
            value={String(form.relatedTaskLagDays ?? 0)}
            disabled={!form.relatedTask}
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === '' || raw === '-') {
                up('relatedTaskLagDays', raw);
                return;
              }
              const parsed = Number(raw);
              up('relatedTaskLagDays', Number.isFinite(parsed) ? Math.trunc(parsed) : 0);
            }}
            placeholder="0"
            style={{ fontFamily:'Poppins',fontSize:13,padding:'8px 12px',border:`1.5px solid ${C.border}`,borderRadius:8,outline:'none',width:'100%',boxSizing:'border-box' }}
          />
        </FormRow>
      </div>
      <div style={{ fontSize: 11, color: C.text3, marginTop: -4, marginBottom: 8 }}>
        {canEditEffort ? `Use increments of ${EFFORT_STEP} MD` : 'Parent/main task effort is auto-calculated and cannot be edited.'}
      </div>

      <FormRow label="Quick Insert">
        <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
          <button type="button" onClick={onInsertBefore}
            style={{ padding:'6px 10px', borderRadius:8, border:`1px solid ${C.primary}`, background:C.primaryBg, color:C.primary, cursor:'pointer', fontFamily:'Poppins, sans-serif', fontSize:13, fontWeight:600 }}>
            Insert Before This Task
          </button>
          <button type="button" onClick={onInsertAfter}
            style={{ padding:'6px 10px', borderRadius:8, border:`1px solid ${C.primary}`, background:C.primaryBg, color:C.primary, cursor:'pointer', fontFamily:'Poppins, sans-serif', fontSize:13, fontWeight:600 }}>
            Insert After This Task
          </button>
        </div>
      </FormRow>
      <div style={{ display:'flex', gap:10, justifyContent:'flex-end', marginTop:8 }}>
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn onClick={()=>{
          if(!form.taskName?.trim()) return;
          const normalized = normalizeTaskDateRange(String(form.startDate || ''), String(form.endDate || ''));
          onSave({
            ...form,
            effortManday: canEditEffort ? roundEffortManday(Number(form.effortManday || 0)) : Number(task.effortManday || 0),
            relatedTaskType: form.relatedTask ? toDependencyType(form.relatedTaskType) : 'FS',
            relatedTaskLagDays: form.relatedTask ? Math.trunc(Number(form.relatedTaskLagDays || 0)) : 0,
            startDate: normalized.startDate,
            endDate: normalized.endDate,
            actualFinish: String(form.actualFinish || ''),
            duration: calcDuration(normalized.startDate, normalized.endDate),
          });
          if (normalized.adjusted) {
            toast.success('End date was moved so it is not before the start date');
          }
        }}>Save Changes</Btn>
      </div>
    </Modal>
  );
}

/** Key milestone: an amber flag next to the task name (◆ is already used for parent tasks). */
