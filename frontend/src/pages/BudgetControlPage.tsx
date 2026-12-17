import { cx } from '../utils/cx';
import React from 'react';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileText } from 'lucide-react';
import { Btn, C } from '../components/Common';
import { AdminHeader, FormModal, Pill, SearchBox, td, th, tw } from '../components/Admin/AdminUi';
import { useAuth } from '../contexts/AuthContext';
import { useProjects } from '../queries/projects';
import { useMasterCodes } from '../queries';
import { effortApi, memberApi, taskApi } from '../services/api';
import { BUDGET_STATUS, budgetReportApi, type BudgetReport, type BudgetStatus } from '../services/budgetReports';
import {
  buildBudgetSnapshot, defaultPeriod, dueDateOf, exportBudgetPdf, exportBudgetPdfs, exportBudgetXlsx, type BudgetPdfArgs, periodLabel, shiftPeriod, usedToDate, type BudgetSnapshot,
} from '../utils/budgetControl';
import { isClosedStatus, isHyperCareStatus, projectHealth } from '../utils/projectHealth';
import type { Effort, Member, Project, Task } from '../types';
import { useProjectsAccess } from '../services/access';
import { compareProjectCode } from '../utils';

const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 });
const when = (v: string | null) => (v ? format(new Date(v), 'dd/MM/yyyy') : '');

interface Row { project: Project; report: BudgetReport | null; snap: BudgetSnapshot; pmName: string; pm: Member | null; advisorName: string; frozen: boolean; finished: boolean }

