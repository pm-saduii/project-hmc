import { supabase } from '../supabase';
import type { Task } from '../../types';
import { objToRow, rowsToObjs } from './core';
import { calcDurationFromDates, normalizeDependencyLagDays, normalizeDependencyType, normalizeEffortManday, recalcParents, recalcStructure } from './taskPlan';

/* Reading a project's tasks and the bulk save helpers shared by taskApi, imports and templates. */

export async function fetchProjectTasks(pid?: string): Promise<{ data: Task[] }> {
  // The API returns at most 1,000 rows per request: page through, or every project's tasks
  // (Dashboard, One Page overview) would be cut off silently. id keeps the order stable between pages.
  const PAGE = 1000;
  const data: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from('tasks').select('*');
    if (pid) q = q.eq('project_id', pid);
    // Prefer new sort_order, fallback to legacy order for older rows.
    q = q.order('sort_order', { ascending: true }).order('order', { ascending: true }).order('id', { ascending: true }).range(from, from + PAGE - 1);
    const { data: page, error } = await q;
    if (error) throw new Error(error.message);
    data.push(...(page || []));
    if (!page || page.length < PAGE) break;
  }
  const tasks = rowsToObjs<Task>(data);
  const normalized = tasks.map((task) => {
    const normalizedEffort = normalizeEffortManday((task as any).effortManday);
    const normalizedDependencyType = normalizeDependencyType((task as any).relatedTaskType);
    const normalizedDependencyLagDays = normalizeDependencyLagDays((task as any).relatedTaskLagDays);
    const withEffort = normalizedEffort !== Number((task as any).effortManday || 0)
      ? { ...task, effortManday: normalizedEffort, relatedTaskType: normalizedDependencyType, relatedTaskLagDays: normalizedDependencyLagDays }
      : {
        ...task,
        effortManday: Number((task as any).effortManday || 0),
        relatedTaskType: normalizedDependencyType,
        relatedTaskLagDays: normalizedDependencyLagDays,
      };
    if (!task.startDate || !task.endDate) return withEffort;
    const calculated = calcDurationFromDates(task);
    return withEffort.duration !== calculated ? { ...withEffort, duration: calculated } : withEffort;
  });
  const mismatches = normalized.filter((task, index) => task.duration !== tasks[index].duration);
  if (mismatches.length > 0) {
    for (const task of mismatches) {
      await supabase.from('tasks').update({ duration: task.duration }).eq('id', task.id);
    }
  }
  return { data: normalized };
}

// ── Bulk task helpers ──────────────────────────────────────────────────────
// Imports/copies/templates build every row (with pre-generated ids so parent and
// predecessor links can point at each other) and insert them in ONE request.
// PostgREST runs a single insert as one statement, so it either fully succeeds
// or leaves nothing behind. Replacements delete the old tasks only after the
// new set is safely stored, so a failure can never leave a half-empty project.

export function newTaskId(): string {
  return window.crypto.randomUUID();
}

export async function insertTaskRowsInOneRequest(rows: Record<string, unknown>[]): Promise<void> {
  // Callers build every row with the same keys, so no column falls back to NULL.
  const { error } = await supabase.from('tasks').insert(rows);
  if (error) throw new Error(error.message);
}

export async function replaceProjectTasks(projectId: string, rows: Record<string, unknown>[]): Promise<void> {
  const { data: oldRows, error: listErr } = await supabase.from('tasks').select('id').eq('project_id', projectId);
  if (listErr) throw new Error(listErr.message);
  const oldIds = (oldRows || []).map((row: { id: string }) => row.id);

  await insertTaskRowsInOneRequest(rows);

  if (oldIds.length) {
    const { error: deleteErr } = await supabase.from('tasks').delete().eq('project_id', projectId).in('id', oldIds);
    if (deleteErr) {
      throw new Error(`New tasks were saved, but the previous tasks could not be removed (${deleteErr.message}). Please retry or remove the old tasks manually.`);
    }
  }
}

