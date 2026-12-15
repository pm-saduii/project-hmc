import { changeRequests as crData, efforts as effortsData, issues as issuesData, milestones as msData, progressSnapshots as snapshotsData, risks as risksData, tasks as tasksData, type CRWithItems } from '../queries/projectData';
import type { Effort, Issue, Milestone, ProjectProgressSnapshot, Risk, Task } from '../types';
const NO_SNAPSHOTS: ProjectProgressSnapshot[] = [];
const NO_EFFORTS: Effort[] = [];
const NO_MILESTONES: Milestone[] = [];
const NO_TASKS: Task[] = [];
const NO_RISKS: Risk[] = [];
const NO_ISSUES: Issue[] = [];
const NO_CRS: CRWithItems[] = [];
import React from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { ChevronLeft, ChevronRight, Home, Search } from 'lucide-react';
import { useStore } from '../store';
import { useProjects } from '../queries/projects';
import { useMasterCodes } from '../queries';
import { useAuth } from '../contexts/AuthContext';
import { useRolePermissions } from '../hooks/useRolePermissions';
import { monthlyReportApi } from '../services/api';
import { Btn, C, Modal } from '../components/Common';
import MonthlyReportView, { STATUS_LOOK, effectiveStatus } from '../components/OnePage/MonthlyReportView';
import OnePageOverview from '../components/OnePage/OnePageOverview';
import MonthlyReportEditor, { draftFrom, type ReportDraft } from '../components/OnePage/MonthlyReportEditor';
import { isClosedStatus, isHyperCareStatus } from '../utils/projectHealth';
import { stageExtras, timelineExtras } from '../utils/onePageExtras';
import { REPORT_DATA_VERSION, buildMonthlyReport, periodLabel, shiftPeriod, type MonthlyReportData } from '../utils/monthlyReport';
import type { MonthlyReport, Project, ReportStatus } from '../types';
import { useProjectAccess } from '../services/access';
import { HideProjectListButton, ShowProjectListButton, useProjectListHidden } from '../components/Common/ProjectListToggle';
import { compareProjectCode } from '../utils';

const F = 'Poppins, sans-serif';
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function useIsNarrow(): boolean {
  const [narrow, setNarrow] = React.useState(() => typeof window !== 'undefined' && window.innerWidth < 900);
  React.useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 900);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return narrow;
}

function ConfirmBox({ title, message, confirmLabel, busy, onConfirm, onCancel }: {
  title: string; message: string; confirmLabel: string; busy: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <Modal title={title} onClose={busy ? () => undefined : onCancel} width={440}>
      <p className="text-[13px] text-ink-2 mt-0 mx-0 mb-5 leading-[1.6]">{message}</p>
      <div className="flex gap-2.5 justify-end">
        <Btn variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Btn>
        <Btn onClick={onConfirm} disabled={busy}>{busy ? 'Working…' : confirmLabel}</Btn>
      </div>
    </Modal>
  );
}

/**
 * /one-page/:projectId?month=YYYY-MM — Monthly Executive Report.
 * Left: month and running projects (with each one's report state). Right: the report.
 * A draft shows live numbers; a published month shows the numbers frozen when it was published.
 */
