import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { taskApi } from '../../services/api';
import { tasks as tasksData } from '../../queries/projectData';
import { calcDuration, compareWbs } from '../../utils';
import type { Project, Task } from '../../types';
import { type InsertAction, type NewTaskInsert, type PhaseOption, type TaskRow, type TaskStatus, calculateDependencyDateRange, calculateEndDateFromWorkingDays, getTaskStatus, getTodayPassword, isNewTaskInsert, normalizeDateInputToIso, normalizeTaskDateRange, parsePredecessorInput, roundEffortManday, toDependencyType } from './taskUtils';
import { buildSuggestionPreview } from './taskSuggestions';
import type { MoveToMainState, MoveToSubState } from './TaskDialogs';

/*
 * What the Tasks tab does with tasks, in three hooks. TasksTab owns the list, the selection and the views;
 * these hooks own the state of each action and the saves (through the task mutations of React Query).
 */

type SaveTask = (id: string, row: Partial<Task>) => Promise<void>;

/** Plan structure: right-click menu, the inline "new task" row, move to main / sub task, reorder and drag & drop. */
export function useTaskStructure({ projectId, projectTasks, visible, activeProject, effectivePhaseOptions, setSelected, createTask, updateTask, reorderTasks }: {
  projectId: string; projectTasks: Task[]; visible: Task[]; activeProject: Project | null; effectivePhaseOptions: PhaseOption[];
  setSelected: (id: string | null) => void; createTask: (row: Partial<Task>) => Promise<void>; updateTask: SaveTask;
  reorderTasks: (projectId: string, orderedIds: string[]) => Promise<void>;
}) {
  const [contextMenu, setContextMenu] = useState<{ visible: boolean; x: number; y: number; task: Task | null; taskLevel: number }>({ visible: false, x: 0, y: 0, task: null, taskLevel: 0 });
  const [newTaskInsert, setNewTaskInsert] = useState<NewTaskInsert | null>(null);
  const [moveToSubModal, setMoveToSubModal] = useState<MoveToSubState | null>(null);
  const [moveToMainModal, setMoveToMainModal] = useState<MoveToMainState | null>(null);
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; position: 'before' | 'after' } | null>(null);
  const dragTaskIdRef = useRef<string | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);

  const todayIso = new Date().toISOString().slice(0, 10);
  const nextWeekIso = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  const getInsertMeta = (anchor: Task, action: InsertAction) => {
    if (action === 'main-before' || action === 'main-after') {
      return { parentId: '', sortOrder: Number(anchor.sortOrder || 0) + (action === 'main-before' ? -0.5 : 0.5), level: 0 };
    }

    if (action === 'sub-before' || action === 'sub-after') {
      if ((anchor.level ?? 0) === 0) {
        const children = projectTasks
          .filter((t) => t.parentId === anchor.id)
          .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
        const sortOrder = action === 'sub-before'
          ? (children.length ? Number(children[0].sortOrder || 0) - 0.5 : 1)
          : (children.length ? Number(children[children.length - 1].sortOrder || 0) + 1 : 1);
        return { parentId: anchor.id, sortOrder, level: 1 };
      }
      const parentId = anchor.parentId;
      return { parentId, sortOrder: Number(anchor.sortOrder || 0) + (action === 'sub-before' ? -0.5 : 0.5), level: 1 };
    }

    if (action === 'child-before' || action === 'child-after') {
      const parentId = anchor.parentId;
      return { parentId, sortOrder: Number(anchor.sortOrder || 0) + (action === 'child-before' ? -0.5 : 0.5), level: 2 };
    }

    if (action === 'child-under') {
      const children = projectTasks
        .filter((t) => t.parentId === anchor.id)
        .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
      const nextSortOrder = children.length ? Number(children[children.length - 1].sortOrder || 0) + 1 : 1;
      return { parentId: anchor.id, sortOrder: nextSortOrder, level: 2 };
    }

    const children = projectTasks
      .filter((t) => t.parentId === anchor.id)
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
    const nextSortOrder = children.length ? Number(children[children.length - 1].sortOrder || 0) + 1 : 1;
    return { parentId: anchor.id, sortOrder: nextSortOrder, level: 2 };
  };

  const getInsertIndex = (anchor: Task, action: InsertAction) => {
    const index = visible.findIndex((t) => t.id === anchor.id);
    if (index < 0) return visible.length;
    if (action.endsWith('before')) {
      return index;
    }
    const anchorLevel = anchor.level ?? 0;
    let next = index + 1;
    while (next < visible.length && (visible[next].level ?? 0) > anchorLevel) {
      next += 1;
    }
    return next;
  };

  const visibleWithInsert = newTaskInsert ? (() => {
    const result: TaskRow[] = [...visible];
    const anchor = projectTasks.find((t) => t.id === newTaskInsert.anchorId);
    if (!anchor) return result;
    const insertIndex = getInsertIndex(anchor, newTaskInsert.action);
    result.splice(insertIndex, 0, newTaskInsert);
    return result;
  })() : visible;

  const getDescendantIds = (taskId: string): Set<string> => {
    const ids = new Set<string>();
    const queue = [taskId];
    while (queue.length) {
      const cur = queue.shift()!;
      projectTasks
        .filter((t) => t.parentId === cur)
        .forEach((t) => { ids.add(t.id); queue.push(t.id); });
    }
    return ids;
  };

  const availableMoveToSubParents = moveToSubModal
    ? (() => {
      const descendantIds = getDescendantIds(moveToSubModal.task.id);
      return projectTasks
        .filter((t) => {
          if (t.id === moveToSubModal.task.id) return false;
          if (descendantIds.has(t.id)) return false;
          if (moveToSubModal.targetLevel === 1) return !t.parentId;
          return (t.level ?? 0) === 1;
        })
        .sort((a, b) => {
          const byWbs = compareWbs(a.wbs || '', b.wbs || '');
          if (byWbs !== 0) return byWbs;
          return Number(a.sortOrder || 0) - Number(b.sortOrder || 0);
        });
    })()
    : [];

  const availableMoveToMainPositions = moveToMainModal
    ? (() => {
      const roots = projectTasks
        .filter((t) => !t.parentId && t.id !== moveToMainModal.task.id)
        .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
      const options: { value: string; label: string }[] = [];
      for (let i = 1; i <= roots.length + 1; i += 1) {
        if (i <= roots.length) {
          const target = roots[i - 1];
          options.push({ value: String(i), label: `Row ${i} (WBS ${i}) - before ${target.wbs || i}. ${target.taskName}` });
        } else {
          options.push({ value: String(i), label: `Row ${i} (WBS ${i}) - end of main task list` });
        }
      }
      return options;
    })()
    : [];

  const openTaskContextMenu = (task: Task) => (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const taskLevel = task.level ?? 0;
    const margin = 12;
    const x = Math.max(margin, Math.min(e.clientX, window.innerWidth - margin));
    const y = Math.max(margin, Math.min(e.clientY, window.innerHeight - margin));
    setSelected(task.id);
    setContextMenu({ visible: true, x, y, task, taskLevel });
  };

  const handleContextMenuSelect = (action: InsertAction) => {
    const anchor = contextMenu.task;
    if (!anchor) return;
    const { parentId, sortOrder, level } = getInsertMeta(anchor, action);
    setNewTaskInsert({
      id: `new-${Date.now()}`,
      anchorId: anchor.id,
      parentId,
      action,
      sortOrder,
      taskName: '',
      effortManday: 0,
      startDate: todayIso,
      endDate: nextWeekIso,
      duration: calcDuration(todayIso, nextWeekIso),
      actualFinish: '',
      resource: '',
      percentComplete: 0,
      phase: anchor.phase || effectivePhaseOptions[0]?.value || '',
      level,
      relatedTask: '',
      relatedTaskType: 'FS',
      relatedTaskLagDays: 0,
    });
    setContextMenu((prev) => ({ ...prev, visible: false }));
  };

  const handleMoveToMainTask = async () => {
    const anchor = contextMenu.task;
    if (!anchor) return;
    if (!anchor.parentId) {
      toast.error('This task is already a Main Task');
      setContextMenu((prev) => ({ ...prev, visible: false }));
      return;
    }

    const roots = projectTasks
      .filter((t) => !t.parentId && t.id !== anchor.id)
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
    const firstWbs = Number(String(anchor.wbs || '').split('.')[0] || 0);
    const suggestedIndex = Number.isFinite(firstWbs) && firstWbs > 0
      ? Math.min(roots.length + 1, Math.max(1, firstWbs + 1))
      : roots.length + 1;

    setMoveToMainModal({ task: anchor, targetIndex: suggestedIndex });
    setContextMenu((prev) => ({ ...prev, visible: false }));
  };

  const confirmMoveToMainTask = async () => {
    if (!moveToMainModal) return;
    const anchor = moveToMainModal.task;
    const roots = projectTasks
      .filter((t) => !t.parentId && t.id !== anchor.id)
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
    const targetIndex = Math.max(1, Math.min(moveToMainModal.targetIndex, roots.length + 1));
    const insertAt = targetIndex - 1;

    let nextSortOrder = 1;
    if (roots.length === 0) {
      nextSortOrder = 1;
    } else if (insertAt <= 0) {
      nextSortOrder = Number(roots[0].sortOrder || 0) - 0.5;
    } else if (insertAt >= roots.length) {
      nextSortOrder = Number(roots[roots.length - 1].sortOrder || 0) + 1;
    } else {
      const prev = Number(roots[insertAt - 1].sortOrder || 0);
      const next = Number(roots[insertAt].sortOrder || 0);
      nextSortOrder = (prev + next) / 2;
    }

    try {
      await updateTask(anchor.id, {
        parentId: '',
        sortOrder: nextSortOrder,
      });
      toast.success(`Moved to Main Task (WBS ${targetIndex})`);
    } catch {
      toast.error('Failed to move task');
    } finally {
      setMoveToMainModal(null);
    }
  };

  const handleMoveToSubTask = async () => {
    const anchor = contextMenu.task;
    if (!anchor) return;

    const taskLevel = anchor.level ?? 0;
    const targetLevel: 1 | 2 = taskLevel === 1 ? 2 : 1;
    const candidates = projectTasks
      .filter((t) => {
        if (t.id === anchor.id) return false;
        if (targetLevel === 1) return !t.parentId;
        return (t.level ?? 0) === 1;
      })
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));

    if (!candidates.length) {
      toast.error(targetLevel === 1
        ? 'Cannot move to Sub Task Level 1: no target Main Task found'
        : 'Cannot move to Sub Task Level 2: no target Sub Task Level 1 found');
      setContextMenu((prev) => ({ ...prev, visible: false }));
      return;
    }

    setMoveToSubModal({ task: anchor, targetParentId: candidates[0].id, targetLevel });
    setContextMenu((prev) => ({ ...prev, visible: false }));
  };

  const confirmMoveToSubTask = async () => {
    if (!moveToSubModal) return;
    const anchor = moveToSubModal.task;
    const targetParentId = moveToSubModal.targetParentId;
    const targetLevel = moveToSubModal.targetLevel;
    const targetParent = projectTasks.find((t) => t.id === targetParentId);
    if (!targetParent) {
      toast.error(targetLevel === 1 ? 'Target Main Task not found' : 'Target Sub Task Level 1 not found');
      return;
    }

    if (targetLevel === 1 && targetParent.parentId) {
      toast.error('Target for Sub Task Level 1 must be a Main Task');
      return;
    }
    if (targetLevel === 2 && (targetParent.level ?? 0) !== 1) {
      toast.error('Target for Sub Task Level 2 must be Sub Task Level 1');
      return;
    }

    try {
      const children = projectTasks
        .filter((t) => t.parentId === targetParentId)
        .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
      const nextSortOrder = children.length ? Number(children[children.length - 1].sortOrder || 0) + 1 : 1;

      await updateTask(anchor.id, {
        parentId: targetParentId,
        sortOrder: nextSortOrder,
      });
      toast.success(`Moved to Sub Task Level ${targetLevel} under ${targetParent.taskName}`);
    } catch {
      toast.error('Failed to move task');
    } finally {
      setMoveToSubModal(null);
    }
  };

  const handleReorderTask = async (mode: 'up' | 'down' | 'top' | 'bottom') => {
    const anchor = contextMenu.task;
    if (!anchor || !activeProject) return;

    // Sort siblings by WBS — same order the user sees on screen
    const siblings = [...projectTasks]
      .filter((t) => (t.parentId || '') === (anchor.parentId || ''))
      .sort((a, b) => compareWbs(a.wbs || '', b.wbs || ''));
    const index = siblings.findIndex((t) => t.id === anchor.id);

    if (index < 0 || siblings.length <= 1) {
      setContextMenu((prev) => ({ ...prev, visible: false }));
      return;
    }

    let newIndex = index;
    if (mode === 'up') {
      if (index === 0) { toast('Task is already at top'); setContextMenu((prev) => ({ ...prev, visible: false })); return; }
      newIndex = index - 1;
    } else if (mode === 'down') {
      if (index === siblings.length - 1) { toast('Task is already at bottom'); setContextMenu((prev) => ({ ...prev, visible: false })); return; }
      newIndex = index + 1;
    } else if (mode === 'top') {
      if (index === 0) { toast('Task is already at top'); setContextMenu((prev) => ({ ...prev, visible: false })); return; }
      newIndex = 0;
    } else /* bottom */ {
      if (index === siblings.length - 1) { toast('Task is already at bottom'); setContextMenu((prev) => ({ ...prev, visible: false })); return; }
      newIndex = siblings.length - 1;
    }

    // Rebuild sibling list with anchor moved to new position
    const reordered = [...siblings];
    reordered.splice(index, 1);
    reordered.splice(newIndex, 0, anchor);

    try {
      await reorderTasks(activeProject.id, reordered.map((t) => t.id));
      toast.success('Task order updated');
    } catch {
      toast.error('Failed to reorder task');
    } finally {
      setContextMenu((prev) => ({ ...prev, visible: false }));
    }
  };

  const handleTableRowDragStart = (task: Task) => (e: React.DragEvent<HTMLDivElement>) => {
    e.dataTransfer.setData('text/plain', task.id);
    e.dataTransfer.effectAllowed = 'move';
    dragTaskIdRef.current = task.id;
    setDragTaskId(task.id);
  };

  const handleTableRowDragEnd = () => {
    dragTaskIdRef.current = null;
    setDragTaskId(null);
    setDropTarget(null);
  };

  const handleTableRowDragOver = (targetTask: Task) => (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const draggedId = dragTaskIdRef.current || dragTaskId || e.dataTransfer.getData('text/plain');
    if (!draggedId || draggedId === targetTask.id) {
      setDropTarget(null);
      return;
    }

    const draggedTask = projectTasks.find((t) => t.id === draggedId);
    if (!draggedTask) return;
    if ((draggedTask.parentId || '') !== (targetTask.parentId || '')) {
      setDropTarget(null);
      return;
    }

    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    const position: 'before' | 'after' = (e.clientY - rect.top) < (rect.height / 2) ? 'before' : 'after';
    setDropTarget({ id: targetTask.id, position });
    e.dataTransfer.dropEffect = 'move';
  };

  const handleTableRowDrop = (targetTask: Task) => async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const draggedId = dragTaskIdRef.current || dragTaskId || e.dataTransfer.getData('text/plain');
    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    const dropPosition: 'before' | 'after' = (e.clientY - rect.top) < (rect.height / 2) ? 'before' : 'after';
    setDropTarget(null);
    dragTaskIdRef.current = null;
    setDragTaskId(null);

    if (!draggedId || draggedId === targetTask.id) return;
    const draggedTask = projectTasks.find((t) => t.id === draggedId);
    if (!draggedTask) return;
    if ((draggedTask.parentId || '') !== (targetTask.parentId || '')) {
      toast.error('Drag & drop is allowed only within the same group');
      return;
    }

    if (!activeProject) return;

    // Use the exact visual order (WBS-sorted) as the authoritative sequence.
    // Remove the dragged task then re-insert at the desired drop position.
    const siblingsInViewOrder = visible
      .filter((t) => (t.parentId || '') === (targetTask.parentId || ''));

    const withoutDragged = siblingsInViewOrder.filter((t) => t.id !== draggedTask.id);
    const targetIdx = withoutDragged.findIndex((t) => t.id === targetTask.id);
    if (targetIdx < 0) return;

    const insertAt = dropPosition === 'before' ? targetIdx : targetIdx + 1;
    const newOrder = [...withoutDragged];
    newOrder.splice(insertAt, 0, draggedTask);

    try {
      await reorderTasks(activeProject.id, newOrder.map((t) => t.id));
      toast.success('Task moved');
    } catch {
      toast.error('Failed to move task');
    }
  };

  const cancelNewTask = () => setNewTaskInsert(null);

  const saveNewTask = async () => {
    if (!newTaskInsert) return;
    if (!newTaskInsert.taskName.trim()) {
      toast.error('Task Name is required');
      return;
    }
    const normalized = normalizeTaskDateRange(newTaskInsert.startDate, newTaskInsert.endDate);
    const normalizedActualFinish = normalizeDateInputToIso(newTaskInsert.actualFinish);
    try {
      await createTask({
        projectId,
        parentId: newTaskInsert.parentId,
        sortOrder: newTaskInsert.sortOrder,
        taskName: newTaskInsert.taskName,
        effortManday: roundEffortManday(newTaskInsert.effortManday),
        startDate: normalized.startDate,
        endDate: normalized.endDate,
        actualFinish: normalizedActualFinish,
        duration: calcDuration(normalized.startDate, normalized.endDate) || newTaskInsert.duration,
        resource: newTaskInsert.resource,
        phase: newTaskInsert.phase,
        percentComplete: newTaskInsert.percentComplete,
        relatedTask: newTaskInsert.relatedTask,
        relatedTaskType: newTaskInsert.relatedTaskType,
        relatedTaskLagDays: newTaskInsert.relatedTaskLagDays,
      });
      if (normalized.adjusted) {
        toast.success('End date was moved so it is not before the start date');
      }
      toast.success('Task created');
      setNewTaskInsert(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to create';
      toast.error(msg || 'Failed to create');
    }
  };

  useEffect(() => {
    if (!contextMenu.visible) return;
    const handleClick = () => setContextMenu((prev) => ({ ...prev, visible: false }));
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, [contextMenu.visible]);

  useEffect(() => {
    if (!contextMenu.visible) return;
    const menuEl = contextMenuRef.current;
    if (!menuEl) return;

    const margin = 12;
    const rect = menuEl.getBoundingClientRect();
    let nextX = contextMenu.x;
    let nextY = contextMenu.y;

    if (rect.right > window.innerWidth - margin) {
      nextX -= rect.right - (window.innerWidth - margin);
    }
    if (rect.bottom > window.innerHeight - margin) {
      nextY -= rect.bottom - (window.innerHeight - margin);
    }
    if (rect.left < margin) nextX = margin;
    if (rect.top < margin) nextY = margin;

    if (nextX !== contextMenu.x || nextY !== contextMenu.y) {
      setContextMenu((prev) => ({ ...prev, x: Math.round(nextX), y: Math.round(nextY) }));
    }
  }, [contextMenu.visible, contextMenu.x, contextMenu.y, contextMenu.taskLevel]);

  return {
    contextMenu, contextMenuRef, newTaskInsert, setNewTaskInsert, visibleWithInsert, getDescendantIds,
    moveToSubModal, setMoveToSubModal, moveToMainModal, setMoveToMainModal, availableMoveToSubParents, availableMoveToMainPositions,
    openTaskContextMenu, handleContextMenuSelect, handleMoveToMainTask, confirmMoveToMainTask, handleMoveToSubTask, confirmMoveToSubTask, handleReorderTask,
    dragTaskId, dropTarget, handleTableRowDragStart, handleTableRowDragEnd, handleTableRowDragOver, handleTableRowDrop,
    cancelNewTask, saveNewTask,
  };
}

/** Edits made in the table and the board: any field, dates, duration, predecessor, % complete, Kanban status. */
export function useTaskCellEdits({ projectId, projectTasks, updateTask, setNewTaskInsert }: {
  projectId: string; projectTasks: Task[]; updateTask: SaveTask;
  setNewTaskInsert: React.Dispatch<React.SetStateAction<NewTaskInsert | null>>;
}) {
  const handleUpdate = useCallback(async (id: string, updates: Partial<Task>) => {
    try { await updateTask(id, updates); }
    catch { toast.error('Failed to save'); }
  }, [updateTask]);

  const handleCardDragStart = useCallback((task: Task) => (e: React.DragEvent<HTMLDivElement>) => {
    e.dataTransfer.setData('text/plain', task.id);
    e.dataTransfer.effectAllowed = 'move';
  }, []);

  const handleColumnDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
  }, []);

  const handleColumnDrop = useCallback(async (status: TaskStatus, e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const taskId = e.dataTransfer.getData('text/plain');
    if (!taskId) return;
    const task = projectTasks.find((t) => t.id === taskId);
    if (!task) return;
    const currentStatus = getTaskStatus(task);
    if (currentStatus === status) return;
    await handleUpdate(task.id, { status });
  }, [projectTasks, handleUpdate]);

  const handleUpdateDate = useCallback(async (id: string, field: 'startDate' | 'endDate' | 'actualFinish', value: string) => {
    const raw = String(value || '').trim();
    const currentTask = projectTasks.find((task) => task.id === id);
    if (!raw) {
      const updates: Partial<Task> = { [field]: '' };
      if (currentTask && (field === 'startDate' || field === 'endDate')) {
        const nextStart = field === 'startDate' ? '' : String(currentTask.startDate || '');
        const nextEnd = field === 'endDate' ? '' : String(currentTask.endDate || '');
        updates.duration = calcDuration(nextStart, nextEnd);
      }
      try { await updateTask(id, updates); }
      catch { toast.error('Failed to save'); }
      return;
    }
    const iso = normalizeDateInputToIso(raw);
    if (!iso) {
      toast.error('Dates must use the DD/MM/YYYY format');
      return;
    }
    const updates: Partial<Task> = { [field]: iso };
    if (field === 'actualFinish') updates.percentComplete = 100;
    if (currentTask && (field === 'startDate' || field === 'endDate')) {
      const nextStart = field === 'startDate' ? iso : String(currentTask.startDate || '');
      const nextEnd = field === 'endDate'
        ? iso
        : Number(currentTask.duration || 0) > 0
          ? calculateEndDateFromWorkingDays(iso, Number(currentTask.duration))
          : String(currentTask.endDate || '');
      const normalized = normalizeTaskDateRange(nextStart, nextEnd);
      updates.startDate = normalized.startDate;
      updates.endDate = normalized.endDate;
      updates.duration = calcDuration(normalized.startDate, normalized.endDate);
      if (normalized.adjusted) {
        toast.success('End date was moved so it is not before the start date');
      }
    }
    try { await updateTask(id, updates); }
    catch { toast.error('Failed to save'); }
  }, [projectTasks, updateTask]);

  const handleUpdateDuration = useCallback(async (id: string, value: string) => {
    const duration = Number(value);
    if (!Number.isInteger(duration) || duration < 0) {
      toast.error('Days must be a whole number greater than or equal to 0');
      return;
    }
    const currentTask = projectTasks.find((task) => task.id === id);
    if (!currentTask) return;
    const predecessor = currentTask.relatedTask ? projectTasks.find((task) => task.id === currentTask.relatedTask) : undefined;
    const dependencyDates = predecessor && duration > 0
      ? calculateDependencyDateRange(predecessor, toDependencyType(currentTask.relatedTaskType), Number(currentTask.relatedTaskLagDays || 0), duration)
      : null;
    const startDate = dependencyDates?.startDate || String(currentTask.startDate || '');
    const endDate = dependencyDates?.endDate || calculateEndDateFromWorkingDays(startDate, duration);
    try { await updateTask(id, { duration, startDate, endDate }); }
    catch { toast.error('Failed to save'); }
  }, [projectTasks, updateTask]);

  const handleUpdatePredecessor = useCallback(async (task: TaskRow, value: string) => {
    const raw = String(value || '').trim();
    const clearDependency = !raw;
    const parsed = clearDependency ? null : parsePredecessorInput(raw);
    if (!clearDependency && !parsed) {
      toast.error('Invalid predecessors format. Examples: 2, 1FS+2d, 3SS+1d');
      return;
    }

    if (clearDependency) {
      const updates = { relatedTask: '', relatedTaskType: 'FS' as const, relatedTaskLagDays: 0 };
      if (isNewTaskInsert(task)) {
        setNewTaskInsert((current) => current?.id === task.id ? { ...current, ...updates } : current);
      } else {
        try { await updateTask(task.id, updates); }
        catch { toast.error('Failed to save predecessor'); }
      }
      return;
    }

    const matches = projectTasks.filter((item) => String(item.wbs || '').trim() === parsed!.wbs);
    if (matches.length !== 1) {
      toast.error(matches.length ? `WBS ${parsed!.wbs} is not unique` : `Task WBS ${parsed!.wbs} not found`);
      return;
    }
    const predecessor = matches[0];
    if (predecessor.id === task.id) {
      toast.error('Task cannot depend on itself');
      return;
    }

    const taskById = new Map(projectTasks.map((item) => [item.id, item]));
    const visited = new Set<string>();
    let current: Task | undefined = predecessor;
    while (current) {
      if (current.id === task.id || visited.has(current.id)) {
        toast.error('Dependency would create a cycle');
        return;
      }
      visited.add(current.id);
      current = current.relatedTask ? taskById.get(current.relatedTask) : undefined;
    }

    const durationDays = Math.max(1, Math.trunc(Number(task.duration || 0)) || calcDuration(task.startDate, task.endDate) || 1);
    const dependencyDates = calculateDependencyDateRange(predecessor, parsed!.type, parsed!.lagDays, durationDays);
    if (!dependencyDates) {
      toast.error('Predecessor must have a valid Start and Finish date');
      return;
    }

    const updates = {
      relatedTask: predecessor.id,
      relatedTaskType: parsed!.type,
      relatedTaskLagDays: parsed!.lagDays,
      ...dependencyDates,
    };

    if (isNewTaskInsert(task)) {
      setNewTaskInsert((currentTask) => currentTask?.id === task.id ? { ...currentTask, ...updates } : currentTask);
    } else {
      try { await updateTask(task.id, updates); }
      catch { toast.error('Failed to save predecessor'); }
    }
  }, [projectTasks, updateTask]);

  const handlePct = useCallback(async (id: string, pct: number) => {
    try {
      const res = await taskApi.setComplete(id, pct);
      tasksData.setProject(projectId, res.allTasks);
    } catch { toast.error('Failed to save'); }
  }, [projectId]);

  return { handleUpdate, handleCardDragStart, handleColumnDragOver, handleColumnDrop, handleUpdateDate, handleUpdateDuration, handleUpdatePredecessor, handlePct };
}

