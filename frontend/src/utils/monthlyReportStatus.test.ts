import { describe, expect, it } from 'vitest';
import type { MonthlyReport } from '../types';
import type { MonthlyReportData } from './monthlyReport';
import { effectiveStatus, statusReason } from './monthlyReportStatus';

const data = {
  suggested: { overall: 'at_risk', schedule: 'at_risk', budget: 'on_track', scope: 'on_track', payment: 'off_track' },
  progress: { actual: 40, planned: 55 },
  manday: { budget: 100, used: 30 },
  changeRequests: { pending: 2, approvedManday: 5 },
  payment: { overdue: 1 },
} as unknown as MonthlyReportData;
const rec = (fields: Partial<MonthlyReport>) => fields as MonthlyReport;

describe('effectiveStatus', () => {
  it('overall and schedule follow project health while the report is a draft', () => {
    const r = rec({ state: 'draft', overallStatus: 'on_track', scheduleStatus: 'on_track' } as Partial<MonthlyReport>);
    expect(effectiveStatus(r, data, 'overall')).toBe('at_risk');
    expect(effectiveStatus(r, data, 'schedule')).toBe('at_risk');
  });
  it('a published report keeps what was stored', () => {
    const r = rec({ state: 'published', overallStatus: 'on_track' } as Partial<MonthlyReport>);
    expect(effectiveStatus(r, data, 'overall')).toBe('on_track');
  });
  it('other areas: the PM\'s choice, else the suggestion', () => {
    expect(effectiveStatus(rec({ budgetStatus: 'off_track' } as Partial<MonthlyReport>), data, 'budget')).toBe('off_track');
    expect(effectiveStatus(null, data, 'payment')).toBe('off_track');
  });
});

describe('statusReason', () => {
  it('explains each area from the numbers', () => {
    expect(statusReason(data, 'schedule')).toBe('Actual 40% vs plan 55%');
    expect(statusReason(data, 'budget')).toBe('Manday used 30% vs progress 40%');
    expect(statusReason(data, 'scope')).toBe('2 CR pending · 5 md approved this month');
    expect(statusReason(data, 'payment')).toBe('1 milestone(s) past due');
  });
});