export default function OnePagePage() {
  const { projectId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const narrow = useIsNarrow();
  const { user, profile } = useAuth();
  const permissions = useRolePermissions();
  const access = useProjectAccess(projectId);
  const canEdit = !!access?.canManage;
  const showAmounts = permissions.getMaskedAmount(1) !== 0;

  const thisMonth = format(new Date(), 'yyyy-MM');
  const monthParam = params.get('month') || '';
  const period = PERIOD_RE.test(monthParam) && monthParam <= thisMonth ? monthParam : thisMonth;
  const setPeriod = (next: string) => setParams((p) => { const n = new URLSearchParams(p); n.set('month', next); return n; }, { replace: true });
  const withMonth = (path: string) => `${path}?month=${period}`;

  const projects = useProjects();
  const masterCodes = useMasterCodes();
  const activeProject = useStore((s) => s.activeProject);

  const [query, setQuery] = React.useState('');
  const [states, setStates] = React.useState<Record<string, { state: string; overall: ReportStatus | null }>>({});
  const [record, setRecord] = React.useState<MonthlyReport | null>(null);
  const [previous, setPrevious] = React.useState<MonthlyReport | null>(null);
  const [recordKey, setRecordKey] = React.useState('');
  const [publishedPeriods, setPublishedPeriods] = React.useState<string[]>([]);
  const [loadedKey, setLoadedKey] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [editing, setEditing] = React.useState(false);
  const [confirm, setConfirm] = React.useState<null | 'publish' | 'unpublish'>(null);

  const statusOf = (p: Project) => masterCodes.find((c) => c.codeType === 'project_status' && c.codeValue === p.status);
  const isRunning = (p: Project) => {
    const label = statusOf(p)?.label || '';
    return !isHyperCareStatus(p.status, label) && !isClosedStatus(p.status, label);
  };
  const q = query.trim().toLowerCase();
  const list = [...projects]
    .filter(isRunning)
    .filter((p) => !q || `${p.code} ${p.name} ${p.client} ${p.customerAbbreviation}`.toLowerCase().includes(q))
    .sort(compareProjectCode);
  const selected = projects.find((p) => p.id === projectId) || null;
  const risks = risksData.useList(selected?.id ?? '').data ?? NO_RISKS;
  const issues = issuesData.useList(selected?.id ?? '').data ?? NO_ISSUES;
  const milestones = msData.useList(selected?.id ?? '').data ?? NO_MILESTONES;
  const tasks = tasksData.useList(selected?.id ?? '').data ?? NO_TASKS;
  const efforts = effortsData.useList(selected?.id ?? '').data ?? NO_EFFORTS;
  const progressSnapshots = snapshotsData.useList(selected?.id ?? '').data ?? NO_SNAPSHOTS;
  const changeRequests = crData.useList(selected?.id ?? '').data ?? NO_CRS;

  // Report state of every project for the month (list badges).
  const loadStates = React.useCallback(async () => {
    try {
      const rows = await monthlyReportApi.listForPeriod(period);
      setStates(Object.fromEntries(rows.map((r) => [r.projectId, { state: r.state, overall: r.overallStatus }])));
    } catch { setStates({}); }
  }, [period]);
  React.useEffect(() => { void loadStates(); }, [loadStates]);

  // No project chosen: the portfolio overview (methodology board + overall plan) shows instead of a report.
  const running = [...projects].filter(isRunning).sort(compareProjectCode);
  const openProject = (p: Project) => navigate(withMonth(`/one-page/${encodeURIComponent(p.id)}`));

  // Project data for the live report (the store holds one active project at a time).
  React.useEffect(() => {
    if (!selected) return;
    let alive = true;
    const store = useStore.getState();
    if (store.activeProject?.id !== selected.id) store.setActiveProject(selected);
    const s = useStore.getState();
    void Promise.allSettled([
      tasksData.fetch(selected.id), msData.fetch(selected.id), effortsData.fetch(selected.id),
      crData.fetch(selected.id), issuesData.fetch(selected.id), risksData.fetch(selected.id),
      snapshotsData.fetch(selected.id),
    ]).then(() => { if (alive) setLoadedKey(selected.id); });
    return () => { alive = false; };
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // The month's report row, last month's (for comparisons) and the published months.
  const key = selected ? `${selected.id}|${period}` : '';
  React.useEffect(() => {
    if (!selected) return;
    let alive = true;
    void Promise.all([
      monthlyReportApi.get(selected.id, period),
      monthlyReportApi.get(selected.id, shiftPeriod(period, -1)),
      monthlyReportApi.publishedPeriods(selected.id),
    ]).then(([cur, prev, periods]) => {
      if (!alive) return;
      setRecord(cur); setPrevious(prev); setPublishedPeriods(periods); setRecordKey(`${selected.id}|${period}`);
    }).catch((error) => {
      if (!alive) return;
      const message = error instanceof Error ? error.message : 'Unable to load the monthly report';
      // Until the monthly_reports migration is run, show the live report without an error popup.
      if (!/monthly_reports|schema cache/i.test(message)) toast.error(message);
      setRecord(null); setPrevious(null); setRecordKey(`${selected.id}|${period}`);
    });
    return () => { alive = false; };
  }, [selected?.id, period]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => () => { useStore.getState().setActiveProject(null); }, []);

  const recordReady = recordKey === key;
  const frozen = recordReady && record?.state === 'published' && record.snapshot && (record.snapshot as MonthlyReportData).version === REPORT_DATA_VERSION
    ? record.snapshot as MonthlyReportData : null;
  const previousData = recordReady && previous?.state === 'published' ? (previous.snapshot as MonthlyReportData | null) : null;
  const ready = !!selected && recordReady && activeProject?.id === selected.id && loadedKey === selected.id;
  const live = React.useMemo(() => {
    if (!selected || !ready) return null;
    return buildMonthlyReport({
      project: selected, projectStatusLabel: statusOf(selected)?.label || selected.status, period,
      tasks: tasks.filter((t) => t.projectId === selected.id),
      milestones: milestones.filter((m) => m.projectId === selected.id),
      issues: issues.filter((i) => i.projectId === selected.id),
      risks: risks.filter((r) => r.projectId === selected.id),
      efforts: efforts.filter((e) => e.projectId === selected.id),
      changeRequests: changeRequests.filter((c) => c.projectId === selected.id),
      progressSnapshots: progressSnapshots.filter((p) => p.projectId === selected.id),
      previous: previousData,
    });
  }, [selected, ready, period, tasks, milestones, issues, risks, efforts, changeRequests, progressSnapshots, previousData, masterCodes]); // eslint-disable-line react-hooks/exhaustive-deps
  // Overall Project Timeline + Progress Overview (External report engine) and methodology stages with their checklist.
  const [extras, setExtras] = React.useState<{ key: string; value: Partial<MonthlyReportData> }>({ key: '', value: {} });
  const extrasKey = live ? `${selected?.id}|${live.asOf}|${tasks.length}|${milestones.length}` : '';
  React.useEffect(() => {
    if (!live || !selected || frozen) return;
    let alive = true;
    const mine = <T extends { projectId: string }>(xs: T[]) => xs.filter((x) => x.projectId === selected.id);
    void Promise.allSettled([
      timelineExtras({ project: selected, tasks: mine(tasks), milestones: mine(milestones), issues: mine(issues), risks: mine(risks), members: [], snapshots: mine(progressSnapshots) }, live.asOf),
      stageExtras(selected.id),
    ]).then((rs) => {
      if (!alive) return;
      setExtras({ key: extrasKey, value: Object.assign({}, ...rs.map((r) => (r.status === 'fulfilled' ? r.value : {}))) });
    });
    return () => { alive = false; };
  }, [extrasKey, !!frozen]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveFull = React.useMemo(() => (live ? { ...live, ...(extras.key === extrasKey ? extras.value : {}) } : null), [live, extras, extrasKey]);
  const data = frozen || (recordReady ? liveFull : null);

  const afterChange = (saved: MonthlyReport) => {
    setRecord(saved);
    void loadStates();
    if (selected) void monthlyReportApi.publishedPeriods(selected.id).then(setPublishedPeriods).catch(() => undefined);
  };

  const reportError = (error: unknown, fallback: string) => {
    const message = error instanceof Error ? error.message : fallback;
    toast.error(/_check|violates check/i.test(message) ? 'Run the migration 2026-12-08-reports-alignment.sql to save the new statuses.' : message);
  };

  const saveDraft = async (draft: ReportDraft) => {
    if (!selected) return;
    setBusy(true);
    try {
      afterChange(await monthlyReportApi.saveDraft(selected.id, period, draft));
      toast.success('Draft saved');
      setEditing(false);
    } catch (error) {
      reportError(error, 'Unable to save the draft');
    } finally { setBusy(false); }
  };

  const publish = async (draft: ReportDraft) => {
    if (!selected || !live || !liveFull) return;
    setBusy(true);
    try {
      // Store the statuses as shown, so the frozen report and the list badge agree.
      const pick = (v: ReportStatus | null, s: ReportStatus) => v ?? s;
      const patch: Partial<ReportDraft> = {
        ...draft,
        overallStatus: pick(draft.overallStatus, live.suggested.overall),
        scheduleStatus: pick(draft.scheduleStatus, live.suggested.schedule),
        budgetStatus: pick(draft.budgetStatus, live.suggested.budget),
        scopeStatus: pick(draft.scopeStatus, live.suggested.scope),
        paymentStatus: pick(draft.paymentStatus, live.suggested.payment),
      };
      afterChange(await monthlyReportApi.publish(selected.id, period, patch, liveFull as MonthlyReportData, user?.id || null));
      toast.success(`${periodLabel(period)} report published`);
      setEditing(false);
    } catch (error) {
      reportError(error, 'Unable to publish');
    } finally { setBusy(false); setConfirm(null); }
  };

  const unpublish = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      afterChange(await monthlyReportApi.unpublish(selected.id, period));
      toast.success('Back to draft');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to unpublish');
    } finally { setBusy(false); setConfirm(null); }
  };

  // Presenting: the list can be hidden on a report and on the overview (its board and plan open the projects).
  const [listHidden, setListHidden] = useProjectListHidden();
  const hideList = listHidden && !narrow;
  const showList = (!narrow || !projectId) && !hideList;
  const showReport = !narrow || !!projectId;
  const stateCounts = list.reduce((acc, p) => {
    const st = states[p.id]?.state;
    acc[st === 'published' ? 'published' : st === 'draft' ? 'draft' : 'none'] += 1;
    return acc;
  }, { published: 0, draft: 0, none: 0 });

  const monthButton = (dir: -1 | 1) => {
    const blocked = dir > 0 && period >= thisMonth; // no reports for future months
    return (
      <button type="button" aria-label={dir < 0 ? 'Previous month' : 'Next month'} disabled={blocked} onClick={() => setPeriod(shiftPeriod(period, dir))}
        className="w-7 h-7 border-0 bg-transparent grid place-items-center" style={{ color: blocked ? C.border2 : C.text2, cursor: blocked ? 'default' : 'pointer' }}>
        {dir < 0 ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
      </button>
    );
  };

  const listPane = (
    <aside aria-label="Projects" className="shrink-0 flex flex-col min-h-0 bg-white" style={{ width: narrow ? '100%' : 300, borderRight: narrow ? 0 : `1px solid ${C.border}` }}>
      <div className="p-4 border-b border-b-line flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="m-0 text-[20px] font-extrabold text-ink">One Page</h2>
          {!narrow && <HideProjectListButton onClick={() => setListHidden(true)} />}
        </div>
        <div className="flex items-center justify-between h-[34px] py-0 px-1 border border-line rounded-lg">
          {monthButton(-1)}
          <span className="text-[13px] font-semibold text-ink">{periodLabel(period)}</span>
          {monthButton(1)}
        </div>
        <label className="flex items-center gap-2 h-[34px] py-0 px-2.5 rounded-lg border border-line bg-page">
          <Search size={14} color={C.text3} aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search projects" aria-label="Search projects"
            className="flex-1 border-0 outline-none bg-transparent text-[13px] font-sans text-ink" />
        </label>
        <div className="flex gap-2 flex-wrap text-[11px] text-ink-2">
          <span>{list.length} projects</span>
          <span className="text-[#047857]">{stateCounts.published} published</span>
          <span className="text-[#B45309]">{stateCounts.draft} draft</span>
          <span>{stateCounts.none} not started</span>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto p-2">
        {/* Portfolio overview (home of One Page) */}
        <Link to={withMonth('/one-page')} aria-current={!projectId ? 'page' : undefined}
          style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, textDecoration: 'none', marginBottom: 6, background: !projectId ? C.primaryBg : C.bg, border: `1px solid ${!projectId ? C.primary : C.border}` }}>
          <Home size={16} color={C.primary} />
          <span className="text-[13px] font-bold text-brand">All projects overview</span>
        </Link>
        {list.length === 0 && <div className="p-3 text-[13px] text-ink-2">No running projects found.</div>}
        {list.map((p) => {
          const active = p.id === projectId;
          const st = states[p.id];
          const overall = st?.overall ? STATUS_LOOK[st.overall] : null;
          return (
            <Link key={p.id} to={withMonth(`/one-page/${encodeURIComponent(p.id)}`)} aria-current={active ? 'page' : undefined}
              style={{ display: 'flex', gap: 10, padding: 10, borderRadius: 10, textDecoration: 'none', marginBottom: 2, background: active ? C.primaryBg : 'transparent' }}>
              <span className="w-1 rounded-sm shrink-0" style={{ background: p.color || C.primary }} />
              <span className="flex-1 min-w-0">
                <span className="block text-[13px] font-semibold" style={{ color: active ? C.primary : C.text }}>
                  {p.code || '—'}{p.customerAbbreviation ? ` (${p.customerAbbreviation})` : ''}
                </span>
                <span className="block text-[11px] text-ink-2 whitespace-nowrap overflow-hidden text-ellipsis">{p.name}</span>
                <span className="flex items-center gap-1.5 mt-1">
                  {overall && st?.state === 'published' && (
                    <span className="text-[11px] font-semibold py-0 px-2 rounded-full" style={{ background: overall.bg, color: overall.fg }}>{overall.label}</span>
                  )}
                  <span className="text-[11px]" style={{ color: st?.state === 'published' ? '#047857' : st?.state === 'draft' ? '#B45309' : C.text3 }}>
                    {st?.state === 'published' ? 'Published' : st?.state === 'draft' ? 'Draft' : 'Not started'}
                  </span>
                </span>
              </span>
            </Link>
          );
        })}
      </nav>
    </aside>
  );

  let report: React.ReactNode;
  if (!projectId) {
    report = <OnePageOverview projects={running} onOpen={openProject} />;
  } else if (!selected) {
    report = <div className="p-8 text-[13px] text-ink-2">Project not found or no access.</div>;
  } else if (!data) {
    report = <div className="p-8 text-[13px] text-ink-2">Loading…</div>;
  } else {
    report = (
      <>
      <MonthlyReportView
        data={data}
        record={record}
        showAmounts={showAmounts}
        canEdit={canEdit}
        busy={busy}
        publishedPeriods={publishedPeriods}
        onEdit={() => setEditing(true)}
        onPublish={() => (record?.summary?.trim() ? setConfirm('publish') : setEditing(true))}
        onUnpublish={() => setConfirm('unpublish')}
        onOpenPeriod={setPeriod}
        scope={selected}
      />
      </>
    );
  }

  return (
    <div className="flex h-full min-h-0 bg-page font-sans">
      {showList && listPane}
      {showReport && (
        <section aria-label="Monthly report" className="flex-1 min-w-0 overflow-y-auto">
          {/* Home: back to the portfolio overview; and the project list when it is hidden */}
          {!narrow && (projectId || hideList) && (
            <div className="flex items-center gap-2 pt-3 px-6 pb-0">
              {projectId && (
                <Link to={withMonth('/one-page')} title="All projects overview" aria-label="Home: all projects overview"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 12px', borderRadius: 8, border: `1px solid ${C.border}`, background: C.white, color: C.primary, fontSize: 12, fontWeight: 600, textDecoration: 'none' }}>
                  <Home size={15} /> Home
                </Link>
              )}
              {hideList && <ShowProjectListButton onClick={() => setListHidden(false)} />}
            </div>
          )}
          {narrow && (
            <div className="pt-3 px-4 pb-0">
              <Link to={withMonth('/one-page')} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, color: C.primary, fontWeight: 600, textDecoration: 'none' }}>
                <ChevronLeft size={16} /> All projects
              </Link>
            </div>
          )}
          {report}
        </section>
      )}

      {editing && live && (
        <MonthlyReportEditor
          data={live}
          record={record}
          previousSummary={previous?.summary || ''}
          busy={busy}
          onClose={() => setEditing(false)}
          onSave={(d) => { void saveDraft(d); }}
          onPublish={(d) => { void publish(d); }}
        />
      )}
      {confirm === 'publish' && live && (
        <ConfirmBox
          title={`Publish ${periodLabel(period)}`}
          message={`The report's numbers, lists and text will be frozen as they are now. Overall status: ${STATUS_LOOK[effectiveStatus(record, live, 'overall')].label}.`}
          confirmLabel="Publish"
          busy={busy}
          onConfirm={() => { void publish(draftFrom(record)); }}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === 'unpublish' && (
        <ConfirmBox
          title={`Unpublish ${periodLabel(period)}`}
          message="The report goes back to draft and shows live numbers again. The summary, decisions and statuses are kept."
          confirmLabel="Unpublish"
          busy={busy}
          onConfirm={() => { void unpublish(); }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