/** "Suggest dates": the preview, applying it, and the password lock around it. */
export function useDateSuggestions({ projectId, activeProject, projectTasks, setLoading }: {
  projectId: string; activeProject: Project | null; projectTasks: Task[]; setLoading: (loading: boolean) => void;
}) {
  const [suggestModalOpen, setSuggestModalOpen] = useState(false);
  const [isSuggestionLocked, setIsSuggestionLocked] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('task-suggestion-locked') === 'true';
  });
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState('');

  const suggestionPreview = useMemo(() => buildSuggestionPreview(activeProject, projectTasks), [activeProject?.endDate, activeProject?.startDate, projectTasks]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem('task-suggestion-locked', String(isSuggestionLocked));
  }, [isSuggestionLocked]);

  const openSuggestionModal = () => {
    if (isSuggestionLocked) {
      toast.error('Suggestion is locked. Please unlock first.');
      return;
    }
    setSuggestModalOpen(true);
  };

  const toggleSuggestionLock = () => {
    if (!isSuggestionLocked) {
      setIsSuggestionLocked(true);
      setSuggestModalOpen(false);
      toast.success('Suggestion locked');
      return;
    }
    setUnlockPassword('');
    setUnlockModalOpen(true);
  };

  const confirmUnlockSuggestion = () => {
    if (unlockPassword.trim() !== getTodayPassword()) {
      toast.error('Invalid password.');
      return;
    }
    setIsSuggestionLocked(false);
    setUnlockModalOpen(false);
    setUnlockPassword('');
    toast.success('Suggestion unlocked');
  };

  const applySuggestedDates = async () => {
    if (!activeProject?.startDate || !activeProject?.endDate) {
      toast.error('Project start/end date is required');
      return;
    }
    if (suggestionPreview.workingDayCount <= 0) {
      toast.error('Project duration has no working days to suggest');
      return;
    }
    if (!suggestionPreview.assignments.length) {
      toast.error('No leaf tasks found to update');
      return;
    }

    try {
      setLoading(true);
      const result = await taskApi.bulkUpdateDates(projectId, suggestionPreview.assignments.map((assignment) => ({
        id: assignment.id,
        startDate: assignment.startDate,
        endDate: assignment.endDate,
      })));
      tasksData.setProject(projectId, result.allTasks);
      toast.success(`Suggested dates applied to ${suggestionPreview.assignments.length} task(s)`);
      setSuggestModalOpen(false);
    } catch {
      toast.error('Failed to apply suggested dates');
    } finally {
      setLoading(false);
    }
  };

  return {
    suggestionPreview, suggestModalOpen, setSuggestModalOpen, isSuggestionLocked, openSuggestionModal, toggleSuggestionLock, applySuggestedDates,
    unlockModalOpen, setUnlockModalOpen, unlockPassword, setUnlockPassword, confirmUnlockSuggestion,
  };
}
