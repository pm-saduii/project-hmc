import { calcDuration, isoToDmy, dmyToIso } from '../../utils';
import type { Task } from '../../types';

export const ROW_H = 36;
export const HDR_H = 48;   // unified header height for both table and gantt
export const TABLE_BOTTOM_SPACER_ROWS = 4;

// Columns for table view
export type TaskColumnId =
  | 'wbs'
  | 'taskName'
  | 'predecessors'
  | 'startDate'
  | 'endDate'
  | 'actualFinish'
  | 'duration'
  | 'percentComplete'
  | 'scheduleStatus'
  | 'effortManday'
  | 'resource'
  | 'actions';

export const COLS: Array<{ id: TaskColumnId; label: string; w: number; canHide: boolean }> = [
  { id: 'wbs',             label: 'WBS',           w: 52,  canHide: false },
  { id: 'taskName',        label: 'Task Name',     w: 420, canHide: false },
  { id: 'duration',        label: 'Days',          w: 72,  canHide: true },
  { id: 'predecessors',    label: 'Predecessors',  w: 125, canHide: true },
  { id: 'startDate',       label: 'Start',         w: 130, canHide: true },
  { id: 'endDate',         label: 'Finish',        w: 130, canHide: true },
  { id: 'actualFinish',    label: 'Actual Finish', w: 130, canHide: true },
  { id: 'percentComplete', label: '% Done',        w: 90,  canHide: true },
  { id: 'scheduleStatus',  label: 'Status',        w: 100, canHide: true },
  { id: 'effortManday',    label: 'Effort (MD)',   w: 90,  canHide: true },
  { id: 'resource',        label: 'Resource',      w: 120, canHide: true },
  { id: 'actions',         label: '',              w: 66,  canHide: true },
];
export const MIN_COLUMN_WIDTHS = [44, 220, 56, 92, 110, 110, 110, 64, 76, 72, 64, 50];
export const DEFAULT_COLUMN_VISIBILITY: Record<TaskColumnId, boolean> = COLS.reduce((acc, col) => {
  acc[col.id] = true;
  return acc;
}, {} as Record<TaskColumnId, boolean>);
export const MANDATORY_COLUMN_IDS = new Set<TaskColumnId>(['wbs', 'taskName']);
export const EFFORT_STEP = 0.025;

export const PHASE_OPTIONS = [
  'Project Initiation',
  'Requirement & Gap Analysis',
  'Business Blueprint',
  'System Configuration',
  'Data Migration',
  'UAT & Parallel Run',
  'Go-live & Hypercare',
] as const;

export const TASK_STATUS_OPTIONS = ['Todo', 'In Progress', 'Block/Delay', 'Done'] as const;
export const TASK_DEPENDENCY_OPTIONS = ['FS', 'SS', 'FF', 'SF'] as const;
type TaskDependencyType = (typeof TASK_DEPENDENCY_OPTIONS)[number];

type ParsedPredecessor = {
  wbs: string;
  type: TaskDependencyType;
  lagDays: number;
};

export function toDependencyType(value: unknown): TaskDependencyType {
  const normalized = String(value || 'FS').trim().toUpperCase();
  return (TASK_DEPENDENCY_OPTIONS as readonly string[]).includes(normalized)
    ? (normalized as TaskDependencyType)
    : 'FS';
}

export function parsePredecessorInput(value: string): ParsedPredecessor | null {
  const match = String(value || '').trim().match(/^(.+?)(?:\s*(FS|SS|FF|SF))?(?:\s*([+-])\s*(\d+)\s*d?)?$/i);
  if (!match) return null;
  const wbs = match[1].trim();
  if (!wbs) return null;
  const magnitude = Number(match[4] || 0);
  if (!Number.isSafeInteger(magnitude)) return null;
  const lagDays = match[3] === '-' ? -magnitude : magnitude;
  return { wbs, type: toDependencyType(match[2]), lagDays };
}

export function formatPredecessorInput(task: Pick<Task, 'relatedTask' | 'relatedTaskType' | 'relatedTaskLagDays'>, tasks: Task[]): string {
  if (!task.relatedTask) return '';
  const predecessor = tasks.find((item) => item.id === task.relatedTask);
  if (!predecessor) return '';
  const type = toDependencyType(task.relatedTaskType);
  const lagDays = Math.trunc(Number(task.relatedTaskLagDays || 0));
  return `${predecessor.wbs || ''}${type === 'FS' ? '' : type}${lagDays ? `${lagDays > 0 ? '+' : ''}${lagDays}d` : ''}`;
}