/** /budget — the monthly Budget Control report: the project's PM prepares, the Project Advisor reviews and approves (due by the 5th). */
export default function BudgetControlPage() {
  const { profile } = useAuth();
  const role = profile?.role || '';
  const accessMap = useProjectsAccess();
  const projects = useProjects();
  const masterCodes = useMasterCodes();
  const thisMonth = format(new Date(), 'yyyy-MM');
  const [period, setPeriod] = React.useState(defaultPeriod());
  const [efforts, setEfforts] = React.useState<Effort[]>([]);
  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [members, setMembers] = React.useState<Member[]>([]);
  const [reports, setReports] = React.useState<BudgetReport[]>([]);
  const [reportsPeriod, setReportsPeriod] = React.useState('');
  const autoAdvanced = React.useRef(false);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [openId, setOpenId] = React.useState('');
  // Finished projects (Hyper Care, closed, or 100% complete) are hidden unless asked for.
  const [showFinished, setShowFinished] = React.useState(false);
  // Projects ticked for "Print selected" (one PDF, one project per page)
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [printing, setPrinting] = React.useState(false);

  const loadReports = React.useCallback(async () => {
    try { setReports(await budgetReportApi.listForPeriod(period)); setReportsPeriod(period); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load reports'); }
  }, [period]);
  React.useEffect(() => {
    let alive = true;
    setLoading(true);
    void Promise.all([
      effortApi.getByProject().then((r) => r.data).catch(() => [] as Effort[]),
      taskApi.getByProject().then((r) => r.data).catch(() => [] as Task[]),
      memberApi.getByProject().then((r) => r.data).catch(() => [] as Member[]),
    ]).then(([e, t, m]) => { if (alive) { setEfforts(e); setTasks(t); setMembers(m); setLoading(false); } });
    return () => { alive = false; };
  }, []);
  React.useEffect(() => { void loadReports(); }, [loadReports]);

  const statusLabel = (p: Project) => masterCodes.find((c) => c.codeType === 'project_status' && c.codeValue === p.status)?.label || '';
  const pmMemberOf = (p: Project) => members.find((m) => m.projectId === p.id && /project manager/i.test(m.role) && m.type !== 'client') || null;
  const pmOf = (p: Project) => pmMemberOf(p)?.name || '';
  const advisorOf = (p: Project) => members.find((m) => m.projectId === p.id && /project advisor/i.test(m.role) && m.type !== 'client')?.name || '';

  const allRows: Row[] = projects
    .map((project) => {
      const report = reports.find((r) => r.projectId === project.id) || null;
      const frozen = !!report?.snapshot && report.status !== 'draft' && report.status !== 'returned';
      const actual = projectHealth(tasks.filter((t) => t.projectId === project.id)).actual;
      const snap = frozen ? report!.snapshot! : buildBudgetSnapshot(project, efforts.filter((e) => e.projectId === project.id), period, actual);
      const label = statusLabel(project);
      const finished = isClosedStatus(project.status, label) || isHyperCareStatus(project.status, label) || actual >= 100;
      return { project, report, snap, pmName: report?.preparedName || pmOf(project), pm: pmMemberOf(project), advisorName: advisorOf(project), frozen, finished };
    })
    .filter((r) => r.snap.budget > 0 || r.report);
  const finishedCount = allRows.filter((r) => r.finished).length;
  // On first load: when every running project's report for last month is already approved, open the next month.
  React.useEffect(() => {
    if (autoAdvanced.current || loading || reportsPeriod !== period || period !== defaultPeriod()) return;
    autoAdvanced.current = true;
    const active = allRows.filter((r) => !r.finished);
    const next = shiftPeriod(period, 1);
    if (active.length && active.every((r) => r.report?.status === 'approved') && next <= thisMonth) setPeriod(next);
  });
  const rows = allRows
    .filter((r) => showFinished || !r.finished)
    .filter((r) => !search.trim() || `${r.project.code} ${r.project.name} ${r.project.customerAbbreviation} ${r.pmName}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => compareProjectCode(a.project, b.project));

  const due = dueDateOf(period);
  const statusOf = (r: Row): BudgetStatus | 'none' => r.report?.status || 'none';
  const counts = rows.reduce<Record<string, number>>((acc, r) => { const s = statusOf(r); acc[s] = (acc[s] || 0) + 1; return acc; }, {});
  const roleIn = (r: Row) => (role === 'sponsor' ? null : accessMap?.get(r.project.id)?.projectRole ?? null);
  const waitingOnMe = (r: Row) => (roleIn(r) === 'pm' && ['none', 'draft', 'returned'].includes(statusOf(r)))
    || (roleIn(r) === 'advisor' && ['submitted', 'reviewed'].includes(statusOf(r)));
  const open = rows.find((r) => r.project.id === openId) || null;
  const pickedRows = rows.filter((r) => picked.has(r.project.id));
  const allPicked = rows.length > 0 && pickedRows.length === rows.length;
  const toggle = (id: string) => setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const printSelected = async () => {
    if (!pickedRows.length) return;
    setPrinting(true);
    try { await exportBudgetPdfs(pickedRows.map(pdfArgsOf)); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'PDF export failed'); }
    finally { setPrinting(false); }
  };

  const noTable = /relation|schema cache/i.test(error);

  return (
    <div className="h-full overflow-y-auto py-6 px-8 box-border flex flex-col gap-4 font-sans [&>*]:shrink-0">
      <AdminHeader title="Budget Control" description="Man-day budget against man-days used, reported every month by the 5th: the PM prepares and the Project Advisor reviews and approves." />

      <div className="flex flex-wrap gap-3 items-center">
        <div className="flex items-center gap-1 h-9 py-0 px-1 border border-line rounded-lg bg-white">
          <button type="button" aria-label="Previous month" onClick={() => setPeriod(shiftPeriod(period, -1))} style={navBtn(false)}><ChevronLeft size={16} /></button>
          <span className="text-[13px] font-semibold text-ink min-w-[120px] text-center">{periodLabel(period)}</span>
          <button type="button" aria-label="Next month" disabled={period >= thisMonth} onClick={() => setPeriod(shiftPeriod(period, 1))} style={navBtn(period >= thisMonth)}><ChevronRight size={16} /></button>
        </div>
        <span className="text-[13px] text-ink-2">
          Due {format(due, 'dd/MM/yyyy')}
        </span>
        <span className="ml-auto flex gap-1.5 flex-wrap">
          {(['none', 'draft', 'returned', 'submitted', 'reviewed', 'approved'] as const).filter((s) => counts[s]).map((s) => (
            <Pill key={s} bg={BUDGET_STATUS[s].bg} fg={BUDGET_STATUS[s].fg}>{BUDGET_STATUS[s].label} · {counts[s]}</Pill>
          ))}
        </span>
      </div>

      {noTable ? (
        <div data-card="" className={cx(tw.panel, '!p-[18px] !text-[13px] !text-red-500')}>Budget Control is not set up yet: run the migration 2026-11-27-methodology-and-budget-control.sql.</div>
      ) : (
        <section data-card="" className={cx(tw.panel, '!overflow-hidden')}>
          <div className="flex flex-wrap gap-3 items-center py-3 px-3.5 border-b border-b-line">
            <SearchBox value={search} onChange={setSearch} placeholder="Search project or PM" />
            <label className="flex items-center gap-2 text-[13px] text-ink-2 cursor-pointer">
              <input type="checkbox" checked={showFinished} onChange={(e) => setShowFinished(e.target.checked)} className="accent-brand" />
              Show finished projects{finishedCount ? ` (${finishedCount})` : ''}
            </label>
            <span className="ml-auto flex items-center gap-2.5">
              {pickedRows.length > 0 && <button type="button" onClick={() => setPicked(new Set())} className="border-0 bg-transparent text-ink-2 text-[13px] cursor-pointer p-0">Clear</button>}
              <Btn small onClick={() => void printSelected()} disabled={!pickedRows.length || printing}>
                <FileText size={14} className="mr-1.5" />{printing ? 'Creating PDF…' : `Print selected${pickedRows.length ? ` (${pickedRows.length})` : ''}`}
              </Btn>
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px]" style={{ borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th className={cx(tw.th, '!w-9')}>
                    <input type="checkbox" aria-label="Select all projects" checked={allPicked} disabled={!rows.length}
                      ref={(el) => { if (el) el.indeterminate = pickedRows.length > 0 && !allPicked; }}
                      onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map((r) => r.project.id)))} className="accent-brand" />
                  </th>
                  <th className={tw.th}>Project</th><th className={tw.th}>PM</th><th className={cx(tw.th, '!text-right')}>Budget (MD)</th>
                  <th className={cx(tw.th, '!text-right')}>Used in month</th><th className={cx(tw.th, '!text-right')}>Used to date</th>
                  <th className={tw.th}>Used vs progress</th><th className={tw.th}>Status</th><th className={cx(tw.th, '!w-[90px]')}><span className="absolute -left-[9999px]">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {loading ? <tr><td colSpan={9} className={cx(tw.td, '!text-ink-2')}>Loading…</td></tr>
                  : rows.length === 0 ? <tr><td colSpan={9} className={cx(tw.td, '!text-ink-2')}>No projects with a man-day budget. Set budgets in each project's Plan › Effort.</td></tr>
                    : rows.map((r) => {
                      const pct = r.snap.budget ? Math.round((r.snap.usedToDate / r.snap.budget) * 100) : 0;
                      const over = pct - r.snap.progress;
                      const s = BUDGET_STATUS[statusOf(r)];
                      return (
                        <tr key={r.project.id} onClick={() => setOpenId(r.project.id)} className="cursor-pointer" style={{ background: picked.has(r.project.id) ? C.primaryBg : waitingOnMe(r) ? '#FFFBEB' : undefined }}>
                          <td className={tw.td} onClick={(e) => e.stopPropagation()}>
                            <input type="checkbox" aria-label={`Select ${r.project.code}`} checked={picked.has(r.project.id)} onChange={() => toggle(r.project.id)} className="accent-brand" />
                          </td>
                          <td className={tw.td}>
                            <div className="font-semibold">{r.project.code}{r.project.customerAbbreviation ? ` (${r.project.customerAbbreviation})` : ''}</div>
                            <div className="text-[11px] text-ink-2">{r.project.name}{r.finished && <span className="ml-1.5 text-[11px] font-bold text-ink-2 bg-page-2 py-0 px-1.5 rounded-full">Finished</span>}</div>
                          </td>
                          <td className={cx(tw.td, '!text-ink-2')}>{r.pmName || '—'}</td>
                          <td className={cx(tw.td, '!text-right')}>{fmt(r.snap.budget)}</td>
                          <td className={cx(tw.td, '!text-right')}>{fmt(r.snap.usedInMonth)}</td>
                          <td className={cx(tw.td, '!text-right')}>{fmt(r.snap.usedToDate)}</td>
                          <td className={tw.td}>
                            <div className="text-[13px]" style={{ color: over > 15 ? '#B91C1C' : over > 5 ? '#B45309' : C.text }}>{pct}% used · {r.snap.progress}% done</div>
                            <div className="relative h-1.5 rounded-[3px] bg-page-2 mt-1 max-w-[180px]">
                              <div className="h-full rounded-[3px]" style={{ width: `${Math.min(100, pct)}%`, background: over > 15 ? C.red : over > 5 ? C.amber : C.primary }} />
                              <div title="Progress" className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-ink" style={{ left: `calc(${Math.min(100, r.snap.progress)}% - 1px)` }} />
                            </div>
                          </td>
                          <td className={tw.td}>
                            <Pill bg={s.bg} fg={s.fg}>{s.label}</Pill>
                            {waitingOnMe(r) && <div className="text-[11px] text-[#B45309] mt-0.5">Waiting for you</div>}
                          </td>
                          <td className={cx(tw.td, '!text-right')}><Btn small variant="outline" onClick={() => setOpenId(r.project.id)}>Open</Btn></td>
                        </tr>
                      );
                    })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {open && <ReportModal row={open} period={period} role={role} projectRole={roleIn(open)} isTeamLead={!!accessMap?.get(open.project.id)?.isTeamLead && role === 'team_lead'} onClose={() => setOpenId('')} onChanged={() => void loadReports()} />}
    </div>
  );
}

/** PDF data for one row: PM (and signature) and Project Advisor come from Members. */
const pdfArgsOf = (r: Row): BudgetPdfArgs => ({
  snapshot: r.snap, project: r.project, pmName: r.pm?.name || r.pmName, status: BUDGET_STATUS[r.report?.status || 'none'].label,
  preparedAt: r.report?.preparedAt || null, pmSignature: r.pm?.signature || '', advisorName: r.advisorName,
});

const navBtn = (disabled: boolean): React.CSSProperties => ({ width: 28, height: 28, border: 0, background: 'transparent', color: disabled ? C.border2 : C.text2, cursor: disabled ? 'default' : 'pointer', display: 'grid', placeItems: 'center' });

function ReportModal({ row, period, role, projectRole, isTeamLead, onClose, onChanged }: { row: Row; period: string; role: string; projectRole: string | null; isTeamLead: boolean; onClose: () => void; onChanged: () => void }) {
  const { project, report, snap, pmName } = row;
  const status: BudgetStatus | 'none' = report?.status || 'none';
  const isAdmin = role === 'admin';
  const [comment, setComment] = React.useState(report?.comment || '');
  const [returning, setReturning] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  // PM (or the team's lead) prepares; the Project Advisor reviews and approves in one step, or returns it.
  const isAdvisor = projectRole === 'advisor';
  const canSubmit = (isAdmin || projectRole === 'pm' || isTeamLead) && ['none', 'draft', 'returned'].includes(status);
  const canReview = false;
  const canApprove = (isAdmin || isAdvisor) && (status === 'submitted' || status === 'reviewed');
  const canReturn = (isAdmin || isAdvisor) && (status === 'submitted' || status === 'reviewed');
  const canReopen = isAdmin && status !== 'none' && status !== 'draft';

  const act = async (next: BudgetStatus, extra: Parameters<typeof budgetReportApi.transition>[3] = {}, ok = 'Saved') => {
    setBusy(true);
    try {
      await budgetReportApi.transition(project.id, period, next, extra);
      toast.success(ok);
      onChanged();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update the report');
    } finally { setBusy(false); }
  };

  const doExport = async () => {
    try {
      const { skipped } = await exportBudgetXlsx({ snapshot: snap, project, pmName, reviewedName: report?.reviewedName || '', approvedName: report?.approvedName || '' });
      if (skipped.length) toast(`Not in the template, so not exported: ${skipped.join(', ')}`, { duration: 6000 });
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Export failed'); }
  };

  const doPdf = async () => {
    try {
      await exportBudgetPdf(pdfArgsOf(row));
    } catch (e) { toast.error(e instanceof Error ? e.message : 'PDF export failed'); }
  };

  const months = snap.months.filter((m) => m <= period);
  const cell: React.CSSProperties = { ...td, padding: '7px 10px', textAlign: 'right', whiteSpace: 'nowrap' };
  const head: React.CSSProperties = { ...th, padding: '8px 10px', textAlign: 'right' };
  const steps: { label: string; name: string; at: string | null; done: boolean }[] = [
    { label: 'Prepared by (PM)', name: report?.preparedName || '', at: report?.preparedAt || null, done: ['submitted', 'reviewed', 'approved'].includes(status) },
    { label: 'Reviewed & approved by (Project Advisor)', name: report?.approvedName || report?.reviewedName || '', at: report?.approvedAt || report?.reviewedAt || null, done: status === 'approved' },
  ];
  const s = BUDGET_STATUS[status];

  return (
    <FormModal title={`Budget Control · ${periodLabel(period)}`} subtitle={`${project.code}${project.customerAbbreviation ? ` (${project.customerAbbreviation})` : ''} · ${project.name}`} onClose={onClose} busy={busy} width={1100}
      footer={<>
        <Btn onClick={() => void doPdf()} disabled={busy}><FileText size={14} className="mr-1.5" />Export PDF</Btn>
        <Btn variant="ghost" onClick={() => void doExport()} disabled={busy} title="The company Excel template"><FileSpreadsheet size={14} className="mr-1.5" />Excel</Btn>
        {canReopen && <Btn variant="ghost" onClick={() => void act('draft', {}, 'Reopened as draft')} disabled={busy}>Reopen</Btn>}
        <span className="ml-auto" />
        <Btn variant="ghost" onClick={onClose} disabled={busy}>Close</Btn>
        {canReturn && <Btn variant="outline" onClick={() => setReturning(true)} disabled={busy} style={{ color: '#B91C1C', borderColor: '#FCA5A5' }}>Return</Btn>}
        {canSubmit && <Btn onClick={() => void act('submitted', { snapshot: buildFresh(), comment }, 'Submitted for review')} disabled={busy || !snap.budget}>Submit</Btn>}
        {canReview && <Btn onClick={() => void act('reviewed', {}, 'Reviewed')} disabled={busy}>Mark reviewed</Btn>}
        {canApprove && <Btn onClick={() => void act('approved', {}, 'Approved')} disabled={busy}>Approve</Btn>}
      </>}>
      <div className="flex flex-wrap gap-2.5 items-center">
        <Pill bg={s.bg} fg={s.fg}>{s.label}</Pill>
        <span className="text-[13px] text-ink-2">PM: {pmName || '—'} · Due {format(dueDateOf(period), 'dd/MM/yyyy')}</span>
        <span className="text-[11px] text-ink-3 ml-auto">{row.frozen ? `Figures frozen when submitted (${when(report?.preparedAt || null)})` : 'Live figures from Plan › Effort'}</span>
      </div>

      {status === 'returned' && report?.returnReason && (
        <div className="py-2.5 px-3 rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] text-[13px] text-[#991B1B]">
          Returned by {report.returnedName || '—'} on {when(report.returnedAt)}: {report.returnReason}
        </div>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,_minmax(150px,_1fr))] gap-2.5">
        {[
          ['Budget', `${fmt(snap.budget)} MD`],
          ['Used in month', `${fmt(snap.usedInMonth)} MD`],
          ['Used to date', `${fmt(snap.usedToDate)} MD`],
          ['Remaining', `${fmt(snap.budget - snap.usedToDate)} MD`],
          ['Used / progress', `${snap.budget ? Math.round((snap.usedToDate / snap.budget) * 100) : 0}% / ${snap.progress}%`],
        ].map(([label, value]) => (
          <div key={label} className="py-2.5 px-3 rounded-[10px] bg-page">
            <div className="text-[11px] text-ink-2">{label}</div>
            <div className="text-[16px] font-bold text-ink">{value}</div>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto border border-line rounded-[10px]">
        <table className="w-full" style={{ borderCollapse: 'collapse', minWidth: 640 + months.length * 64 }}>
          <thead>
            <tr>
              <th className="text-left" style={{ ...head }}>Activity</th><th style={head}>Budget</th>
              {months.map((m) => <th key={m} style={{ ...head, color: m === period ? '#0A3F68' : C.text2 }}>{format(new Date(`${m}-01T00:00:00`), 'MMM yy')}</th>)}
              <th style={head}>Used</th><th style={head}>Balance</th>
            </tr>
          </thead>
          <tbody>
            {snap.lines.map((l, i) => {
              const used = usedToDate(l);
              return (
                <tr key={`${l.module}-${i}`}>
                  <td className="text-left whitespace-normal" style={{ ...cell }}>{l.module}{!l.code && <span className="text-[11px] text-[#B45309]"> · not a template line</span>}</td>
                  <td style={cell}>{fmt(l.budget)}</td>
                  {months.map((m) => <td key={m} style={{ ...cell, color: l.used[m] ? C.text : C.text3, background: m === period ? '#F5F7FF' : undefined }}>{l.used[m] ? fmt(l.used[m]) : '–'}</td>)}
                  <td className="font-semibold" style={{ ...cell }}>{fmt(used)}</td>
                  <td style={{ ...cell, color: l.budget - used < 0 ? '#B91C1C' : C.text }}>{fmt(l.budget - used)}</td>
                </tr>
              );
            })}
            <tr>
              <td className="text-left font-bold" style={{ ...cell }}>Total</td>
              <td className="font-bold" style={{ ...cell }}>{fmt(snap.budget)}</td>
              {months.map((m) => <td key={m} className="font-bold" style={{ ...cell }}>{fmt(snap.lines.reduce((a, l) => a + (l.used[m] || 0), 0))}</td>)}
              <td className="font-bold" style={{ ...cell }}>{fmt(snap.usedToDate)}</td>
              <td className="font-bold" style={{ ...cell }}>{fmt(snap.budget - snap.usedToDate)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,_minmax(220px,_1fr))] gap-2.5">
        {steps.map((st) => (
          <div key={st.label} className="py-2.5 px-3 rounded-[10px]" style={{ border: `1px solid ${st.done ? '#A7F3D0' : C.border}`, background: st.done ? '#F0FDF4' : C.white }}>
            <div className="text-[11px] font-bold text-ink-2">{st.label.toUpperCase()}</div>
            <div className="text-[13px] font-semibold" style={{ color: st.done ? '#047857' : C.text3 }}>{st.done ? st.name || '—' : 'Pending'}</div>
            {st.done && <div className="text-[11px] text-ink-2">{when(st.at)}</div>}
          </div>
        ))}
      </div>

      <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink">
        Comment from the PM
        <textarea rows={2} value={comment} disabled={!canSubmit} onChange={(e) => setComment(e.target.value)} placeholder={canSubmit ? 'Explain any overrun or change (optional)' : ''}
          className="font-sans text-[13px] py-2 px-3 border-[1.5px] border-line rounded-[10px] resize-y text-ink" style={{ background: canSubmit ? C.white : C.bg }} />
      </label>

      {returning && (
        <div className="p-3 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] flex flex-col gap-2">
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[#991B1B]">
            Reason for returning
            <textarea rows={2} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} className="font-sans text-[13px] py-2 px-3 border-[1.5px] border-[#FCA5A5] rounded-[10px]" />
          </label>
          <div className="flex gap-2 justify-end">
            <Btn variant="ghost" small onClick={() => setReturning(false)} disabled={busy}>Cancel</Btn>
            <Btn variant="danger" small disabled={busy || !reason.trim()} onClick={() => void act('returned', { returnReason: reason.trim() }, 'Returned to the PM')}>Return to PM</Btn>
          </div>
        </div>
      )}
    </FormModal>
  );

  // Submitting freezes the figures as they are right now.
  function buildFresh(): BudgetSnapshot {
    return row.frozen ? snap : { ...snap, takenAt: new Date().toISOString() };
  }
}
