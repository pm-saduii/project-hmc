import React from 'react';
import { Pencil, Trash2, Check, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { EditableCell, C } from '../Common';
import { hasChildren, calcDuration, isoToDmy, resourceLabel } from '../../utils';
import type { Member, Task, ViewMode } from '../../types';
import type { DeliverableStatus } from '../../services/methodology';
import { DeliverablesMark, MilestoneMark, PctCell } from './TaskCells';
import { NewTaskInsert, ROW_H, TaskColumnId, TaskRow, calculateDependencyDateRange, calculateEndDateFromWorkingDays, formatPredecessorInput, isNewTaskInsert, normalizeDateInputToIso, normalizeTaskDateRange, roundEffortManday, toDependencyType, toDisplayDmy } from './taskUtils';

/** What every table row needs from TasksTab: shared state and the edit handlers. Built once per render. */
export interface TaskRowCtx {
  cancelNewTask: () => void;
  deliverablesByTask: Record<string, { deliverableId: string; name: string; status: DeliverableStatus }[]>;
  dragTaskId: string | null;
  dropTarget: { id: string; position: 'before' | 'after' } | null;
  expanded: Set<string>;
  handlePct: (id: string, pct: number) => unknown;
  handleTableRowDragEnd: () => void;
  handleTableRowDragOver: (task: Task) => (e: React.DragEvent<HTMLDivElement>) => void;
  handleTableRowDragStart: (task: Task) => (e: React.DragEvent<HTMLDivElement>) => void;
  handleTableRowDrop: (task: Task) => (e: React.DragEvent<HTMLDivElement>) => unknown;
  handleUpdate: (id: string, updates: Partial<Task>) => unknown;
  handleUpdateDate: (id: string, field: 'startDate' | 'endDate' | 'actualFinish', value: string) => unknown;
  handleUpdateDuration: (id: string, value: string) => unknown;
  handleUpdatePredecessor: (task: TaskRow, value: string) => unknown;
  isColumnVisible: (columnId: TaskColumnId) => boolean;
  openTaskContextMenu: (task: Task) => (e: React.MouseEvent<HTMLDivElement>) => void;
  projectMembers: Member[];
  projectTasks: Task[];
  renderedColumnWidths: number[];
  requestDelete: (task: Task) => void;
  saveNewTask: () => unknown;
  selected: string | null;
  setEditModal: (task: Task | null) => void;
  setNewTaskInsert: React.Dispatch<React.SetStateAction<NewTaskInsert | null>>;
  setSelected: (id: string | null) => void;
  tasks: Task[];
  todayIsoDate: string;
  toggle: (id: string) => void;
  view: ViewMode;
}

/** One row of the task table (a saved task, or the inline "new task" row). */
export function TaskTableRow({ task, i, ctx }: { task: TaskRow; i: number; ctx: TaskRowCtx }) {
  const {
    cancelNewTask,
    deliverablesByTask,
    dragTaskId,
    dropTarget,
    expanded,
    handlePct,
    handleTableRowDragEnd,
    handleTableRowDragOver,
    handleTableRowDragStart,
    handleTableRowDrop,
    handleUpdate,
    handleUpdateDate,
    handleUpdateDuration,
    handleUpdatePredecessor,
    isColumnVisible,
    openTaskContextMenu,
    projectMembers,
    projectTasks,
    renderedColumnWidths,
    requestDelete,
    saveNewTask,
    selected,
    setEditModal,
    setNewTaskInsert,
    setSelected,
    tasks,
    todayIsoDate,
    toggle,
    view,
  } = ctx;
  const isNew = isNewTaskInsert(task);
  const isPar = !isNew && hasChildren(projectTasks, task.id);
  const isExp = !isNew && expanded.has(task.id);
  const isSel = selected === task.id;
  const rowTask = task as Task;
  const newRow = task as NewTaskInsert;
  const canEditEffort = isNew ? !!newRow.parentId : (!isPar && !!rowTask.parentId);
  const level = isNew ? newRow.level : rowTask.level ?? 0;
  const durationDays = isNew ? newRow.duration : rowTask.duration;
  const isDropBefore = !isNew && dropTarget?.id === rowTask.id && dropTarget.position === 'before';
  const isDropAfter = !isNew && dropTarget?.id === rowTask.id && dropTarget.position === 'after';
  return (
    <div key={task.id}
      draggable={!isNew}
      onDragStart={!isNew ? handleTableRowDragStart(rowTask) : undefined}
      onDragEnd={!isNew ? handleTableRowDragEnd : undefined}
      onDragOver={!isNew ? handleTableRowDragOver(rowTask) : undefined}
      onDrop={!isNew ? handleTableRowDrop(rowTask) : undefined}
      onClick={() => setSelected(task.id)}
      onContextMenu={!isNew ? openTaskContextMenu(rowTask) : undefined}
      style={{
        display:'flex', alignItems:'center', height:ROW_H, width:view === 'table' ? '100%' : undefined, minWidth:view === 'table' ? 0 : undefined,
        borderTop: isDropBefore ? `2px solid ${C.primary}` : '1px solid transparent',
        borderBottom: isDropAfter ? `2px solid ${C.primary}` : `1px solid ${C.border}`,
        background: isNew ? C.primaryBg : isSel ? C.primaryBg : i % 2 === 0 ? C.white : C.bg,
        borderLeft: isSel ? `3px solid ${C.primary}` : '3px solid transparent',
        cursor: !isNew ? (dragTaskId === rowTask.id ? 'grabbing' : 'grab') : 'pointer',
        flexShrink:0,
      }}>
      {isColumnVisible('wbs') && (
        <div style={{ width:renderedColumnWidths[0], minWidth:renderedColumnWidths[0], padding:'0 8px', fontSize:11, color:C.text3, fontFamily:'Poppins, sans-serif', flexShrink:0 }}>{isNew ? '—' : rowTask!.wbs}</div>
      )}
      {isColumnVisible('taskName') && (
        <div style={{
          width: renderedColumnWidths[1],
          minWidth: renderedColumnWidths[1],
          padding:`0 4px 0 ${8 + level * 20}px`,
          display:'flex', alignItems:'center', gap:4, flexShrink:0
        }}>
          {!isNew && (isPar ? (
            <button onClick={e => { e.stopPropagation(); toggle(rowTask.id); }}
              style={{ width:18, height:18, background:C.primaryBg, border:`1px solid ${C.primary}33`, borderRadius:4, cursor:'pointer', color:C.primary, padding:0, fontSize:11, flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center' }}>
              {isExp ? '▾' : '▸'}
            </button>
          ) : (
            <span style={{ width:18, flexShrink:0, display:'inline-flex', justifyContent:'center' }}>
              {!isNew && !!rowTask.parentId && <span style={{ color:C.border2, fontSize:11 }}>└</span>}
            </span>
          ))}
          {!isNew && isPar && <span style={{ color:C.primary, fontSize:11, flexShrink:0 }}>◆</span>}
          <EditableCell
            value={isNew ? newRow.taskName : rowTask.taskName}
            onSave={(v) => {
              if (isNew) setNewTaskInsert((prev) => prev ? { ...prev, taskName: v } : prev);
              else handleUpdate(rowTask.id, { taskName: v });
            }}
          />
          {!isNew && rowTask.visibility === 'internal' && (
            <span title="Internal task: not shown to the customer (External Status, Weekly status, customer PDF)" style={{ flexShrink:0, fontSize:11, fontWeight:700, color:'#475569', background:'#E2E8F0', padding:'0 6px', borderRadius:999 }}>🔒 Internal</span>
          )}
          {!isNew && rowTask.isMilestone && <MilestoneMark />}
          {!isNew && (deliverablesByTask[rowTask.id] || []).length > 0 && <DeliverablesMark list={deliverablesByTask[rowTask.id]} />}
        </div>
      )}
      {isColumnVisible('duration') && (
        <div style={{ width:renderedColumnWidths[2], minWidth:renderedColumnWidths[2], padding:'0 6px', flexShrink:0 }}>
          <EditableCell
            type="number"
            value={String(durationDays)}
            placeholder="0"
            onSave={(value) => {
              const duration = Number(value);
              if (!Number.isInteger(duration) || duration < 0) {
                toast.error('Days must be a whole number greater than or equal to 0');
                return;
              }
              if (isNew) {
                const predecessor = newRow.relatedTask ? projectTasks.find((task) => task.id === newRow.relatedTask) : undefined;
                const dependencyDates = predecessor && duration > 0
                  ? calculateDependencyDateRange(predecessor, toDependencyType(newRow.relatedTaskType), Number(newRow.relatedTaskLagDays || 0), duration)
                  : null;
                setNewTaskInsert((prev) => prev ? {
                  ...prev,
                  duration,
                  startDate: dependencyDates?.startDate || prev.startDate,
                  endDate: dependencyDates?.endDate || calculateEndDateFromWorkingDays(prev.startDate, duration),
                } : prev);
              } else {
                handleUpdateDuration(rowTask.id, value);
              }
            }}
          />
        </div>
      )}
      {isColumnVisible('predecessors') && (
        <div style={{ width:renderedColumnWidths[3], minWidth:renderedColumnWidths[3], padding:'0 6px', flexShrink:0 }}>
          <EditableCell
            value={formatPredecessorInput(task, projectTasks)}
            placeholder="e.g. 1FS+2d"
            onSave={(value) => handleUpdatePredecessor(task, value)}
          />
        </div>
      )}
      {isColumnVisible('startDate') && (
        <div style={{ width:renderedColumnWidths[4], minWidth:renderedColumnWidths[4], padding:'0 6px', flexShrink:0 }}>
          <EditableCell
            type="date"
            value={isNew ? toDisplayDmy(newRow.startDate) : isoToDmy(rowTask.startDate)}
            placeholder="—"
            onSave={(v) => {
              if (isNew) setNewTaskInsert((prev) => {
                if (!prev) return prev;
                const normalized = normalizeTaskDateRange(v, calculateEndDateFromWorkingDays(normalizeDateInputToIso(v), prev.duration));
                if (normalized.adjusted) {
                  toast.success('End date was moved so it is not before the start date');
                }
                return { ...prev, startDate: normalized.startDate, endDate: normalized.endDate };
              });
              else handleUpdateDate(rowTask.id, 'startDate', v);
            }}
            alwaysSave
            style={{ color:isNew ? C.text : isPar ? C.text3 : C.text }}
          />
        </div>
      )}
      {isColumnVisible('endDate') && (
        <div style={{ width:renderedColumnWidths[5], minWidth:renderedColumnWidths[5], padding:'0 6px', flexShrink:0 }}>
          <EditableCell
            type="date"
            value={isNew ? toDisplayDmy(newRow.endDate) : isoToDmy(rowTask.endDate)}
            placeholder="—"
            onSave={(v) => {
              if (isNew) setNewTaskInsert((prev) => {
                if (!prev) return prev;
                const normalized = normalizeTaskDateRange(prev.startDate, v);
                if (normalized.adjusted) {
                  toast.success('End date was moved so it is not before the start date');
                }
                return { ...prev, startDate: normalized.startDate, endDate: normalized.endDate, duration: calcDuration(normalized.startDate, normalized.endDate) };
              });
              else handleUpdateDate(rowTask.id, 'endDate', v);
            }}
            alwaysSave
            style={{ color:isNew ? C.text : isPar ? C.text3 : C.text }}
          />
        </div>
      )}
      {isColumnVisible('actualFinish') && (
        <div style={{ width:renderedColumnWidths[6], minWidth:renderedColumnWidths[6], padding:'0 6px', flexShrink:0 }}>
          <EditableCell
            type="date"
            value={isNew ? toDisplayDmy(newRow.actualFinish) : rowTask.actualFinish ? isoToDmy(rowTask.actualFinish) : ''}
            placeholder="—"
            onSave={(v) => {
              if (isNew) setNewTaskInsert((prev) => prev ? { ...prev, actualFinish: normalizeDateInputToIso(v), percentComplete: v ? 100 : prev.percentComplete } : prev);
              else handleUpdateDate(rowTask.id, 'actualFinish', v);
            }}
            alwaysSave
            style={{ color:isNew ? C.text3 : rowTask.actualFinish ? C.green : C.text3 }}
          />
        </div>
      )}
      {isColumnVisible('percentComplete') && (
        <div style={{ width:renderedColumnWidths[7], minWidth:renderedColumnWidths[7], padding:'0 6px', flexShrink:0 }}>
          {isNew ? (
            <PctCell value={newRow.percentComplete} isParent={false} onSave={(n) => setNewTaskInsert((prev) => prev ? { ...prev, percentComplete: n } : prev)} />
          ) : (
            <PctCell value={rowTask.percentComplete} isParent={isPar} onSave={(n) => handlePct(rowTask.id, n)} />
          )}
        </div>
      )}
      {isColumnVisible('scheduleStatus') && (
        <div style={{ width:renderedColumnWidths[8], minWidth:renderedColumnWidths[8], padding:'0 6px', flexShrink:0 }}>
          {isNew ? (
            <span style={{ color:C.text3 }}>—</span>
          ) : (() => {
            const isDone = Number(rowTask.percentComplete) >= 100;
            const status = isDone ? 'Done' : rowTask.endDate ? rowTask.endDate < todayIsoDate ? 'Delay' : 'Ontrack' : '';
            const isDelayed = status === 'Delay';
            return (
              status
                ? <span style={{ display:'inline-flex', alignItems:'center', padding:'3px 7px', borderRadius:5, background:isDelayed ? C.redBg : C.greenBg, color:isDelayed ? C.red : C.green, fontSize:11, fontWeight:700 }}>{status}</span>
                : <span style={{ color:C.text3 }}>—</span>
            );
          })()}
        </div>
      )}
      {isColumnVisible('effortManday') && (
        <div style={{ width:renderedColumnWidths[9], minWidth:renderedColumnWidths[9], padding:'0 6px', fontSize:11, color:C.text2, fontFamily:'Poppins, sans-serif', flexShrink:0 }}>
          {isNew ? (
            <EditableCell
              value={String(newRow.effortManday || 0)}
              placeholder="0"
              onSave={(v) => {
                const next = roundEffortManday(Number(v) || 0);
                setNewTaskInsert((prev) => prev ? { ...prev, effortManday: next } : prev);
              }}
              style={{ color: canEditEffort ? C.text : C.text3 }}
            />
          ) : (
            canEditEffort ? (
              <EditableCell
                value={String(Number(rowTask.effortManday || 0))}
                placeholder="0"
                onSave={(v) => handleUpdate(rowTask.id, { effortManday: roundEffortManday(Number(v) || 0) })}
              />
            ) : (
              <span title="Auto-calculated from child tasks" style={{ color: C.text3, fontWeight: 600 }}>
                {Number(rowTask.effortManday || 0).toFixed(3)}
              </span>
            )
          )}
        </div>
      )}
      {isColumnVisible('resource') && (
        <div style={{ width:renderedColumnWidths[10], minWidth:renderedColumnWidths[10], padding:'0 6px', display:'flex', alignItems:'center', gap:5, flexShrink:0 }}>
          <EditableCell
            value={isNew ? newRow.resource : rowTask.resource}
            display={isNew ? undefined : resourceLabel(rowTask.resource, projectMembers)}
            onSave={(v) => {
              if (isNew) setNewTaskInsert((prev) => prev ? { ...prev, resource: v } : prev);
              else handleUpdate(rowTask.id, { resource: v });
            }}
            placeholder="Assign..."
          />
        </div>
      )}
      {isColumnVisible('actions') && (
        <div style={{ width:renderedColumnWidths[11], minWidth:renderedColumnWidths[11], padding:'0 5px', flexShrink:0, display:'flex', gap:4, justifyContent:'center' }}>
          {isNew ? (
            <>
              <button onClick={e => { e.stopPropagation(); saveNewTask(); }}
                title="Save"
                style={{ width:22, height:22, display:'inline-flex', alignItems:'center', justifyContent:'center', background:C.primaryBg, border:'none', borderRadius:5, cursor:'pointer', color:C.primary }}>
                <Check size={12} />
              </button>
              <button onClick={e => { e.stopPropagation(); cancelNewTask(); }}
                title="Cancel"
                style={{ width:22, height:22, display:'inline-flex', alignItems:'center', justifyContent:'center', background:C.border2, border:'none', borderRadius:5, cursor:'pointer', color:C.text2 }}>
                <X size={12} />
              </button>
            </>
          ) : (
            <>
              <button onClick={e => { e.stopPropagation(); setEditModal(rowTask); }}
                title="Edit"
                style={{ width:22, height:22, display:'inline-flex', alignItems:'center', justifyContent:'center', background:C.primaryBg, border:'none', borderRadius:5, cursor:'pointer', color:C.primary }}>
                <Pencil size={12} />
              </button>
              <button onClick={e => { e.stopPropagation(); requestDelete(rowTask); }}
                title="Delete"
                style={{ width:22, height:22, display:'inline-flex', alignItems:'center', justifyContent:'center', background:C.redBg, border:'none', borderRadius:5, cursor:'pointer', color:C.red }}>
                <Trash2 size={12} />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