export function getDependencyStartDate(
  predecessorStart: Date,
  predecessorEnd: Date,
  dependencyType: TaskDependencyType,
  lagDays: number,
  durationDays: number,
): Date {
  if (dependencyType === 'SS') {
    return nextWorkingOnOrAfter(addWorkingDays(predecessorStart, lagDays));
  }
  if (dependencyType === 'FF') {
    const constrainedFinish = addWorkingDays(predecessorEnd, lagDays);
    return nextWorkingOnOrAfter(addWorkingDays(constrainedFinish, -(durationDays - 1)));
  }
  if (dependencyType === 'SF') {
    const constrainedFinish = addWorkingDays(predecessorStart, lagDays);
    return nextWorkingOnOrAfter(addWorkingDays(constrainedFinish, -(durationDays - 1)));
  }
  return nextWorkingOnOrAfter(addWorkingDays(predecessorEnd, 1 + lagDays));
}

export function calculateDependencyDateRange(
  predecessor: Pick<Task, 'startDate' | 'endDate' | 'duration'>,
  dependencyType: TaskDependencyType,
  lagDays: number,
  durationDays: number,
): { startDate: string; endDate: string } | null {
  const predecessorStart = parseIsoDateSafe(predecessor.startDate);
  const predecessorDuration = Math.max(1, Math.trunc(Number(predecessor.duration || 0)) || calcDuration(predecessor.startDate, predecessor.endDate) || 1);
  const predecessorEnd = parseIsoDateSafe(predecessor.endDate)
    || (predecessorStart ? parseIsoDateSafe(calculateEndDateFromWorkingDays(toIso(predecessorStart), predecessorDuration)) : null);
  if (!predecessorStart || !predecessorEnd) return null;
  const scheduledStart = getDependencyStartDate(predecessorStart, predecessorEnd, dependencyType, lagDays, Math.max(1, durationDays));
  const startDate = toIso(scheduledStart);
  return { startDate, endDate: calculateEndDateFromWorkingDays(startDate, durationDays) };
}

export type TaskStatus = (typeof TASK_STATUS_OPTIONS)[number];
export type PhaseOption = { value: string; label: string };
export type TaskRow = Task | NewTaskInsert;
export type TaskImportRow = {
  wbs: string;
  taskName: string;
  parentWbs: string;
  startDate: string;
  endDate: string;
  actualFinish: string;
  percentComplete: number;
  status: TaskStatus;
  phase: string;
  predecessorWbs: string;
  predecessorType: 'FS' | 'SS' | 'FF' | 'SF';
  predecessorLagDays: number;
  resource: string;
  effortManday: number;
};
export type TaskImportPreview = {
  fileName: string;
  rows: TaskImportRow[];
};

export const TASK_IMPORT_REQUIRED_HEADERS = [
  'WBS',
  'Task Name',
  'Parent WBS',
  'Start Date',
  'End Date',
  'Actual Finish',
  '% Complete',
  'Status',
  'Phase',
  'Predecessor WBS',
  'Owner',
  'Effort Manday',
] as const;

export const TASK_IMPORT_HEADERS = [
  ...TASK_IMPORT_REQUIRED_HEADERS,
  'Predecessor Type',
  'Predecessor Lag Days',
] as const;

export type SuggestedDateAssignment = {
  id: string;
  taskName: string;
  level: number;
  startDate: string;
  endDate: string;
};

export function getProjectDurationDays(startDate?: string, endDate?: string): number {
  if (!startDate || !endDate) return 0;
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
}

export function isWeekend(date: Date): boolean {
  const day = date.getDay();
  return day === 0 || day === 6;
}

