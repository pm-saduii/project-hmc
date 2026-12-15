import React from 'react';
import { differenceInCalendarDays, endOfMonth, format, isValid, parseISO, startOfMonth } from 'date-fns';
import { Btn, C } from '../Common';
import { fmtDate, fmtMoney } from '../../utils';
import { periodLabel, shiftPeriod, type MonthlyReportData } from '../../utils/monthlyReport';
import type { MonthlyReport, Project, ReportStatus } from '../../types';
import { useStore } from '../../store';
import { MethodologyStages, PhaseTimeline, ProgressOverview } from './ReportSections';
import { splitSummary } from '../../utils/externalStatus';
import { HEALTH_LOOK } from '../../utils/projectHealth';

const F = 'Poppins, sans-serif';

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

const toDate = (v?: string | null) => { if (!v) return null; const d = parseISO(v); return isValid(d) ? d : null; };
const shortDate = (v?: string | null) => { const d = toDate(v); return d ? format(d, 'dd/MM/yyyy') : '—'; };
const lines = (text: string) => text.split('\n').map((l) => l.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);

function StatusPill({ status, prefix, big }: { status: ReportStatus; prefix?: string; big?: boolean }) {
  const s = STATUS_LOOK[status];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full font-bold whitespace-nowrap" style={{ height: big ? 30 : 22, padding: big ? '0 12px' : '0 8px', background: s.bg, color: s.fg, fontSize: big ? 13 : 11 }}>
      <span aria-hidden="true" className="w-2 h-2 rounded-full" style={{ background: s.dot }} />
      {prefix}{s.label}
    </span>
  );
}

interface Props {
  data: MonthlyReportData;
  record: MonthlyReport | null;
  showAmounts: boolean;
  canEdit: boolean;
  busy: boolean;
  publishedPeriods: string[];
  onEdit: () => void;
  onPublish: () => void;
  onUnpublish: () => void;
  onOpenPeriod: (period: string) => void;
  /** The project as it is now: what the customer bought (modules, companies, employees) is shown from it. */
  scope?: Project | null;
}

/** What the customer bought: software, type, modules, services, companies and employees (Project Settings › Purchase). */
function ScopeStrip({ project }: { project: Project }) {
  const masterCodes = useStore((s) => s.masterCodes);
  const labelOf = (type: string, v: string) => masterCodes.find((c) => c.codeType === type && c.codeValue === v)?.label || v;
  const pu = project.purchase || {};
  const modules = pu.modules || [];
  const services = pu.services || [];
  const num = (n?: number | null) => (n == null ? '—' : n.toLocaleString('en-US'));
  const fact = (label: string, value: React.ReactNode) => (
    <div className="min-w-0">
      <div className="text-[10px] font-bold tracking-[0.06em] text-ink-3 uppercase">{label}</div>
      <div className="text-[15px] font-extrabold text-ink mt-0.5 whitespace-nowrap">{value}</div>
    </div>
  );
  const chips = (list: string[], type: string, color: string, bg: string) => (list.length
    ? list.map((v) => <span key={v} className="text-[11px] font-semibold py-0.5 px-[9px] rounded-full whitespace-nowrap" style={{ background: bg, color }}>{labelOf(type, v)}</span>)
    : <span className="text-[12px] text-ink-3">—</span>);
  return (
    <section aria-label="Scope: what the customer bought" className="bg-white border border-line rounded-xl py-3.5 px-[18px] flex flex-wrap gap-y-3.5 gap-x-7 items-start">
      <div className="flex gap-6 flex-wrap">
        {fact('Software', project.softwareVersion || '—')}
        {fact('Type', project.projectType ? labelOf('project_type', project.projectType) : '—')}
        {fact('Companies', num(pu.companies))}
        {fact('Employees (approx.)', num(pu.employees))}
        {pu.users != null && fact('System users', num(pu.users))}
      </div>
      <div className="flex-[1_1_320px] min-w-0 flex flex-col gap-1.5">
        <div className="flex gap-2 items-baseline flex-wrap">
          <span className="text-[10px] font-bold tracking-[0.06em] text-ink-3 w-16 shrink-0">MODULES</span>
          <span className="flex flex-wrap gap-[5px]">{chips(modules, 'work_system', C.primary, C.primaryBg)}</span>
        </div>
        <div className="flex gap-2 items-baseline flex-wrap">
          <span className="text-[10px] font-bold tracking-[0.06em] text-ink-3 w-16 shrink-0">SERVICES</span>
          <span className="flex flex-wrap gap-[5px]">{chips(services, 'purchased_service', '#0F766E', '#CCFBF1')}</span>
        </div>
      </div>
    </section>
  );
}

