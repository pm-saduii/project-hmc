import { parseISO, isValid } from 'date-fns';
import type { Task } from '../../types';

/*
 * Plan calculations with no database access (unit-tested in taskPlan.test.ts).
 * Every task save loads the project's tasks, runs recalcStructure then recalcParents, and writes back what changed.
 */

export const TASK_DEPENDENCY_TYPES = new Set(['FS', 'SS', 'FF', 'SF']);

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

export function recalcStructure(tasks: Task[]): Task[] {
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

export function recalcParents(tasks: Task[]): Task[] {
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

export function normalizeDependencyType(value: unknown): 'FS' | 'SS' | 'FF' | 'SF' {
  const text = String(value || 'FS').trim().toUpperCase();
  return TASK_DEPENDENCY_TYPES.has(text) ? (text as 'FS' | 'SS' | 'FF' | 'SF') : 'FS';
}

export function normalizeDependencyLagDays(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.trunc(n);
}

export function calcDurationFromDates(task: Task): number {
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