export function calculateEndDateFromWorkingDays(startDate: string, durationDays: number): string {
  const start = parseIsoDateSafe(startDate);
  if (!start || durationDays <= 0) return '';
  const cursor = new Date(start);
  let countedDays = 0;
  while (countedDays < durationDays) {
    if (!isWeekend(cursor)) countedDays += 1;
    if (countedDays < durationDays) cursor.setDate(cursor.getDate() + 1);
  }
  const month = String(cursor.getMonth() + 1).padStart(2, '0');
  const day = String(cursor.getDate()).padStart(2, '0');
  return `${cursor.getFullYear()}-${month}-${day}`;
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function getWorkingDatesBetween(startDate?: string, endDate?: string): string[] {
  if (!startDate || !endDate) return [];
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return [];
  const dates: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    if (!isWeekend(cursor)) dates.push(toIsoDate(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

export function parseIsoDateSafe(value?: string): Date | null {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function getLocalIsoDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addWorkingDays(base: Date, deltaDays: number): Date {
  if (deltaDays === 0) return new Date(base);
  const step = deltaDays > 0 ? 1 : -1;
  let remaining = Math.abs(deltaDays);
  const cursor = new Date(base);
  while (remaining > 0) {
    cursor.setDate(cursor.getDate() + step);
    if (!isWeekend(cursor)) remaining -= 1;
  }
  return cursor;
}

export function nextWorkingOnOrAfter(date: Date): Date {
  const cursor = new Date(date);
  while (isWeekend(cursor)) {
    cursor.setDate(cursor.getDate() + 1);
  }
  return cursor;
}

export function prevWorkingOnOrBefore(date: Date): Date {
  const cursor = new Date(date);
  while (isWeekend(cursor)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  return cursor;
}

export function toIso(date: Date): string {
  const y = String(date.getFullYear());
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayPassword(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = String(now.getFullYear());
  return `${dd}${mm}${yyyy}`;
}

export type InsertAction =
  | 'main-before'
  | 'main-after'
  | 'sub-before'
  | 'sub-after'
  | 'child-under'
  | 'child-before'
  | 'child-after';

export interface NewTaskInsert {
  id: string;
  anchorId: string;
  parentId: string;
  action: InsertAction;
  sortOrder: number;
  taskName: string;
  effortManday: number;
  startDate: string;
  endDate: string;
  duration: number;
  actualFinish: string;
  resource: string;
  percentComplete: number;
  phase: string;
  level: number;
  relatedTask: string;
  relatedTaskType: 'FS' | 'SS' | 'FF' | 'SF';
  relatedTaskLagDays: number;
}

export function isNewTaskInsert(task: TaskRow): task is NewTaskInsert {
  return String(task.id).startsWith('new-');
}

export function getTaskStatus(task: Task): TaskStatus {
  const status = String(task.status || '');
  if (status === 'Review') return 'Block/Delay';
  if (TASK_STATUS_OPTIONS.includes(status as TaskStatus)) {
    return status as TaskStatus;
  }
  if (task.percentComplete === 0) return 'Todo';
  if (task.percentComplete === 100) return 'Done';
  return 'In Progress';
}

export function roundEffortManday(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Number((Math.round(value / EFFORT_STEP) * EFFORT_STEP).toFixed(3));
}

export function getColumnPrefsUserKeyFromLocalStorage(): string {
  if (typeof window === 'undefined') return 'anonymous';
  try {
    const keys = Object.keys(window.localStorage);
    const authTokenKey = keys.find((key) => key.startsWith('sb-') && key.endsWith('-auth-token'));
    if (!authTokenKey) return 'anonymous';
    const raw = window.localStorage.getItem(authTokenKey);
    if (!raw) return 'anonymous';
    const parsed = JSON.parse(raw) as { user?: { id?: string } };
    return parsed?.user?.id || 'anonymous';
  } catch {
    return 'anonymous';
  }
}

export function normalizeDateInputToIso(value?: string): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return dmyToIso(raw) || '';
}

export function toDisplayDmy(value?: string): string {
  const iso = normalizeDateInputToIso(value);
  return iso ? isoToDmy(iso) : '';
}

export function normalizeTaskDateRange(startDate?: string, endDate?: string): { startDate: string; endDate: string; adjusted: boolean } {
  const start = normalizeDateInputToIso(startDate);
  const end = normalizeDateInputToIso(endDate);
  const startParsed = parseIsoDateSafe(start);
  const endParsed = parseIsoDateSafe(end);
  if (!startParsed || !endParsed || startParsed <= endParsed) {
    return { startDate: start, endDate: end, adjusted: false };
  }
  return { startDate: start, endDate: start, adjusted: true };
}

export function makeColumnVisibilityStorageKey(projectId: string, userKey: string): string {
  return `tasks-column-visibility:v1:${projectId}:${userKey}`;
}

export function normalizeColumnVisibility(value: unknown): Record<TaskColumnId, boolean> {
  const normalized = { ...DEFAULT_COLUMN_VISIBILITY };
  if (value && typeof value === 'object') {
    for (const col of COLS) {
      const raw = (value as Record<string, unknown>)[col.id];
      if (typeof raw === 'boolean') {
        normalized[col.id] = raw;
      }
    }
  }
  for (const id of MANDATORY_COLUMN_IDS) {
    normalized[id] = true;
  }
  return normalized;
}

// Inline % editor
