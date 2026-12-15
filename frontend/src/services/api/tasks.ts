import { compareWbs } from '../../utils';
import { supabase } from '../supabase';
import { parseISO, isValid } from 'date-fns';
import type { Task, MasterCode } from '../../types';
import { TASK_DEPENDENCY_TYPES, checkProjectPermission, objToRow, rowToObj, rowsToObjs } from './core';
import { masterCodeApi } from './masterCodes';

export const taskApi = {
  getByProject: async (pid?: string): Promise<{ data: Task[] }> => {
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
  },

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

  /**
   * Append a tree of new tasks (no dates) after the project's existing tasks, in one insert.
   * `nodes` are in display order; `parentKey` refers to an earlier node. Returns the new task id of each key.
   */
  appendTree: async (projectId: string, nodes: Array<{ key: string; parentKey: string | null; taskName: string }>): Promise<{ data: Task[]; ids: Record<string, string> }> => {
    const okWrite = await checkProjectPermission(projectId, 'write', 'tasks');
    if (!okWrite) throw new Error('FORBIDDEN');
    const existing = (await taskApi.getByProject(projectId)).data;
    const emptyRelationValue: string | null = existing.some((t) => t.parentId === '' || t.relatedTask === '') ? '' : null;
    let next = existing.reduce((m, t) => Math.max(m, Number(t.sortOrder) || 0, Number((t as any).order) || 0), 0);
    const ids: Record<string, string> = {};
    const levels: Record<string, number> = {};
    const rows = nodes.map((n) => {
      const id = newTaskId();
      ids[n.key] = id;
      levels[n.key] = n.parentKey ? (levels[n.parentKey] ?? 0) + 1 : 0;
      next += 1;
      return {
        id, project_id: projectId, wbs: '', task_name: n.taskName, effort_manday: 0,
        start_date: null, end_date: null, actual_finish: null, baseline_start_date: null, baseline_end_date: null,
        phase: '', duration: 0, percent_complete: 0, status: 'Todo', resource: '',
        related_task: emptyRelationValue, related_task_type: 'FS', related_task_lag_days: 0,
        parent_id: n.parentKey ? ids[n.parentKey] : emptyRelationValue, level: levels[n.key], sort_order: next, order: next,
      } as Record<string, unknown>;
    });
    if (rows.length) await insertTaskRowsInOneRequest(rows);
    return { data: await recalcAndPersistProject(projectId), ids };
  },

  copyFromProject: async (sourceProjectId: string, targetProjectId: string, scope: 'all' | 'main' = 'all'): Promise<{ data: Task[] }> => {
    const canWriteTarget = await checkProjectPermission(targetProjectId, 'write', 'tasks');
    if (!canWriteTarget) throw new Error('FORBIDDEN');
    const src = await taskApi.getByProject(sourceProjectId);
    const selectedSource = scope === 'main'
      ? src.data.filter((t) => !t.parentId)
      : src.data;

    const usesEmptyStringRelations = selectedSource.some(
      (t) => t.parentId === '' || t.relatedTask === ''
    );
    const emptyRelationValue: string | null = usesEmptyStringRelations ? '' : null;

    const rows = buildCopiedTaskRows(selectedSource, targetProjectId, emptyRelationValue);
    if (rows.length) await insertTaskRowsInOneRequest(rows);
    return { data: await recalcAndPersistProject(targetProjectId) };
  },

  replaceFromProject: async (sourceProjectId: string, targetProjectId: string): Promise<{ data: Task[] }> => {
    const canWriteTarget = await checkProjectPermission(targetProjectId, 'write', 'tasks');
    if (!canWriteTarget) throw new Error('FORBIDDEN');

    const src = await taskApi.getByProject(sourceProjectId);
    const emptyRelationValue: string | null = src.data.some((t) => t.parentId === '' || t.relatedTask === '') ? '' : null;
    const rows = buildCopiedTaskRows(src.data, targetProjectId, emptyRelationValue);
    if (!rows.length) throw new Error('SOURCE_PROJECT_HAS_NO_TASKS');
    await replaceProjectTasks(targetProjectId, rows);
    return { data: await recalcAndPersistProject(targetProjectId) };
  },

  replaceByImport: async (projectId: string, importedTasks: Array<Partial<Task> & { parentWbs?: string; predecessorWbs?: string; predecessorType?: string; predecessorLagDays?: number }>): Promise<{ data: Task[] }> => {
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    const okWrite = await checkProjectPermission(projectId, 'write', 'tasks');
    if (!okWrite) throw new Error('FORBIDDEN');

    const clean = (value: unknown) => String(value ?? '').trim();
    const toDate = (value: unknown) => {
      const text = clean(value);
      if (!text) return '';
      return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
    };
    const toPercent = (value: unknown) => {
      const num = Number(value ?? 0);
      return Number.isFinite(num) ? Math.min(100, Math.max(0, Math.round(num))) : 0;
    };
    const toEffort = (value: unknown) => normalizeEffortManday(Number(value ?? 0));
    const allowedStatuses = new Set(['Todo', 'In Progress', 'Block/Delay', 'Done']);

    const rows = importedTasks.map((item, index) => ({
      sourceRow: index + 2,
      wbs: clean(item.wbs),
      taskName: clean(item.taskName),
      startDate: toDate(item.startDate),
      endDate: toDate(item.endDate),
      actualFinish: toDate(item.actualFinish),
      percentComplete: toPercent(item.percentComplete),
      status: clean(item.status) || 'Todo',
      phase: clean(item.phase),
      resource: clean(item.resource),
      relatedTask: '',
      parentWbs: clean(item.parentWbs),
      predecessorWbs: clean(item.predecessorWbs),
      predecessorType: normalizeDependencyType((item as any).predecessorType || item.relatedTaskType || 'FS'),
      predecessorLagDays: normalizeDependencyLagDays((item as any).predecessorLagDays ?? item.relatedTaskLagDays ?? 0),
      orderHint: clean((item as any).order),
      levelHint: clean((item as any).level),
      effortManday: toEffort(item.effortManday),
    }));

    if (!rows.length) throw new Error('IMPORT_FILE_EMPTY');

    const wbsSet = new Set<string>();
    const phaseOptions = (await masterCodeApi.getAll('task_phase')).data
      .filter((code: MasterCode) => code.active)
      .map((code: MasterCode) => String(code.codeValue || '').trim());
    const allowAnyPhase = phaseOptions.length === 0;

    for (const row of rows) {
      if (!row.wbs) throw new Error(`Row ${row.sourceRow}: WBS is required`);
      if (wbsSet.has(row.wbs)) throw new Error(`Row ${row.sourceRow}: duplicate WBS '${row.wbs}'`);
      wbsSet.add(row.wbs);
      if (!row.taskName) throw new Error(`Row ${row.sourceRow}: Task Name is required`);
      if (!row.startDate) throw new Error(`Row ${row.sourceRow}: Start Date must be YYYY-MM-DD`);
      if (!row.endDate) throw new Error(`Row ${row.sourceRow}: End Date must be YYYY-MM-DD`);
      if (row.actualFinish && !row.actualFinish) throw new Error(`Row ${row.sourceRow}: Actual Finish must be YYYY-MM-DD`);
      if (!allowedStatuses.has(row.status)) throw new Error(`Row ${row.sourceRow}: invalid Status '${row.status}'`);
      if (!allowAnyPhase && row.phase && !phaseOptions.includes(row.phase)) throw new Error(`Row ${row.sourceRow}: invalid Phase '${row.phase}'`);
    }

    for (const row of rows) {
      if (row.parentWbs && !wbsSet.has(row.parentWbs)) {
        throw new Error(`Row ${row.sourceRow}: Parent WBS '${row.parentWbs}' not found`);
      }
      if (row.predecessorWbs && !wbsSet.has(row.predecessorWbs)) {
        throw new Error(`Row ${row.sourceRow}: Predecessor WBS '${row.predecessorWbs}' not found`);
      }
      if (row.predecessorType && !TASK_DEPENDENCY_TYPES.has(row.predecessorType)) {
        throw new Error(`Row ${row.sourceRow}: Predecessor Type must be one of FS, SS, FF, SF`);
      }
    }

    const sorted = [...rows].sort((a, b) => compareWbs(a.wbs, b.wbs));
    const rowByWbs = new Map(sorted.map((row) => [row.wbs, row]));

    // Reject parent loops (e.g. 1.1 -> 1.2 -> 1.1): such rows would never be reachable from a root.
    const levelByWbs = new Map<string, number>();
    for (const row of sorted) {
      const seen = new Set<string>();
      let cursor: typeof row | undefined = row;
      let depth = 0;
      while (cursor?.parentWbs) {
        if (seen.has(cursor.wbs)) throw new Error(`Row ${row.sourceRow}: Parent WBS forms a loop`);
        seen.add(cursor.wbs);
        cursor = rowByWbs.get(cursor.parentWbs);
        depth += 1;
      }
      levelByWbs.set(row.wbs, depth);
    }

    const idByWbs = new Map(sorted.map((row) => [row.wbs, newTaskId()]));
    const payloads = sorted.map((row, index) => objToRow({
      id: idByWbs.get(row.wbs),
      projectId,
      wbs: row.wbs,
      taskName: row.taskName,
      effortManday: row.effortManday,
      startDate: row.startDate,
      endDate: row.endDate,
      actualFinish: row.actualFinish,
      phase: row.phase,
      duration: calcDurationFromDates({ startDate: row.startDate, endDate: row.endDate } as Task),
      percentComplete: row.percentComplete,
      status: row.status,
      resource: row.resource,
      relatedTask: row.predecessorWbs ? idByWbs.get(row.predecessorWbs) || '' : '',
      relatedTaskType: row.predecessorWbs ? row.predecessorType : 'FS',
      relatedTaskLagDays: row.predecessorWbs ? normalizeDependencyLagDays(row.predecessorLagDays || 0) : 0,
      parentId: row.parentWbs ? idByWbs.get(row.parentWbs) || '' : '',
      level: levelByWbs.get(row.wbs) || 0,
      order: index + 1,
      sortOrder: (index + 1) * 1000,
    } as Record<string, unknown>));

    await replaceProjectTasks(projectId, payloads);
    return { data: await recalcAndPersistProject(projectId) };
  },
};

