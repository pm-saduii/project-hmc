import { supabase } from '../supabase';
import type { Task } from '../../types';
import { checkProjectPermission, objToRow, rowToObj } from './core';
import { calcDurationFromDates, normalizeDependencyLagDays, normalizeDependencyType, normalizeEffortManday, recalcParents, recalcStructure } from './taskPlan';

import { deleteTaskAndChildren, fetchProjectTasks, persistTaskChanges, recalcAndPersistProject } from './taskStore';
import { taskBulkApi } from './taskBulk';
export { breakParentCycles, normalizeEffortManday } from './taskPlan';
export { newTaskId, recalcAndPersistProject, replaceProjectTasks } from './taskStore';

export const taskApi = {
  getByProject: fetchProjectTasks,

  saveBaselineOnce: async (projectId: string): Promise<{ data: Task[] }> => {
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    const canWrite = await checkProjectPermission(projectId, 'write', 'tasks');
    if (!canWrite) throw new Error('FORBIDDEN');

    const { data: existingRows, error: existingErr } = await supabase
      .from('tasks')
      .select('id, start_date, end_date, baseline_start_date, baseline_end_date')
      .eq('project_id', projectId);
    if (existingErr) throw new Error(existingErr.message);

    const rows = existingRows || [];
    const alreadySaved = rows.some((row: any) => row.baseline_start_date || row.baseline_end_date);
    if (alreadySaved) throw new Error('BASELINE_ALREADY_SAVED');

    const writes = rows.map((row: any) =>
      supabase
        .from('tasks')
        .update({ baseline_start_date: row.start_date || null, baseline_end_date: row.end_date || null })
        .eq('id', row.id)
    );
    const results = await Promise.all(writes);
    const writeErr = results.find((result) => result.error);
    if (writeErr?.error) throw new Error(writeErr.error.message);

    return taskApi.getByProject(projectId);
  },

  /** Mark / unmark tasks as key milestones in two requests (no plan recalculation needed). */
  setMilestones: async (projectId: string, on: string[], off: string[]): Promise<{ data: Task[] }> => {
    const canWrite = await checkProjectPermission(projectId, 'write', 'tasks');
    if (!canWrite) throw new Error('FORBIDDEN');
    for (const [ids, value] of [[on, true], [off, false]] as const) {
      if (!ids.length) continue;
      const { error } = await supabase.from('tasks').update({ is_milestone: value }).eq('project_id', projectId).in('id', ids);
      if (error) throw new Error(/is_milestone/.test(error.message) ? 'Run the migration 2026-12-07-task-milestone.sql first.' : error.message);
    }
    return taskApi.getByProject(projectId);
  },

  /** Replace the baseline of every task with its current plan dates. */
  resaveBaseline: async (projectId: string): Promise<{ data: Task[] }> => {
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    const canWrite = await checkProjectPermission(projectId, 'write', 'tasks');
    if (!canWrite) throw new Error('FORBIDDEN');
    const { data: rows, error } = await supabase.from('tasks').select('id, start_date, end_date').eq('project_id', projectId);
    if (error) throw new Error(error.message);
    const results = await Promise.all((rows || []).map((row: any) =>
      supabase.from('tasks').update({ baseline_start_date: row.start_date || null, baseline_end_date: row.end_date || null }).eq('id', row.id)));
    const failed = results.find((r) => r.error);
    if (failed?.error) throw new Error(failed.error.message);
    return taskApi.getByProject(projectId);
  },

  create: async (t: Partial<Task>): Promise<{ data: Task; allTasks: Task[] }> => {
    const row = objToRow(t as Record<string, unknown>);
        if (row.effort_manday !== undefined) {
          row.effort_manday = normalizeEffortManday(row.effort_manday);
        }
        if (row.related_task_type !== undefined) {
          row.related_task_type = normalizeDependencyType(row.related_task_type);
        } else {
          row.related_task_type = 'FS';
        }
        if (row.related_task_lag_days !== undefined) {
          row.related_task_lag_days = normalizeDependencyLagDays(row.related_task_lag_days);
        } else {
          row.related_task_lag_days = 0;
        }
        if (!row.related_task) {
          row.related_task_type = 'FS';
          row.related_task_lag_days = 0;
        }

    delete row.id;
    delete row.created_at;

    const requestedOrder = Number(row.order);
    const projectId = String(row.project_id || '');
    const normalizeParent = (v: unknown): string => {
      if (v === null || v === undefined || v === '') return '';
      return String(v);
    };

    // Insert-before/after from UI sends .5 order markers. Convert them to integer slots.
    if (projectId && Number.isFinite(requestedOrder) && !Number.isInteger(requestedOrder)) {
      const insertSlot = Math.max(1, Math.ceil(requestedOrder));
      const targetParent = normalizeParent(row.parent_id);

      const { data: siblingRows, error: siblingErr } = await supabase
        .from('tasks')
        .select('id, "order", parent_id')
        .eq('project_id', projectId);
      if (siblingErr) throw new Error(siblingErr.message);

      const siblings = (siblingRows || [])
        .filter((s) => normalizeParent(s.parent_id) === targetParent)
        .filter((s) => Number(s.order) >= insertSlot)
        .sort((a, b) => Number(b.order) - Number(a.order));

      for (const s of siblings) {
        await supabase
          .from('tasks')
          .update({ order: Number(s.order) + 1 })
          .eq('id', s.id);
      }

      row.order = insertSlot;
    }

    if (Number.isFinite(requestedOrder) && Number.isInteger(requestedOrder)) {
      row.order = requestedOrder;
    }

    // permission: must have write access to project
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    const okCreate = await checkProjectPermission(projectId, 'write', 'tasks');
    if (!okCreate) throw new Error('FORBIDDEN');

    const { data, error } = await supabase
      .from('tasks')
      .insert(row)
      .select()
      .single();
    if (error) throw new Error(error.message);
    const created = rowToObj<Task>(data);
    // Fetch all tasks and recalc full structure + parent dates/percent
    const all = await taskApi.getByProject(created.projectId);
    const structured = recalcStructure(all.data);
    const allTasks = recalcParents(structured);
    await persistTaskChanges(all.data, allTasks);
    return { data: created, allTasks };
  },

  update: async (id: string, t: Partial<Task>): Promise<{ data: Task; allTasks: Task[] }> => {
    const row = objToRow(t as Record<string, unknown>);
        if (row.effort_manday !== undefined) {
          row.effort_manday = normalizeEffortManday(row.effort_manday);
        }
        if (row.related_task_type !== undefined) {
          row.related_task_type = normalizeDependencyType(row.related_task_type);
        }
        if (row.related_task_lag_days !== undefined) {
          row.related_task_lag_days = normalizeDependencyLagDays(row.related_task_lag_days);
        }
        if (row.related_task !== undefined && !row.related_task) {
          if (row.related_task_type === undefined) row.related_task_type = 'FS';
          if (row.related_task_lag_days === undefined) row.related_task_lag_days = 0;
        }

    delete row.id;
    delete row.created_at;
    // permission: must have write access to project
    const { data: existing } = await supabase.from('tasks').select('project_id, phase').eq('id', id).maybeSingle();
    const projectIdForUpdate = (existing as any)?.project_id || row.project_id;
    if (!projectIdForUpdate) throw new Error('MISSING_PROJECT_ID');
    const okUpdate = await checkProjectPermission(projectIdForUpdate, 'write', 'tasks');
    if (!okUpdate) throw new Error('FORBIDDEN');

    // A task may not become a child of itself or of one of its own descendants.
    const newParentId = row.parent_id ? String(row.parent_id) : '';
    if (newParentId) {
      if (newParentId === id) throw new Error('A task cannot be its own parent');
      const { data: links, error: linksErr } = await supabase
        .from('tasks')
        .select('id, parent_id')
        .eq('project_id', projectIdForUpdate);
      if (linksErr) throw new Error(linksErr.message);
      const parentOf = new Map((links || []).map((link: { id: string; parent_id: string | null }) => [String(link.id), String(link.parent_id || '')]));
      const seen = new Set<string>();
      let cursor = newParentId;
      while (cursor && !seen.has(cursor)) {
        if (cursor === id) throw new Error('Cannot move a task under one of its own sub tasks');
        seen.add(cursor);
        cursor = parentOf.get(cursor) || '';
      }
    }

    const { data, error } = await supabase
      .from('tasks')
      .update(row)
      .eq('id', id)
      .select()
      .single();
    let updatedData = data;
    if (error) {
      const statusValue = row.status as string | undefined;
      if (statusValue !== undefined) {
        const statusAlternatives: Record<string, string> = {
          'Block/Delay': 'Blocked/Delay',
          'Blocked/Delay': 'Block/Delay',
          'Review': 'Block/Delay',
        };
        const altStatus = statusAlternatives[statusValue];
        if (altStatus) {
          const retry = await supabase
            .from('tasks')
            .update({ ...row, status: altStatus })
            .eq('id', id)
            .select()
            .single();
          if (!retry.error) {
            updatedData = retry.data;
          }
        }
      }
      if (!updatedData) {
        const fallbackRow = { ...row } as Record<string, unknown>;
        delete fallbackRow.status;
        if (fallbackRow.percent_complete === undefined && statusValue !== undefined) {
          if (statusValue === 'Todo') fallbackRow.percent_complete = 0;
          else if (statusValue === 'Done') fallbackRow.percent_complete = 100;
          else fallbackRow.percent_complete = 1;
        }
        const retry = await supabase
          .from('tasks')
          .update(fallbackRow)
          .eq('id', id)
          .select()
          .single();
        if (retry.error) throw new Error(retry.error.message);
        updatedData = retry.data;
      }
    }
    const updated = rowToObj<Task>(updatedData);

    // If this is a main/root task and its phase was changed, propagate the phase to all descendant subtasks.
    // (The Edit Task form always sends the phase: only act when it is different, or every save of a main
    // task re-writes all its subtasks.)
    const phaseChanged = row.phase !== undefined && String(row.phase || '') !== String((existing as { phase?: string } | null)?.phase || '');
    if (phaseChanged && (!updated.parentId || updated.parentId === '')) {
      const allTasksForProject = await taskApi.getByProject(updated.projectId);
      const childrenByParent = allTasksForProject.data.reduce<Record<string, Task[]>>((map, task) => {
        const pid = String(task.parentId || '');
        map[pid] = map[pid] || [];
        map[pid].push(task);
        return map;
      }, {});
      const descendantIds: string[] = [];
      const queue = [updated.id];
      while (queue.length) {
        const parentId = queue.shift()!;
        const children = childrenByParent[parentId] || [];
        for (const child of children) {
          descendantIds.push(child.id);
          queue.push(child.id);
        }
      }
      if (descendantIds.length) {
        const { error: phaseErr } = await supabase
          .from('tasks')
          .update({ phase: updated.phase })
          .in('id', descendantIds);
        if (phaseErr) throw new Error(phaseErr.message);
      }
    }

    const all = await taskApi.getByProject(updated.projectId);
    const structured = recalcStructure(all.data);
    const allTasks = recalcParents(structured);
    await persistTaskChanges(all.data, allTasks);
    return { data: updated, allTasks };
  },

  reorderSiblings: async (projectId: string, orderedIds: string[]): Promise<{ allTasks: Task[] }> => {
    const ok = await checkProjectPermission(projectId, 'write', 'tasks');
    if (!ok) throw new Error('FORBIDDEN');
    // Assign clean, monotonically-increasing sort_order values so recalcStructure
    // will produce the exact WBS sequence that matches the desired visual order.
    // Use individual UPDATE queries (not upsert) to avoid accidentally clearing
    // other columns via partial upsert semantics.
    const writeResults = await Promise.all(
      orderedIds.map((id, i) =>
        supabase.from('tasks').update({ sort_order: (i + 1) * 1000 }).eq('id', id)
      )
    );
    const writeError = writeResults.find((r) => r.error);
    if (writeError?.error) throw new Error(writeError.error.message);
    const all = await taskApi.getByProject(projectId);
    const structured = recalcStructure(all.data);
    const allTasks = recalcParents(structured);
    await persistTaskChanges(all.data, allTasks);
    return { allTasks };
  },

  /** Save many task date ranges, then recalculate parents once (instead of once per task). */
  bulkUpdateDates: async (projectId: string, assignments: Array<{ id: string; startDate: string; endDate: string }>): Promise<{ allTasks: Task[] }> => {
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'tasks')) throw new Error('FORBIDDEN');
    const CHUNK = 20;
    for (let i = 0; i < assignments.length; i += CHUNK) {
      const results = await Promise.all(assignments.slice(i, i + CHUNK).map((item) =>
        supabase
          .from('tasks')
          .update({
            start_date: item.startDate,
            end_date: item.endDate,
            duration: calcDurationFromDates({ startDate: item.startDate, endDate: item.endDate } as Task),
          })
          .eq('id', item.id)
          .eq('project_id', projectId)
      ));
      const failed = results.find((result) => result.error);
      if (failed?.error) throw new Error(failed.error.message);
    }
    return { allTasks: await recalcAndPersistProject(projectId) };
  },

  setComplete: async (id: string, pct: number): Promise<{ allTasks: Task[] }> => {
    const { data: existing, error: lookupError } = await supabase.from('tasks').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    const canWrite = await checkProjectPermission(projectId, 'write', 'tasks');
    if (!canWrite) throw new Error('FORBIDDEN');
    const { data, error } = await supabase
      .from('tasks')
      .update({ percent_complete: pct })
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    const task = rowToObj<Task>(data);
    // Recalculate full structure + parent percentages and dates on client side
    const all = await taskApi.getByProject(task.projectId);
    const structured = recalcStructure(all.data);
    const allTasks = recalcParents(structured);
    await persistTaskChanges(all.data, allTasks);
    return { allTasks };
  },

  remove: async (id: string): Promise<{ allTasks: Task[] }> => {
    // Get task first to know project
    const { data: taskData } = await supabase
      .from('tasks')
      .select('project_id')
      .eq('id', id)
      .single();
    const projectId = taskData?.project_id;
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    const okRemove = await checkProjectPermission(projectId, 'write', 'tasks');
    if (!okRemove) throw new Error('FORBIDDEN');
    // Delete task and children
    await deleteTaskAndChildren(id);
    if (projectId) {
      const all = await taskApi.getByProject(projectId);
      const structured = recalcStructure(all.data);
      const allTasks = recalcParents(structured);
      await persistTaskChanges(all.data, allTasks);
      return { allTasks };
    }
    return { allTasks: [] };
  },

  ...taskBulkApi,
};
