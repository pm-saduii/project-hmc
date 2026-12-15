import { compareWbs } from '../../utils';
import type { Task, MasterCode } from '../../types';
import { checkProjectPermission, objToRow } from './core';
import { TASK_DEPENDENCY_TYPES, calcDurationFromDates, normalizeDependencyLagDays, normalizeDependencyType, normalizeEffortManday } from './taskPlan';
import { masterCodeApi } from './masterCodes';
import { buildCopiedTaskRows, fetchProjectTasks, insertTaskRowsInOneRequest, newTaskId, recalcAndPersistProject, replaceProjectTasks } from './taskStore';

/** Copy, append and import whole task lists (one insert each; see taskStore.ts). Spread into taskApi. */
export const taskBulkApi = {
  /**
   * Append a tree of new tasks (no dates) after the project's existing tasks, in one insert.
   * `nodes` are in display order; `parentKey` refers to an earlier node. Returns the new task id of each key.
   */
  appendTree: async (projectId: string, nodes: Array<{ key: string; parentKey: string | null; taskName: string }>): Promise<{ data: Task[]; ids: Record<string, string> }> => {
    const okWrite = await checkProjectPermission(projectId, 'write', 'tasks');
    if (!okWrite) throw new Error('FORBIDDEN');
    const existing = (await fetchProjectTasks(projectId)).data;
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
    const src = await fetchProjectTasks(sourceProjectId);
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

    const src = await fetchProjectTasks(sourceProjectId);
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