// ── Bulk task helpers ──────────────────────────────────────────────────────
// Imports/copies/templates build every row (with pre-generated ids so parent and
// predecessor links can point at each other) and insert them in ONE request.
// PostgREST runs a single insert as one statement, so it either fully succeeds
// or leaves nothing behind. Replacements delete the old tasks only after the
// new set is safely stored, so a failure can never leave a half-empty project.

export function newTaskId(): string {
  return window.crypto.randomUUID();
}

async function insertTaskRowsInOneRequest(rows: Record<string, unknown>[]): Promise<void> {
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
  const all = await taskApi.getByProject(projectId);
  const allTasks = recalcParents(recalcStructure(all.data));
  await persistTaskChanges(all.data, allTasks);
  return allTasks;
}

/** Copy tasks into another project with fresh ids, remapping parent/predecessor links. */
function buildCopiedTaskRows(sourceTasks: Task[], targetProjectId: string, emptyRelationValue: string | null): Record<string, unknown>[] {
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

export function breakParentCycles(rows: Record<string, unknown>[]): void {
  const parentOf = new Map(rows.map((row) => [String(row.id), String(row.parent_id || '')]));
  for (const row of rows) {
    const seen = new Set<string>();
    let cursor = String(row.id);
    while (cursor) {
      if (seen.has(cursor)) {
        row.parent_id = '';
        parentOf.set(String(row.id), '');
        break;
      }
      seen.add(cursor);
      cursor = parentOf.get(cursor) || '';
    }
  }
}

async function deleteTaskAndChildren(taskId: string): Promise<void> {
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

async function persistTaskChanges(origTasks: Task[], newTasks: Task[]): Promise<void> {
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

function recalcStructure(tasks: Task[]): Task[] {
  const result = tasks.map((t) => ({ ...t }));
  const byParent = new Map<string, Task[]>();

  const pushChild = (parentId: string, task: Task) => {
    const list = byParent.get(parentId) || [];
    list.push(task);
    byParent.set(parentId, list);
  };

  for (const t of result) {
    const pid = t.parentId || '';
    pushChild(pid, t);
  }

  const sortSiblings = (items: Task[]) =>
    [...items].sort((a, b) => {
      const ao = Number(a.sortOrder || 0);
      const bo = Number(b.sortOrder || 0);
      if (ao !== bo) return ao - bo;
      return String(a.id).localeCompare(String(b.id));
    });

  const walk = (parentId: string, level: number, prefix: string) => {
    const siblings = sortSiblings(byParent.get(parentId) || []);
    siblings.forEach((task, idx) => {
      const wbs = prefix ? `${prefix}.${idx + 1}` : `${idx + 1}`;
      task.wbs = wbs;
      task.level = level;
      // sortOrder is NOT renumbered here — preserving existing values prevents
      // marking every task as changed and triggering unnecessary DB writes.
      // sortOrder is updated only when explicitly set by move/reorder operations.
      walk(task.id, level + 1, wbs);
    });
  };

  walk('', 0, '');
  return result;
}

function recalcParents(tasks: Task[]): Task[] {
  const result = tasks.map((t) => ({ ...t }));
  // Build Maps for O(1) lookups instead of O(n) find/filter in loops
  const taskById = new Map(result.map((t) => [t.id, t]));
  const childrenByParent = new Map<string, Task[]>();
  for (const t of result) {
    const pid = t.parentId || '';
    const list = childrenByParent.get(pid) || [];
    list.push(t);
    childrenByParent.set(pid, list);
  }

  // Process bottom-up: find all parent IDs, then recalc each
  const parentIds = [...new Set(result.filter((t) => t.parentId).map((t) => t.parentId))];

  // Multiple passes to handle nested parents (bottom-up)
  let changed = true;
  let iterations = 0;
  while (changed && iterations < 10) {
    changed = false;
    iterations++;
    for (const pid of parentIds) {
      const parent = taskById.get(pid as string);
      if (!parent) continue;
      const children = childrenByParent.get(pid as string) || [];
      if (children.length === 0) {
        if (!parent.parentId && Number(parent.effortManday || 0) !== 0) {
          parent.effortManday = 0;
          changed = true;
        }
        continue;
      }

      // Recalc percent complete (weighted by duration)
      const totalDuration = children.reduce((s, c) => s + (c.duration || 1), 0);
      const weighted = children.reduce((s, c) => s + c.percentComplete * (c.duration || 1), 0);
      const allChildrenComplete = children.every((c) => c.percentComplete === 100);
      const newPct = allChildrenComplete ? 100 : (totalDuration > 0 ? Math.round(weighted / totalDuration) : 0);
      if (parent.percentComplete !== newPct) {
        parent.percentComplete = newPct;
        changed = true;
      }

      // Recalc parent effort manday as sum of direct children.
      const summedEffort = normalizeEffortManday(children.reduce((s, c) => s + Number(c.effortManday || 0), 0));
      if (Number(parent.effortManday || 0) !== summedEffort) {
        parent.effortManday = summedEffort;
        changed = true;
      }

      // Recalc start date = min of children start dates
      const childStarts = children.map((c) => c.startDate).filter(Boolean).sort();
      if (childStarts.length > 0 && parent.startDate !== childStarts[0]) {
        parent.startDate = childStarts[0];
        changed = true;
      }

      // Recalc end date = max of children end dates
      const childEnds = children.map((c) => c.endDate).filter(Boolean).sort();
      if (childEnds.length > 0 && parent.endDate !== childEnds[childEnds.length - 1]) {
        parent.endDate = childEnds[childEnds.length - 1];
        changed = true;
      }

      // If all direct children are complete, set actual finish from latest child end date
      if (allChildrenComplete && childEnds.length > 0) {
        const latestChildEnd = childEnds[childEnds.length - 1];
        if (parent.actualFinish !== latestChildEnd) {
          parent.actualFinish = latestChildEnd;
          changed = true;
        }
      }

      // Recalc duration from new dates
      if (parent.startDate && parent.endDate) {
        const s = new Date(parent.startDate).getTime();
        const e = new Date(parent.endDate).getTime();
        const dur = Math.max(0, Math.round((e - s) / 86400000));
        if (parent.duration !== dur) {
          parent.duration = dur;
        }
      }
    }
  }
  return result;
}

export function normalizeEffortManday(value: unknown): number {
  const n = Number(value || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const step = 0.025;
  const rounded = Math.round(n / step) * step;
  return Number(rounded.toFixed(3));
}

function normalizeDependencyType(value: unknown): 'FS' | 'SS' | 'FF' | 'SF' {
  const text = String(value || 'FS').trim().toUpperCase();
  return TASK_DEPENDENCY_TYPES.has(text) ? (text as 'FS' | 'SS' | 'FF' | 'SF') : 'FS';
}

function normalizeDependencyLagDays(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.trunc(n);
}

function calcDurationFromDates(task: Task): number {
  if (!task.startDate || !task.endDate) return task.duration || 0;
  const start = parseISO(task.startDate);
  const end = parseISO(task.endDate);
  if (!isValid(start) || !isValid(end) || end < start) return 0;

  let count = 0;
  const current = new Date(start.getTime());
  while (current <= end) {
    const day = current.getDay();
    if (day !== 0 && day !== 6) count += 1;
    current.setDate(current.getDate() + 1);
  }
  return count;
}

// ── Members ─────────────────────────────────────────────────────────────────