export async function recalcAndPersistProject(projectId: string): Promise<Task[]> {
  const all = await fetchProjectTasks(projectId);
  const allTasks = recalcParents(recalcStructure(all.data));
  await persistTaskChanges(all.data, allTasks);
  return allTasks;
}

/** Copy tasks into another project with fresh ids, remapping parent/predecessor links. */
export function buildCopiedTaskRows(sourceTasks: Task[], targetProjectId: string, emptyRelationValue: string | null): Record<string, unknown>[] {
  const idMap = new Map(sourceTasks.map((task) => [task.id, newTaskId()]));
  return sourceTasks.map((srcTask) => {
    const mappedPredecessor = srcTask.relatedTask ? idMap.get(srcTask.relatedTask) : undefined;
    const row = objToRow({
      ...srcTask,
      id: idMap.get(srcTask.id),
      projectId: targetProjectId,
      startDate: null,
      endDate: null,
      actualFinish: null,
      baselineStartDate: null,
      baselineEndDate: null,
      percentComplete: 0,
      status: 'Todo',
      parentId: srcTask.parentId ? (idMap.get(srcTask.parentId) ?? emptyRelationValue) : emptyRelationValue,
      // A predecessor outside the copied set (e.g. "main tasks only") is dropped.
      relatedTask: mappedPredecessor ?? emptyRelationValue,
      relatedTaskType: mappedPredecessor ? normalizeDependencyType(srcTask.relatedTaskType || 'FS') : 'FS',
      relatedTaskLagDays: mappedPredecessor ? normalizeDependencyLagDays(srcTask.relatedTaskLagDays) : 0,
    } as Record<string, unknown>);
    delete row.created_at;
    delete row.updated_at;
    return row;
  });
}

export async function deleteTaskAndChildren(taskId: string): Promise<void> {
  // Find children
  const { data: children } = await supabase
    .from('tasks')
    .select('id')
    .eq('parent_id', taskId);
  if (children) {
    for (const child of children) {
      await deleteTaskAndChildren(child.id);
    }
  }
  await supabase.from('tasks').delete().eq('id', taskId);
}

export async function persistTaskChanges(origTasks: Task[], newTasks: Task[]): Promise<void> {
  // Build a Map for O(1) lookup instead of O(n²) find in loop
  const origById = new Map(origTasks.map((o) => [o.id, o]));
  const writes: PromiseLike<void>[] = [];

  for (const t of newTasks) {
    const orig = origById.get(t.id);
    if (!orig) continue;
    const updates: Record<string, unknown> = {};
    if (orig.wbs !== t.wbs) updates.wbs = t.wbs;
    if (orig.level !== t.level) updates.level = t.level;
    if (orig.sortOrder !== t.sortOrder) updates.sort_order = t.sortOrder;
    if ((orig.parentId || '') !== (t.parentId || '')) updates.parent_id = t.parentId || null;
    if (orig.percentComplete !== t.percentComplete) updates.percent_complete = t.percentComplete;
    if (orig.startDate !== t.startDate) updates.start_date = t.startDate;
    if (orig.endDate !== t.endDate) updates.end_date = t.endDate;
    if (Number(orig.effortManday || 0) !== Number(t.effortManday || 0)) updates.effort_manday = normalizeEffortManday(t.effortManday);
    const calculatedDuration = calcDurationFromDates(t);
    if (t.startDate && t.endDate && orig.duration !== calculatedDuration) updates.duration = calculatedDuration;
    if ((orig.actualFinish || '') !== (t.actualFinish || '')) updates.actual_finish = t.actualFinish || '';
    if (Object.keys(updates).length > 0) {
      writes.push(
        supabase.from('tasks').update(updates).eq('id', t.id).then(({ error }) => {
          if (error) console.error('persistTaskChanges error for task', t.id, error.message);
        })
      );
    }
  }
  // Fire all writes in parallel instead of sequential round-trips
  await Promise.all(writes);
}

// ── Members ─────────────────────────────────────────────────────────────────
