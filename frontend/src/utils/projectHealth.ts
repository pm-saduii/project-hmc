import type { Task } from '../types';
import { computeBaselineProgress } from './index';

export type ScheduleStatus = 'On Track' | 'Delay' | 'Stoper' | 'Plan N/A';

export interface ProjectHealth {
  /** Average % complete of the top-level tasks. */
  actual: number;
  /** Baseline % that should be complete today. */
  planned: number;
  /** planned - actual (positive = behind). */
  gap: number;
  status: ScheduleStatus;
}

/**
 * Schedule health of one project, the same rule the project header uses:
 * behind by more than 20 points = Stoper, more than 3 = Delay, otherwise On Track.
 */
export function projectHealth(projectTasks: Task[], todayIso = new Date().toISOString().slice(0, 10)): ProjectHealth {
  const roots = projectTasks.filter((t) => !t.parentId);
  const actual = roots.length ? Math.round(roots.reduce((sum, t) => sum + (Number(t.percentComplete) || 0), 0) / roots.length) : 0;
  const baseline = computeBaselineProgress(projectTasks, [todayIso]);
  const planned = baseline[0]?.baselinePercent ?? 0;
  const gap = planned - actual;
  const status: ScheduleStatus = !baseline.length ? 'Plan N/A' : gap > 20 ? 'Stoper' : gap > 3 ? 'Delay' : 'On Track';
  return { actual, planned, gap, status };
}

/**
 * The one project status used everywhere (Project header, Dashboard, One Page, External report, PPT, PDF).
 * It comes from project health only: progress vs the baseline plan.
 */
export type HealthLevel = 'completed' | 'not_started' | 'on_track' | 'at_risk' | 'off_track' | 'plan_na';

export const HEALTH_LOOK: Record<HealthLevel, { label: string; bg: string; fg: string; dot: string }> = {
  completed: { label: 'Completed', bg: '#DBE7FB', fg: '#1E4FA8', dot: '#2f6fde' },
  on_track: { label: 'On Track', bg: '#D6F0E3', fg: '#1F7A51', dot: '#2e9e6b' },
  at_risk: { label: 'At Risk', bg: '#FBF0CC', fg: '#8A6400', dot: '#e0a100' },
  off_track: { label: 'Delayed', bg: '#F8DADA', fg: '#B02E2E', dot: '#d64545' },
  not_started: { label: 'Not Started', bg: '#E6EBF2', fg: '#475569', dot: '#94a3b8' },
  plan_na: { label: 'Plan N/A', bg: '#F1F5F9', fg: '#64748B', dot: '#94a3b8' },
};

/**
 * 100% done = Completed · nothing done and the start date still ahead = Not Started ·
 * no baseline = Plan N/A · behind the plan by more than 20 points = Delayed, more than 3 = At Risk · else On Track.
 */
export function healthLevel(h: ProjectHealth, startDate?: string | null, todayIso = new Date().toISOString().slice(0, 10)): HealthLevel {
  if (h.actual >= 100) return 'completed';
  if (h.actual === 0 && startDate && startDate.slice(0, 10) > todayIso) return 'not_started';
  if (h.status === 'Plan N/A') return 'plan_na';
  return h.status === 'Stoper' ? 'off_track' : h.status === 'Delay' ? 'at_risk' : 'on_track';
}

/** The level as a report status (reports have no "Plan N/A": a project without a plan counts as on track). */
export const healthToReport = (level: HealthLevel): 'completed' | 'not_started' | 'on_track' | 'at_risk' | 'off_track' =>
  (level === 'plan_na' ? 'on_track' : level);

/** Hyper Care: the project is live and only in post go-live support. */
export function isHyperCareStatus(status: string, label = ''): boolean {
  return /hyper\s*care/i.test(`${status} ${label}`);
}

/** Closed: a status meaning closed / completed / done / finished / cancelled. */
export function isClosedStatus(status: string, label = ''): boolean {
  return /close|complete|done|finish|cancel/i.test(`${status} ${label}`);
}
