/**
 * Load the code of every page and project tab in the background once the app is open.
 *
 * Why: pages are separate files named after their content (index-AbC123.js). After a new deploy the
 * old files are gone, so a tab opened before the deploy could not open a page it had not visited yet,
 * and main.tsx reloaded the whole page to get the new version. Once every page is loaded here, menu
 * clicks never need those files again, so a deploy no longer interrupts people mid-work.
 * Big export libraries (PDF / PowerPoint) still load when used.
 */
const LOADERS: Array<() => Promise<unknown>> = [
  () => import('../pages/ProjectPage'),
  () => import('../components/Dashboard/ProjectDetail'),
  () => import('../pages/MyTasksPage'),
  () => import('../pages/OnePagePage'),
  () => import('../pages/ExternalStatusPage'),
  () => import('../pages/BudgetControlPage'),
  () => import('../pages/MethodologyPage'),
  () => import('../pages/NotificationsPage'),
  () => import('../pages/EmailLogsPage'),
  () => import('../pages/admin/settings/SettingsLayout'),
  () => import('../pages/admin/UsersPage'),
  () => import('../components/Timesheet/TimesheetModal'),
  () => import('../components/SystemNotes/SystemNotesModal'),
  // Project workspace tabs
  () => import('../components/Table/TasksTab'),
  () => import('../components/Dashboard/ProjectSummaryTab'),
  () => import('../components/Members/MembersTab'),
  () => import('../components/Milestones/MilestonesTab'),
  () => import('../components/Effort/EffortTab'),
  () => import('../components/ChangeRequest/ChangeRequestTab'),
  () => import('../components/Issues/IssuesTab'),
  () => import('../components/RiskRegister/RiskRegisterTab'),
  () => import('../components/Activities/ActivitiesTab'),
  () => import('../components/Dashboard/ProjectEnvironmentTab'),
  () => import('../components/Dashboard/LessonsLearnedTab'),
  () => import('../components/Deliverables/DeliverablesTab'),
  () => import('../components/GoLive/GoLiveChecklistTab'),
];

declare global {
  interface Window { __hmcBackgroundLoads?: number }
}

const idle = (fn: () => void) => {
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(fn, { timeout: 3000 });
  else setTimeout(fn, 200); // Safari has no requestIdleCallback
};

let started = false;

/** One file at a time, when the browser is idle. A failed load is skipped (main.tsx does not reload for it). */
export function preloadAllPages(delayMs = 4000) {
  if (started) return;
  started = true;
  const queue = [...LOADERS];
  const next = () => {
    const load = queue.shift();
    if (!load) return;
    window.__hmcBackgroundLoads = (window.__hmcBackgroundLoads || 0) + 1;
    load()
      .catch(() => undefined)
      .finally(() => {
        window.__hmcBackgroundLoads = Math.max(0, (window.__hmcBackgroundLoads || 1) - 1);
        idle(next);
      });
  };
  window.setTimeout(() => idle(next), delayMs);
}