/** Print only the report (A4 landscape), without the app around it or the buttons. */
const PRINT_CSS = `
@media print {
  @page { size: A4 landscape; margin: 8mm; }
  body * { visibility: hidden !important; }
  .one-page-print, .one-page-print * { visibility: visible !important; }
  .one-page-print { position: absolute !important; left: 0; top: 0; width: 100% !important; padding: 0 !important; }
  .one-page-print .no-print { display: none !important; }
  .one-page-print section { break-inside: avoid; }
  html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; background: #fff !important; }
}`;

export default function MonthlyReportView({ data, record, showAmounts, canEdit, busy, publishedPeriods, onEdit, onPublish, onUnpublish, onOpenPeriod, scope }: Props) {
  const published = record?.state === 'published';
  const prevLabel = format(parseISO(`${shiftPeriod(data.period, -1)}-01`), 'MMMM');
  const monthName = format(parseISO(`${data.period}-01`), 'MMMM');
  const nextName = format(parseISO(`${shiftPeriod(data.period, 1)}-01`), 'MMMM');
  const money = (n: number) => `฿${fmtMoney(n)}`;

  const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.border}`, borderRadius: 12, padding: 18, minWidth: 0 };
  const h3: React.CSSProperties = { margin: 0, fontSize: 16, fontWeight: 700, color: C.text };
  const sub: React.CSSProperties = { fontSize: 11, color: C.text3 };
  const row: React.CSSProperties = { display: 'flex', gap: 10, padding: '7px 0', borderTop: `1px solid ${C.border}`, fontSize: 13, alignItems: 'baseline' };

  // ── KPIs ────────────────────────────────────────────────────────────────
  const { progress, goLive, manday, payment, issues, changeRequests: cr } = data;
  const progressDelta = progress.previous == null ? 'No figure for last month' : `${progress.actual - progress.previous >= 0 ? '▲ +' : '▼ '}${progress.actual - progress.previous} pts vs ${prevLabel}`;
  const goLiveShift = goLive.previous && goLive.date && toDate(goLive.previous) && toDate(goLive.date)
    ? differenceInCalendarDays(toDate(goLive.date)!, toDate(goLive.previous)!) : null;
  const usedPct = manday.budget > 0 ? Math.round((manday.used / manday.budget) * 100) : 0;
  const paidPct = payment.total > 0 ? Math.round((payment.paid / payment.total) * 100) : 0;
  const kpis = [
    { label: 'Progress', value: `${progress.actual}%`, delta: progressDelta, deltaFg: progress.previous != null && progress.actual < progress.previous ? '#B91C1C' : C.text2, sub: `Plan today ${progress.planned}%${progress.planned > progress.actual ? ` (−${progress.planned - progress.actual} pts)` : ''}`, color: STATUS_LOOK[effectiveStatus(record, data, 'schedule')].dot },
    { label: 'Go-live', value: goLive.date ? format(toDate(goLive.date) || new Date(), 'dd/MM/yyyy') : '—', delta: goLiveShift == null ? 'Project end date' : goLiveShift === 0 ? `No change vs ${prevLabel}` : `${goLiveShift > 0 ? 'Moved +' : 'Moved '}${goLiveShift} days vs ${prevLabel}`, deltaFg: goLiveShift && goLiveShift > 0 ? '#B91C1C' : C.text2, sub: data.project.status, color: STATUS_LOOK[effectiveStatus(record, data, 'schedule')].dot },
    { label: 'Manday used', value: manday.budget > 0 ? `${usedPct}%` : '—', delta: `${fmtMoney(manday.used)} of ${fmtMoney(manday.budget)} md`, deltaFg: C.text2, sub: `Progress ${progress.actual}%`, color: STATUS_LOOK[effectiveStatus(record, data, 'budget')].dot },
    { label: 'Payment received', value: payment.total > 0 ? `${paidPct}%` : '—', delta: payment.overdue ? `${payment.overdue} milestone(s) past due` : 'Nothing past due', deltaFg: payment.overdue ? '#B91C1C' : C.text2, sub: showAmounts ? `${money(payment.paid)} of ${money(payment.total)}` : 'Amounts hidden for your role', color: STATUS_LOOK[effectiveStatus(record, data, 'payment')].dot },
    { label: 'Open issues', value: String(issues.open), delta: `+${issues.opened} new · ${issues.closed} closed`, deltaFg: C.text2, sub: `${issues.blocked} blocked · ${issues.risksOpen} open risks`, color: issues.blocked ? C.red : C.blue },
    { label: 'Change requests', value: String(cr.inMonth.length), delta: `${cr.approvedManday} md approved in ${monthName}`, deltaFg: C.text2, sub: `${cr.pending} pending review`, color: STATUS_LOOK[effectiveStatus(record, data, 'scope')].dot },
  ];
  const overall: ReportStatus = effectiveStatus(record, data, 'overall');

  // ── Timeline geometry ──────────────────────────────────────────────────
  const tl = data.timeline;
  const tlStart = tl.months.length ? startOfMonth(parseISO(`${tl.months[0]}-01`)) : null;
  const tlEnd = tl.months.length ? endOfMonth(parseISO(`${tl.months[tl.months.length - 1]}-01`)) : null;
  const span = tlStart && tlEnd ? tlEnd.getTime() - tlStart.getTime() : 1;
  const pos = (v?: string | null) => {
    const d = toDate(v);
    if (!d || !tlStart) return null;
    return Math.min(100, Math.max(0, ((d.getTime() - tlStart.getTime()) / span) * 100));
  };
  const asOfPos = pos(data.asOf);
  const asOfDate = toDate(data.asOf)!;
  const msColor = (status: string, date: string) => {
    if (status === 'paid') return C.green;
    if ((toDate(date)?.getTime() ?? Infinity) < asOfDate.getTime()) return C.red;
    return status === 'billed' ? C.blue : C.text3;
  };

  const summaryLines = lines(record?.summary || '');
  // Paragraph = executive summary; "Achieved: / In progress: / Attention required:" lines = key highlights. Old bullet-only text stays a list.
  const parsed = splitSummary(record?.summary || '');
  const summaryParts = parsed.summaryPoints.some((x) => x.label) || summaryLines.length === 1 ? parsed : { execSummary: '', summaryPoints: [] as typeof parsed.summaryPoints };
  const decisionLines = lines(record?.decisions || '');
  const projectTitle = `${data.project.code}${data.project.customerAbbreviation ? ` (${data.project.customerAbbreviation})` : ''}`;

  return (
    <div className="one-page-print p-6 flex flex-col gap-4 font-sans text-ink" >
      <style>{PRINT_CSS}</style>
      {/* Header */}
      <section data-card="" className="flex flex-wrap items-center gap-4" style={{ ...card }}>
        <div className="flex-[1_1_360px] min-w-0">
          <div className="text-[11px] font-bold tracking-[0.06em] text-ink-2">MONTHLY EXECUTIVE REPORT · INTERNAL · {periodLabel(data.period).toUpperCase()}</div>
          <h1 className="mt-1 mx-0 mb-0.5 text-[20px] font-extrabold">{projectTitle} · {data.project.name}</h1>
          <div className="text-[13px] text-ink-2">
            {data.project.client || '—'} · Stage: {data.project.status || '—'} · {shortDate(data.project.startDate)} – {shortDate(data.project.endDate)}
          </div>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <StatusPill status={overall} prefix="Overall: " big />
          <Btn variant="ghost" className="no-print" onClick={() => window.print()} title="Print this report or save it as PDF">Print / PDF</Btn>
          <span className="no-print text-[11px] font-semibold"  style={{ color: published ? '#047857' : '#B45309' }}>
            {published ? `Published ${record?.publishedAt ? format(new Date(record.publishedAt), 'dd/MM/yyyy') : ''}` : 'Draft · not published'}
          </span>
          {canEdit && !published && <Btn variant="outline" className="no-print" onClick={onEdit} disabled={busy}>Edit summary</Btn>}
          {canEdit && !published && <Btn className="no-print" onClick={onPublish} disabled={busy}>Publish {monthName}</Btn>}
          {canEdit && published && <Btn variant="ghost" className="no-print" onClick={onUnpublish} disabled={busy} title="Back to draft: numbers become live again; the text is kept">Unpublish</Btn>}
        </div>
      </section>

      {scope && <ScopeStrip project={scope} />}

      {/* KPIs */}
      <section aria-label="Key numbers" className="grid grid-cols-[repeat(auto-fit,_minmax(170px,_1fr))] gap-3">
        {kpis.map((k) => (
          <div data-card="" data-tint="" key={k.label} className="py-3.5 px-4" style={{ ...card, borderTop: `3px solid ${k.color}` }}>
            <div className="text-[11px] font-semibold text-ink-2">{k.label}</div>
            <div className="text-[24px] font-extrabold my-0.5 mx-0">{k.value}</div>
            <div className="text-[11px] font-semibold" style={{ color: k.deltaFg }}>{k.delta}</div>
            <div className="text-[11px] text-ink-3">{k.sub}</div>
          </div>
        ))}
      </section>

      {/* Summary + status + decisions */}
      <section className="grid grid-cols-[repeat(auto-fit,_minmax(340px,_1fr))] gap-4">
        <div data-card="" style={card}>
          <h3 className="mb-2.5" style={{ ...h3 }}>Executive summary</h3>
          {summaryParts.execSummary || summaryParts.summaryPoints.length ? (
            <div className="flex flex-col gap-2.5">
              {summaryParts.execSummary && <p className="m-0 text-[13px] leading-[1.65]">{summaryParts.execSummary}</p>}
              {summaryParts.summaryPoints.length > 0 && (
                <div>
                  <div className="text-[10px] font-bold tracking-[0.06em] text-ink-2 mb-1.5">KEY HIGHLIGHTS &amp; ATTENTION REQUIRED</div>
                  <div className="flex flex-col gap-1.5">
                    {summaryParts.summaryPoints.map((p, i) => {
                      const color = /attention|depend|risk|decision/i.test(p.label) ? '#d64545' : /progress|current/i.test(p.label) ? '#2e9e6b' : /achiev|complet/i.test(p.label) ? '#2f6fde' : C.text2;
                      return (
                        <div key={i} className="bg-page py-1.5 px-2.5 text-[12.5px] leading-normal" style={{ borderLeft: `3px solid ${color}`, borderRadius: '0 6px 6px 0' }}>
                          {p.label && <div className="text-[10px] font-bold tracking-[0.04em] uppercase" style={{ color }}>{p.label}</div>}
                          {p.text}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : summaryLines.length ? (
            <ul className="m-0 pl-[18px] flex flex-col gap-1.5 text-[13px] leading-[1.6]">
              {summaryLines.map((l, i) => <li key={i}>{l}</li>)}
            </ul>
          ) : (
            <div className="text-[13px] text-ink-3">{canEdit ? `No summary yet. Use "Edit summary": it opens with an auto draft from this month's numbers.` : 'No summary for this month yet.'}</div>
          )}
        </div>
        <div data-card="" className="flex flex-col gap-3.5" style={{ ...card }}>
          <div>
            <h3 className="mb-2.5" style={{ ...h3 }}>Status by area</h3>
            <div className="grid grid-cols-[repeat(2,_minmax(0,_1fr))] gap-2">
              {AREAS.map((a) => {
                const s = STATUS_LOOK[effectiveStatus(record, data, a.key)];
                return (
                  <div key={a.key} title={statusReason(data, a.key)} className="flex items-center gap-2 py-2 px-2.5 rounded-[10px]" style={{ background: s.bg }}>
                    <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: s.dot }} />
                    <span className="flex-1 text-[13px] font-semibold">{a.label}</span>
                    <span className="text-[11px] font-bold" style={{ color: s.fg }}>{s.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div>
            <h3 className="mb-2" style={{ ...h3 }}>Decisions needed from management</h3>
            {decisionLines.length ? (
              <ol className="m-0 pl-[18px] flex flex-col gap-1.5 text-[13px] leading-normal">
                {decisionLines.map((l, i) => <li key={i}>{l}</li>)}
              </ol>
            ) : <div className="text-[13px] text-ink-3">None this month.</div>}
          </div>
        </div>
      </section>

      {/* Timeline */}
      {data.phasePlan ? <PhaseTimeline plan={data.phasePlan} asOf={data.asOf} published={published} /> : (
      <section data-card="" style={card}>
        <div className="flex justify-between items-baseline flex-wrap gap-2 mb-3">
          <h3 style={h3}>Timeline</h3>
          <div className="flex gap-3.5 flex-wrap text-[11px] text-ink-2">
            <span className="inline-flex items-center gap-1.5"><span className="w-3.5 h-2 rounded bg-[#B8D3EA]" />Plan</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-3.5 h-2 rounded bg-brand" />Actual</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 bg-ink" style={{ transform: 'rotate(45deg)' }} />Milestone</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-0.5 h-3 bg-red-500" />{published ? 'Report date' : 'Today'}</span>
          </div>
        </div>
        {!tl.months.length || !tl.phases.length ? <div className="text-[13px] text-ink-3">No plan dates yet.</div> : (
          <div className="overflow-x-auto">
            <div style={{ minWidth: Math.max(640, 160 + tl.months.length * 64) }}>
              <div className="grid text-[11px]" style={{ gridTemplateColumns: `160px repeat(${tl.months.length}, minmax(0, 1fr))` }}>
                <span />
                {tl.months.map((m) => {
                  const current = m === data.period;
                  return <span key={m} className="py-1 px-1.5 border-l border-l-line whitespace-nowrap overflow-hidden" style={{ color: current ? C.primary : C.text2, fontWeight: current ? 700 : 500, background: current ? C.primaryBg : 'transparent' }}>{format(parseISO(`${m}-01`), 'MMM yy')}</span>;
                })}
              </div>
              <div className="relative flex flex-col gap-1.5 mt-1.5">
                {tl.phases.map((ph, index) => {
                  const ps = pos(ph.planStart); const pe = pos(ph.planEnd);
                  const as = pos(ph.start); const ae = pos(ph.end);
                  const actualEnd = as != null && ae != null ? as + (ae - as) * Math.min(1, ph.percent / 100) : null;
                  const late = ph.percent < 100 && (toDate(ph.end)?.getTime() ?? Infinity) < asOfDate.getTime();
                  return (
                    <div key={`${ph.name}-${index}`} className="grid grid-cols-[160px_1fr] items-center h-[26px]">
                      <span title={`${ph.name} · ${ph.percent}%`} className="text-[13px] font-medium whitespace-nowrap overflow-hidden text-ellipsis pr-2">{ph.name}</span>
                      <span className="relative h-full">
                        {ps != null && pe != null && <span className="absolute top-1 h-2 rounded bg-[#B8D3EA]" style={{ left: `${ps}%`, width: `${Math.max(0.5, pe - ps)}%` }} />}
                        {as != null && actualEnd != null && ph.percent > 0 && <span className="absolute top-3.5 h-2 rounded" style={{ background: late ? C.amber : C.primary, left: `${as}%`, width: `${Math.max(0.5, actualEnd - as)}%` }} />}
                      </span>
                    </div>
                  );
                })}
                {tl.milestones.length > 0 && (
                  <div className="grid grid-cols-[160px_1fr] items-center h-[26px]">
                    <span className="text-[13px] font-medium">Milestones</span>
                    <span className="relative h-full">
                      {tl.milestones.map((m, i) => {
                        const p = pos(m.date);
                        return p == null ? null : (
                          <span key={`${m.name}-${i}`} title={`${m.name} · ${shortDate(m.date)} · ${m.status}`}
                            className="absolute top-2 w-2.5 h-2.5 -ml-[5px]" style={{ transform: 'rotate(45deg)', left: `${p}%`, background: msColor(m.status, m.date) }} />
                        );
                      })}
                    </span>
                  </div>
                )}
                {asOfPos != null && <span aria-hidden="true" className="absolute -top-[26px] bottom-0 w-0.5 bg-red-500" style={{ left: `calc(160px + (100% - 160px) * ${asOfPos / 100})` }} />}
              </div>
            </div>
          </div>
        )}
      </section>
      )}

      {/* Progress Overview */}
      {data.progressChart && <ProgressOverview chart={data.progressChart} />}

      {/* Progress by methodology stage (falls back to the old phase summary) */}
      {data.stages && data.stages.length > 0 ? <MethodologyStages stages={data.stages} asOf={data.asOf} startDate={data.project.startDate} /> : (
      <section data-card="" style={card}>
        <div className="flex flex-wrap justify-between items-baseline gap-2 mb-1">
          <h3 style={h3}>Completed since project start</h3>
          <span style={sub}>{shortDate(data.project.startDate)} – {shortDate(data.asOf)}</span>
        </div>
        <div className="flex flex-wrap gap-5 text-[13px] text-ink-2 mb-3.5">
          <span><strong className="text-ink">{data.completed.tasksDone} of {data.completed.tasksTotal}</strong> tasks done</span>
          <span><strong className="text-ink">{data.completed.milestonesAchieved} of {data.completed.milestonesTotal}</strong> milestones achieved</span>
          <span><strong className="text-ink">{data.completed.phasesComplete} of {data.completed.phasesTotal}</strong> phases complete</span>
          <span><strong className="text-ink">{cr.delivered}</strong> change requests delivered</span>
        </div>
        {data.completed.phases.length === 0 ? <div className="text-[13px] text-ink-3">No tasks in the plan yet.</div> : (
          <div className="grid grid-cols-[repeat(auto-fit,_minmax(220px,_1fr))] gap-3">
            {data.completed.phases.map((p, index) => {
              const done = p.state === 'done';
              const started = p.state === 'progress';
              const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
              return (
                <div key={`${p.name}-${index}`} className="border border-line rounded-[10px] p-3 flex flex-col gap-2" style={{ background: done ? '#F0FDF4' : C.white }}>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-[13px] font-bold">{p.name}</span>
                    <span className="text-[11px] font-bold py-0 px-2 rounded-full whitespace-nowrap" style={{ background: done ? C.greenBg : started ? C.primaryBg : C.bg2, color: done ? '#047857' : started ? '#0A3F68' : C.text2 }}>
                      {done ? `Completed ${p.finishedOn ? format(parseISO(p.finishedOn), 'dd/MM/yyyy') : ''}` : started ? 'In progress' : 'Not started'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="flex-1 h-1.5 rounded-[3px] bg-page-2 relative overflow-hidden">
                      <span className="absolute left-0 top-0 bottom-0 rounded-[3px]" style={{ width: `${pct}%`, background: done ? C.green : C.primary }} />
                    </span>
                    <span className="text-[11px] text-ink-2 whitespace-nowrap">{p.done} / {p.total} tasks</span>
                  </div>
                  {p.items.length ? p.items.map((it, i) => (
                    <div key={i} className="flex gap-1.5 text-[11px] leading-normal">
                      <span aria-hidden="true" className="text-[#047857] font-bold">✓</span><span>{it}</span>
                    </div>
                  )) : <div className="text-[11px] text-ink-3">Nothing finished yet</div>}
                </div>
              );
            })}
          </div>
        )}
      </section>
      )}

      {/* Done / next / issues */}
      <section className="grid grid-cols-[repeat(auto-fit,_minmax(280px,_1fr))] gap-4">
        <div data-card="" style={card}>
          <h3 style={h3}>Done this month</h3>
          <div className="mt-0.5 mx-0 mb-2.5" style={{ ...sub }}>Tasks finished in {monthName} · {data.doneThisMonth.count}</div>
          {data.doneThisMonth.items.length ? data.doneThisMonth.items.map((t, i) => (
            <div key={i} style={row}><span aria-hidden="true" className="text-[#047857] font-bold">✓</span><span className="flex-1">{t.name}</span><span className="whitespace-nowrap" style={{ ...sub }}>{fmtDate(t.date)}</span></div>
          )) : <div className="text-[13px] text-ink-3">No tasks finished this month.</div>}
          {data.doneThisMonth.count > data.doneThisMonth.items.length && <div className="mt-1.5" style={{ ...sub }}>+{data.doneThisMonth.count - data.doneThisMonth.items.length} more</div>}
        </div>
        <div data-card="" style={card}>
          <h3 style={h3}>Plan for next month</h3>
          <div className="mt-0.5 mx-0 mb-2.5" style={{ ...sub }}>Tasks due in {nextName} · {data.nextMonth.count}</div>
          {data.nextMonth.items.length ? data.nextMonth.items.map((t, i) => (
            <div key={i} style={row}><span aria-hidden="true" className="text-brand font-bold">→</span><span className="flex-1">{t.name}</span><span className="whitespace-nowrap" style={{ ...sub }}>{fmtDate(t.date)}</span></div>
          )) : <div className="text-[13px] text-ink-3">No tasks due next month.</div>}
          {data.nextMonth.count > data.nextMonth.items.length && <div className="mt-1.5" style={{ ...sub }}>+{data.nextMonth.count - data.nextMonth.items.length} more</div>}
        </div>
        <div data-card="" style={card}>
          <h3 style={h3}>Top issues &amp; risks</h3>
          <div className="mt-0.5 mx-0 mb-2.5" style={{ ...sub }}>Open · {issues.open} issues · {issues.risksOpen} risks</div>
          {data.topIssues.length ? data.topIssues.map((it, i) => {
            const issue = it.kind === 'Issue';
            const blocked = it.status === 'Blocked';
            return (
              <div key={i} className="py-2 px-0 border-t border-t-line">
                <div className="flex gap-2 items-center">
                  <span className="text-[11px] font-bold py-0 px-2 rounded-full" style={{ background: issue ? (blocked ? C.redBg : C.blueBg) : C.amberBg, color: issue ? (blocked ? '#B91C1C' : '#1D4ED8') : '#92400E' }}>{it.kind}</span>
                  <span className="text-[13px] font-semibold flex-1">{it.title}</span>
                </div>
                <div className="text-ink-2 mt-[3px]" style={{ ...sub }}>{it.meta}</div>
              </div>
            );
          }) : <div className="text-[13px] text-ink-3">No open issues or risks.</div>}
        </div>
      </section>

      {/* Billing + CR */}
      <section className="grid grid-cols-[repeat(auto-fit,_minmax(340px,_1fr))] gap-4">
        <div data-card="" className="overflow-x-auto" style={{ ...card }}>
          <h3 className="mb-2.5" style={{ ...h3 }}>Milestones &amp; billing</h3>
          {data.billing.length === 0 ? <div className="text-[13px] text-ink-3">No milestones.</div> : (
            <table className="w-full text-[13px] min-w-[420px]" style={{ borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  {['Milestone', 'Due', ...(showAmounts ? ['Amount'] : []), 'Status'].map((h) => (
                    <th key={h} className="text-[11px] text-ink-2 py-1.5 px-2 border-b border-b-line" style={{ textAlign: h === 'Amount' ? 'right' : 'left' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.billing.map((b, i) => {
                  const paid = b.status === 'paid';
                  const overdue = !paid && b.overdueDays > 0;
                  const label = paid ? 'Paid' : `${b.status === 'billed' ? 'Billed' : 'Pending'}${overdue ? ` · overdue ${b.overdueDays}d` : ''}`;
                  return (
                    <tr key={i}>
                      <td className="p-2 border-b border-b-line">{b.name}</td>
                      <td className="p-2 border-b border-b-line whitespace-nowrap">{shortDate(b.due)}</td>
                      {showAmounts && <td className="p-2 border-b border-b-line text-right">{money(b.amount)}</td>}
                      <td className="p-2 border-b border-b-line">
                        <span className="text-[11px] font-bold py-px px-2 rounded-full whitespace-nowrap" style={{ background: paid ? C.greenBg : overdue ? C.redBg : C.bg2, color: paid ? '#047857' : overdue ? '#B91C1C' : C.text2 }}>{label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <div data-card="" style={card}>
          <h3 className="mb-2.5" style={{ ...h3 }}>Change requests this month</h3>
          {cr.inMonth.length ? cr.inMonth.map((c, i) => (
            <div key={i} style={row}>
              <span className="font-semibold">{c.id}</span><span className="flex-1">{c.title}</span>
              <span className="text-[11px] font-bold py-px px-2 rounded-full whitespace-nowrap" style={{ background: c.status === 'Rejected' ? C.redBg : ['Approved', 'Implemented', 'Close'].includes(c.status) ? C.greenBg : C.blueBg, color: c.status === 'Rejected' ? '#B91C1C' : ['Approved', 'Implemented', 'Close'].includes(c.status) ? '#047857' : '#1D4ED8' }}>
                {c.status} · {c.manday} md
              </span>
            </div>
          )) : <div className="text-[13px] text-ink-3">No change requests this month.</div>}
        </div>
      </section>

      <footer className="no-print flex flex-wrap justify-between gap-2 text-[11px] text-ink-3 pt-0 px-0.5 pb-2" >
        <span>
          {published
            ? `Numbers frozen on ${shortDate(data.asOf)} when the report was published`
            : data.period < format(new Date(), 'yyyy-MM')
              ? 'Not published: progress, issue and payment figures are today\'s values; task lists follow the month'
              : `Live numbers as of ${shortDate(data.asOf)} · they freeze when the report is published`}
        </span>
        {publishedPeriods.filter((p) => p !== data.period).length > 0 && (
          <span>
            Earlier reports:{' '}
            {publishedPeriods.filter((p) => p !== data.period).slice(0, 6).map((p, i) => (
              <React.Fragment key={p}>
                {i > 0 && ' · '}
                <button type="button" onClick={() => onOpenPeriod(p)} className="border-0 bg-transparent p-0 text-brand font-sans text-[11px] cursor-pointer">{periodLabel(p)}</button>
              </React.Fragment>
            ))}
          </span>
        )}
      </footer>
    </div>
  );
}
