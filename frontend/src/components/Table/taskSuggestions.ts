// "Suggest dates" calculation, moved out of TasksTab.
import { compareWbs } from '../../utils';
import type { Task, Project } from '../../types';
import { SuggestedDateAssignment, addWorkingDays, getDependencyStartDate, getProjectDurationDays, getWorkingDatesBetween, isWeekend, nextWorkingOnOrAfter, parseIsoDateSafe, prevWorkingOnOrBefore, toDependencyType, toIso } from './taskUtils';

/** Suggested start / end dates for every task, spread over the project's working days. */
export function buildSuggestionPreview(activeProject: Pick<Project, 'startDate' | 'endDate'> | null, projectTasks: Task[]) {
  const projectStart = activeProject?.startDate || '';
  const projectEnd = activeProject?.endDate || '';
  const workingDates = getWorkingDatesBetween(projectStart, projectEnd);
  const projectStartDate = parseIsoDateSafe(projectStart);
  const childrenByParent = new Map<string, Task[]>();
  const taskById = new Map(projectTasks.map((task) => [task.id, task]));

  const sortTasks = (items: Task[]) => [...items].sort((a, b) => {
    const sortOrderDiff = Number(a.sortOrder || 0) - Number(b.sortOrder || 0);
    if (sortOrderDiff !== 0) return sortOrderDiff;
    return compareWbs(a.wbs, b.wbs);
  });

  for (const task of projectTasks) {
    const parentId = task.parentId || '';
    const list = childrenByParent.get(parentId) || [];
    list.push(task);
    childrenByParent.set(parentId, list);
  }
  for (const [key, items] of childrenByParent.entries()) {
    childrenByParent.set(key, sortTasks(items));
  }

  const getDurationDays = (task: Task): number => {
    const explicit = Number(task.duration || 0);
    if (Number.isFinite(explicit) && explicit > 0) return Math.max(1, Math.trunc(explicit));

    const s = parseIsoDateSafe(task.startDate);
    const e = parseIsoDateSafe(task.endDate);
    if (!s || !e || e < s) return 1;

    let count = 0;
    const cursor = new Date(s);
    while (cursor <= e) {
      if (!isWeekend(cursor)) count += 1;
      cursor.setDate(cursor.getDate() + 1);
    }
    return Math.max(1, count);
  };

  const assignments: SuggestedDateAssignment[] = [];
  const assignmentById = new Map<string, { start: Date; end: Date }>();
  const existingScheduleById = new Map<string, { start: Date; end: Date }>();

  projectTasks.forEach((task) => {
    const s = parseIsoDateSafe(task.startDate);
    const e = parseIsoDateSafe(task.endDate);
    if (!s || !e) return;
    existingScheduleById.set(task.id, {
      start: nextWorkingOnOrAfter(s),
      end: nextWorkingOnOrAfter(e),
    });
  });

  const rootCache = new Map<string, string>();
  const getRootId = (taskId: string): string => {
    const cached = rootCache.get(taskId);
    if (cached) return cached;
    let current = taskById.get(taskId);
    if (!current) return taskId;
    while (current?.parentId) {
      const parent = taskById.get(current.parentId);
      if (!parent) break;
      current = parent;
    }
    const rootId = current?.id || taskId;
    rootCache.set(taskId, rootId);
    return rootId;
  };

  const leafTasks = sortTasks(projectTasks.filter((task) => !(childrenByParent.get(task.id) || []).length));
  const leafByParent = new Map<string, Task[]>();
  const leafByRoot = new Map<string, Task[]>();

  leafTasks.forEach((task) => {
    const parentKey = String(task.parentId || '');
    const parentList = leafByParent.get(parentKey) || [];
    parentList.push(task);
    leafByParent.set(parentKey, parentList);

    const rootKey = getRootId(task.id);
    const rootList = leafByRoot.get(rootKey) || [];
    rootList.push(task);
    leafByRoot.set(rootKey, rootList);
  });

  const mainWindowByRoot = new Map<string, { start: Date | null; end: Date | null }>();
  projectTasks.filter((task) => !task.parentId).forEach((root) => {
    mainWindowByRoot.set(root.id, {
      start: parseIsoDateSafe(root.startDate),
      end: parseIsoDateSafe(root.endDate),
    });
  });

  const getScheduledAnchor = (taskId: string): { start: Date; end: Date } | null => {
    return assignmentById.get(taskId) || existingScheduleById.get(taskId) || null;
  };

  const getDependencyDrivenStart = (task: Task, durationDays: number): Date | null => {
    if (!task.relatedTask) return null;
    const predecessor = getScheduledAnchor(task.relatedTask);
    if (!predecessor) return null;

    const lag = Math.trunc(Number(task.relatedTaskLagDays || 0));
    return getDependencyStartDate(predecessor.start, predecessor.end, toDependencyType(task.relatedTaskType), lag, durationDays);
  };

  let pending = [...leafTasks];
  let passGuard = Math.max(1, leafTasks.length * 2);

  while (pending.length && passGuard > 0) {
    const nextPending: Task[] = [];
    let progressed = false;

    pending.forEach((task) => {
      if (assignmentById.has(task.id)) {
        progressed = true;
        return;
      }

      const hasDependency = !!task.relatedTask;
      const hasDependencyAnchor = !hasDependency || !!getScheduledAnchor(task.relatedTask);
      if (hasDependency && !hasDependencyAnchor) {
        nextPending.push(task);
        return;
      }

      const durationDays = getDurationDays(task);
      const dependencyStart = getDependencyDrivenStart(task, durationDays);
      const relationDate = parseIsoDateSafe(task.startDate);
      const rootId = getRootId(task.id);
      const mainWindow = mainWindowByRoot.get(rootId) || { start: null, end: null };

      const candidateStarts: Date[] = [];
      if (dependencyStart) candidateStarts.push(dependencyStart);
      if (relationDate) candidateStarts.push(nextWorkingOnOrAfter(relationDate));

      if (!dependencyStart) {
        if (mainWindow.start) candidateStarts.push(nextWorkingOnOrAfter(mainWindow.start));

        const siblingLeafs = leafByParent.get(String(task.parentId || '')) || [];
        const siblingIndex = siblingLeafs.findIndex((item) => item.id === task.id);
        if (siblingIndex > 0) {
          const prevSibling = assignmentById.get(siblingLeafs[siblingIndex - 1].id);
          if (prevSibling) candidateStarts.push(nextWorkingOnOrAfter(addWorkingDays(prevSibling.end, 1)));
        } else {
          const rootLeafs = leafByRoot.get(rootId) || [];
          const rootIndex = rootLeafs.findIndex((item) => item.id === task.id);
          if (rootIndex > 0) {
            const prevRootLeaf = assignmentById.get(rootLeafs[rootIndex - 1].id);
            if (prevRootLeaf) candidateStarts.push(nextWorkingOnOrAfter(addWorkingDays(prevRootLeaf.end, 1)));
          }
        }
      }

      if (!candidateStarts.length) {
        if (projectStartDate) candidateStarts.push(nextWorkingOnOrAfter(projectStartDate));
        else candidateStarts.push(nextWorkingOnOrAfter(new Date()));
      }

      let suggestedStart = candidateStarts.reduce((max, cur) => (cur > max ? cur : max));

      // For tasks without explicit predecessor, keep start within its main task window.
      if (!dependencyStart && mainWindow.end) {
        const windowEnd = prevWorkingOnOrBefore(mainWindow.end);
        if (suggestedStart > windowEnd) {
          suggestedStart = windowEnd;
        }
      }

      const suggestedEnd = addWorkingDays(suggestedStart, durationDays - 1);
      assignmentById.set(task.id, { start: suggestedStart, end: suggestedEnd });
      assignments.push({
        id: task.id,
        taskName: task.taskName,
        level: task.level ?? 0,
        startDate: toIso(suggestedStart),
        endDate: toIso(suggestedEnd),
      });
      progressed = true;
    });

    if (!progressed) break;
    pending = nextPending;
    passGuard -= 1;
  }

  // Fallback for cyclic/unresolved references: schedule by WBS sequence without predecessor anchors.
  pending.forEach((task) => {
    const durationDays = getDurationDays(task);
    const relationDate = parseIsoDateSafe(task.startDate);
    const rootId = getRootId(task.id);
    const mainWindow = mainWindowByRoot.get(rootId) || { start: null, end: null };

    const candidateStarts: Date[] = [];
    if (relationDate) candidateStarts.push(nextWorkingOnOrAfter(relationDate));

    if (mainWindow.start) candidateStarts.push(nextWorkingOnOrAfter(mainWindow.start));

    const siblingLeafs = leafByParent.get(String(task.parentId || '')) || [];
    const siblingIndex = siblingLeafs.findIndex((item) => item.id === task.id);
    if (siblingIndex > 0) {
      const prevSibling = assignmentById.get(siblingLeafs[siblingIndex - 1].id);
      if (prevSibling) candidateStarts.push(nextWorkingOnOrAfter(addWorkingDays(prevSibling.end, 1)));
    } else {
      const rootLeafs = leafByRoot.get(rootId) || [];
      const rootIndex = rootLeafs.findIndex((item) => item.id === task.id);
      if (rootIndex > 0) {
        const prevRootLeaf = assignmentById.get(rootLeafs[rootIndex - 1].id);
        if (prevRootLeaf) candidateStarts.push(nextWorkingOnOrAfter(addWorkingDays(prevRootLeaf.end, 1)));
      }
    }

    if (!candidateStarts.length) {
      if (projectStartDate) candidateStarts.push(nextWorkingOnOrAfter(projectStartDate));
      else candidateStarts.push(nextWorkingOnOrAfter(new Date()));
    }

    let suggestedStart = candidateStarts.reduce((max, cur) => (cur > max ? cur : max));

    if (mainWindow.end) {
      const windowEnd = prevWorkingOnOrBefore(mainWindow.end);
      if (suggestedStart > windowEnd) {
        suggestedStart = windowEnd;
      }
    }

    const suggestedEnd = addWorkingDays(suggestedStart, durationDays - 1);
    assignmentById.set(task.id, { start: suggestedStart, end: suggestedEnd });
    assignments.push({
      id: task.id,
      taskName: task.taskName,
      level: task.level ?? 0,
      startDate: toIso(suggestedStart),
      endDate: toIso(suggestedEnd),
    });
  });

  return {
    projectStart,
    projectEnd,
    projectDurationDays: getProjectDurationDays(projectStart, projectEnd),
    workingDayCount: workingDates.length,
    assignments,
    unresolvedDependencyCount: pending.length,
  };
}
