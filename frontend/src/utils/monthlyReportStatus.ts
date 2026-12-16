/* Status of a monthly report: the four areas, what each shows (stored value or the suggestion) and why. */
import type { MonthlyReport, ReportStatus } from '../types';
import type { MonthlyReportData } from './monthlyReport';
import { HEALTH_LOOK } from './projectHealth';

// Same words and colours as the Project page (utils/projectHealth).
export const STATUS_LOOK: Record<ReportStatus, { label: string; bg: string; fg: string; dot: string }> = {
  completed: HEALTH_LOOK.completed,
  on_track: HEALTH_LOOK.on_track,
  at_risk: HEALTH_LOOK.at_risk,
  off_track: HEALTH_LOOK.off_track,
  not_started: HEALTH_LOOK.not_started,
};

export type AreaKey = 'schedule' | 'budget' | 'scope' | 'payment';
export const AREAS: { key: AreaKey; label: string; field: keyof MonthlyReport }[] = [
  { key: 'schedule', label: 'Schedule', field: 'scheduleStatus' },
  { key: 'budget', label: 'Budget', field: 'budgetStatus' },
  { key: 'scope', label: 'Scope', field: 'scopeStatus' },
  { key: 'payment', label: 'Payment', field: 'paymentStatus' },
];

/**
 * Status the report shows. Overall and Schedule always follow project health (no override);
 * a published report keeps the values stored when it was published. Other areas: the PM's choice, else the suggestion.
 */
export function effectiveStatus(record: MonthlyReport | null, data: MonthlyReportData, key: AreaKey | 'overall'): ReportStatus {
  const field = key === 'overall' ? 'overallStatus' : AREAS.find((a) => a.key === key)!.field;
  const stored = record?.[field] as ReportStatus | null | undefined;
  if (key === 'overall' || key === 'schedule') return (record?.state === 'published' && stored) || data.suggested[key];
  return stored ?? data.suggested[key];
}

/** One line on why the numbers suggest a status. */
export function statusReason(data: MonthlyReportData, key: AreaKey): string {
  const usedPct = data.manday.budget > 0 ? Math.round((data.manday.used / data.manday.budget) * 100) : 0;
  switch (key) {
    case 'schedule': return `Actual ${data.progress.actual}% vs plan ${data.progress.planned}%`;
    case 'budget': return data.manday.budget > 0 ? `Manday used ${usedPct}% vs progress ${data.progress.actual}%` : 'No manday budget set';
    case 'scope': return `${data.changeRequests.pending} CR pending · ${data.changeRequests.approvedManday} md approved this month`;
    case 'payment': return data.payment.overdue ? `${data.payment.overdue} milestone(s) past due` : 'Nothing past due';
    default: return '';
  }
}
