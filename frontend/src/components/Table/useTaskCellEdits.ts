import React, { useCallback } from 'react';
import toast from 'react-hot-toast';
import { taskApi } from '../../services/api';
import { tasks as tasksData } from '../../queries/projectData';
import { calcDuration } from '../../utils';
import type { Task } from '../../types';
import { type NewTaskInsert, type TaskRow, type TaskStatus, calculateDependencyDateRange, calculateEndDateFromWorkingDays, getTaskStatus, isNewTaskInsert, normalizeDateInputToIso, normalizeTaskDateRange, parsePredecessorInput, toDependencyType } from './taskUtils';

/* Table / board edit hook. Part of the Tasks tab; saves go through the task mutations of React Query. */

type SaveTask = (id: string, row: Partial<Task>) => Promise<void>;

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

