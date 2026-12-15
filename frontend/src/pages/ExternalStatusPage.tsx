import { issues as issuesData, milestones as msData, progressSnapshots as snapshotsData, risks as risksData, tasks as tasksData } from '../queries/projectData';
import type { Issue, Milestone, ProjectProgressSnapshot, Risk, Task } from '../types';
const NO_SNAPSHOTS: ProjectProgressSnapshot[] = [];
const NO_MILESTONES: Milestone[] = [];
const NO_TASKS: Task[] = [];
const NO_RISKS: Risk[] = [];
const NO_ISSUES: Issue[] = [];
import { cx } from '../utils/cx';
import React from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { ChevronLeft, ChevronRight, FileDown, Pencil, Presentation, Search, Send, Sparkles } from 'lucide-react';
import { useStore } from '../store';
import { useProjects } from '../queries/projects';
import { useAuth } from '../contexts/AuthContext';
import { Btn, C } from '../components/Common';
import { FormModal, input, tw } from '../components/Admin/AdminUi';
import { memberApi } from '../services/api';
import { currentPhase, methodologyApi } from '../services/methodology';
import { statusReportApi, type StatusReport, type StatusReportPatch } from '../services/statusReports';
import { isClosedStatus, isHyperCareStatus } from '../utils/projectHealth';
import {
  PERIOD_RE, computeModel, downloadExternalPptx, loadEngine, periodLabel, periodOf, reportDateOf, shiftPeriod, suggestText, type SuggestedText,
} from '../utils/externalStatus';
import type { Member, Project } from '../types';
import { useProjectAccess } from '../services/access';
import { HideProjectListButton, ShowProjectListButton, useProjectListHidden } from '../components/Common/ProjectListToggle';
import { compareProjectCode } from '../utils';
import { fetchMethodology, useMasterCodes } from '../queries';

const F = 'Poppins, sans-serif';
const PAGE_W = 1123;

/**
 * /external-status/:projectId?period=YYYY-MM-1|2 — External Status Report for the customer, every half-month.
 * Same layout as the company sample (Implementation Hub): summary, items for steering, 5-week look-ahead,
 * timeline and key milestones; PDF and editable PowerPoint.
 */
export default function ExternalStatusPage() {
  const { projectId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const access = useProjectAccess(projectId);
  const canEdit = !!access?.canManage;
  const current = periodOf(new Date());
  const pParam = params.get('period') || '';
  const period = PERIOD_RE.test(pParam) && pParam <= current ? pParam : current;
  const setPeriod = (p: string) => setParams((x) => { const n = new URLSearchParams(x); n.set('period', p); return n; }, { replace: true });

  const projects = useProjects();
  const masterCodes = useMasterCodes();

  const [query, setQuery] = React.useState('');
  const [states, setStates] = React.useState<Record<string, StatusReport>>({});
  const [record, setRecord] = React.useState<StatusReport | null>(null);
  const [log, setLog] = React.useState<StatusReport[]>([]);
  const [members, setMembers] = React.useState<Member[]>([]);
  const [phaseName, setPhaseName] = React.useState('');
  const [loadedKey, setLoadedKey] = React.useState('');
  const [engineReady, setEngineReady] = React.useState(false);
  const [editing, setEditing] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [noTable, setNoTable] = React.useState(false);
  const frameRef = React.useRef<HTMLIFrameElement>(null);
  const boxRef = React.useRef<HTMLDivElement>(null);
  const [frameH, setFrameH] = React.useState(800);
  // Presenting: hide the project list (kept while a project is open; the "pick a project" screen always shows it).
  const [listHidden, setListHidden] = useProjectListHidden();

  const labelOf = (p: Project) => masterCodes.find((c) => c.codeType === 'project_status' && c.codeValue === p.status)?.label || '';
  const q = query.trim().toLowerCase();
  // Finished projects (Hyper Care or closed) are not reported to the customer any more
  const list = projects.filter((p) => !isClosedStatus(p.status, labelOf(p)) && !isHyperCareStatus(p.status, labelOf(p)))
    .filter((p) => !q || `${p.code} ${p.name} ${p.client} ${p.customerAbbreviation}`.toLowerCase().includes(q))
    .sort(compareProjectCode);
  const selected = projects.find((p) => p.id === projectId) || null;
  const risks = risksData.useList(selected?.id ?? '').data ?? NO_RISKS;
  const issues = issuesData.useList(selected?.id ?? '').data ?? NO_ISSUES;
  const milestones = msData.useList(selected?.id ?? '').data ?? NO_MILESTONES;
  const tasks = tasksData.useList(selected?.id ?? '').data ?? NO_TASKS;
  const snapshots = snapshotsData.useList(selected?.id ?? '').data ?? NO_SNAPSHOTS;

  React.useEffect(() => { void loadEngine().then(() => setEngineReady(true)).catch((e) => toast.error(e instanceof Error ? e.message : 'Could not load the report engine')); }, []);
  React.useEffect(() => {
    if (!projectId && list.length && window.innerWidth >= 900) navigate(`/external-status/${encodeURIComponent(list[0].id)}?period=${period}`, { replace: true });
  }, [projectId, list.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadStates = React.useCallback(async () => {
    try { setStates(Object.fromEntries((await statusReportApi.listForPeriod(period)).map((r) => [r.projectId, r]))); setNoTable(false); }
    catch (e) { setStates({}); if (/status_reports|schema cache/i.test(e instanceof Error ? e.message : '')) setNoTable(true); }
  }, [period]);
  React.useEffect(() => { void loadStates(); }, [loadStates]);

  // Project data
  React.useEffect(() => {
    if (!selected) return;
    let alive = true;
    const s = useStore.getState();
    if (s.activeProject?.id !== selected.id) s.setActiveProject(selected);
    void Promise.allSettled([
      tasksData.fetch(selected.id), msData.fetch(selected.id), issuesData.fetch(selected.id), risksData.fetch(selected.id), snapshotsData.fetch(selected.id),
      memberApi.getByProject(selected.id).then((r) => { if (alive) setMembers(r.data); }),
      Promise.all([fetchMethodology(), methodologyApi.projectState(selected.id)]).then(([m, st]) => {
        if (alive) setPhaseName(currentPhase(m.phases.filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder), st.gates)?.name || labelOf(selected));
      }).catch(() => { if (alive) setPhaseName(labelOf(selected)); }),
      statusReportApi.sentLog(selected.id).then((r) => { if (alive) setLog(r); }).catch(() => undefined),
    ]).then(() => { if (alive) setLoadedKey(selected.id); });
    return () => { alive = false; };
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => () => { useStore.getState().setActiveProject(null); }, []);

  React.useEffect(() => {
    if (!selected) return;
    let alive = true;
    statusReportApi.get(selected.id, period).then((r) => { if (alive) setRecord(r); }).catch(() => { if (alive) setRecord(null); });
    return () => { alive = false; };
  }, [selected?.id, period]);

  const ready = !!selected && engineReady && loadedKey === selected.id;
  const rdDate = reportDateOf(period, record);
  // Once sent, the report shows the numbers as they were sent (frozen); otherwise live numbers.
  const frozen = !!record?.sentAt && !!record?.snapshot;
  const liveModel = React.useMemo(() => {
    if (!ready || !selected || !window.PSR) return null;
    const mine = <T extends { projectId: string }>(xs: T[]) => xs.filter((x) => x.projectId === selected.id);
    return computeModel(window.PSR, { project: selected, period, record, tasks: mine(tasks), milestones: mine(milestones), issues: mine(issues), risks: mine(risks), members, phaseName, snapshots: mine(snapshots) });
  }, [ready, selected, period, record, tasks, milestones, issues, risks, members, phaseName, snapshots]);
  const model = (frozen ? record!.snapshot : liveModel) as typeof liveModel;
  // Draft text for the Edit form (empty fields start from it; "Auto suggestion" rewrites one field)
  const suggestion = React.useMemo(() => {
    if (!ready || !selected || !window.PSR) return null;
    const mine = <T extends { projectId: string }>(xs: T[]) => xs.filter((x) => x.projectId === selected.id);
    try { return suggestText(window.PSR, { project: selected, period, record, tasks: mine(tasks), milestones: mine(milestones), issues: mine(issues), risks: mine(risks), members, phaseName, snapshots: mine(snapshots) }); }
    catch { return null; }
  }, [ready, selected, period, record, tasks, milestones, issues, risks, members, phaseName, snapshots]);
  const html = React.useMemo(() => (model && window.PSR ? window.PSR.fullDocument(model, 'external') : ''), [model]);

  // Fit the report to the available width, like One Page: fonts and charts keep their size.
  //  - wide enough for a 1123px page: the pages stretch to the full width (zoom 1, original font size)
  //  - narrower: the fixed-width pages are scaled down so nothing gets squeezed
  // Screen only: print / PDF / PowerPoint keep the A4 pages as designed.
  const fit = React.useCallback(() => {
    const f = frameRef.current; const box = boxRef.current;
    const doc = f?.contentDocument;
    if (!f || !box || !doc?.body) return;
    if (!doc.getElementById('hmc-fluid')) {
      const st = doc.createElement('style');
      st.id = 'hmc-fluid';
      // Screen only. Page titles and the big KPI numbers at One Page's sizes (20px / 24px instead of 24px / 28px).
      // Charts drawn to scale (the S-curve, width="100%") stay at their designed width, so their labels do not grow.
      // Pages are as tall as their content on screen (no A4 min-height: a short page like the milestone tracker
      // would otherwise leave a large empty area).
      st.textContent = '@media screen{.page{min-height:0}body.hmc-fluid .page{width:auto;max-width:none;margin-left:16px;margin-right:16px}'
        + 'body.hmc-fluid .page svg[width="100%"]{max-width:1040px;margin-left:auto;margin-right:auto}'
        + '.rh h1{font-size:20px}.big{font-size:24px}}';
      doc.head.appendChild(st);
    }
    const avail = box.clientWidth - 8;
    const fluid = avail >= PAGE_W + 40;
    doc.body.classList.toggle('hmc-fluid', fluid);
    (doc.body.style as CSSStyleDeclaration & { zoom: string }).zoom = fluid ? '1' : String(Math.max(0.35, avail / (PAGE_W + 40)));
    // Height of the content itself: collapse the frame first, otherwise the document is never shorter than the frame
    // (it would only ever grow, leaving empty space after the last page).
    f.style.height = '0px';
    const h = Math.ceil(doc.documentElement.scrollHeight) + 8;
    f.style.height = `${h}px`;
    setFrameH(h);
  }, []);
  // Refit whenever the report area changes width: window resize, the app menu collapsed / expanded,
  // the project list hidden / shown.
  React.useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', fit);
      return () => window.removeEventListener('resize', fit);
    }
    let raf = 0;
    let lastW = -1;
    // Width only: the frame's own height change must not trigger another fit.
    const ro = new ResizeObserver(() => {
      if (box.clientWidth === lastW) return;
      lastW = box.clientWidth;
      cancelAnimationFrame(raf); raf = requestAnimationFrame(fit);
    });
    ro.observe(box);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [fit, selected?.id, !!html]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (patch: StatusReportPatch, ok: string) => {
    if (!selected) return false;
    setBusy(true);
    try {
      const r = await statusReportApi.save(selected.id, period, patch);
      setRecord(r); void loadStates();
      if (patch.sentAt !== undefined) setLog(await statusReportApi.sentLog(selected.id));
      toast.success(ok);
      return true;
    } catch (e) {
      const m = e instanceof Error ? e.message : 'Could not save';
      toast.error(/project_summary|snapshot/i.test(m) ? 'Run the migration 2026-12-08-reports-alignment.sql first.'
        : /status_reports|schema cache/i.test(m) ? 'Run the migration 2026-12-06-external-status.sql first.' : m);
      return false;
    } finally { setBusy(false); }
  };

  const printPdf = () => {
    const w = frameRef.current?.contentWindow;
    if (!w) return;
    const body = frameRef.current!.contentDocument!.body.style as CSSStyleDeclaration & { zoom: string };
    const z = body.zoom; body.zoom = '1';
    w.focus(); w.print();
    body.zoom = z;
  };
  const pptx = async () => {
    if (!model) return;
    setBusy(true);
    try { await downloadExternalPptx(model); toast.success('PowerPoint downloaded'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not create the PowerPoint'); }
    finally { setBusy(false); }
  };

  const monthBtn = (dir: -1 | 1) => {
    const blocked = dir > 0 && period >= current;
    return (
      <button type="button" aria-label={dir < 0 ? 'Previous half-month' : 'Next half-month'} disabled={blocked} onClick={() => setPeriod(shiftPeriod(period, dir))}
        className="w-7 h-7 border-0 bg-transparent grid place-items-center" style={{ color: blocked ? C.border2 : C.text2, cursor: blocked ? 'default' : 'pointer' }}>
        {dir < 0 ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
      </button>
    );
  };

  return (
    <div className="flex h-full min-h-0 bg-page font-sans">
      {!(listHidden && selected) && <aside aria-label="Projects" className="w-[290px] shrink-0 flex flex-col min-h-0 bg-white border-r border-r-line">
        <div className="p-4 border-b border-b-line flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="m-0 text-[20px] font-extrabold text-ink">External Status</h2>
            {selected && <HideProjectListButton onClick={() => setListHidden(true)} />}
          </div>
          <div className="text-[11px] text-ink-2 -mt-1.5">For the customer · every half-month</div>
          <div className="flex items-center justify-between h-[34px] py-0 px-1 border border-line rounded-lg">
            {monthBtn(-1)}<span className="text-[13px] font-semibold text-ink">{periodLabel(period)}</span>{monthBtn(1)}
          </div>
          <label className="flex items-center gap-2 h-[34px] py-0 px-2.5 rounded-lg border border-line bg-page">
            <Search size={14} color={C.text3} aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search projects" aria-label="Search projects"
              className="flex-1 border-0 outline-none bg-transparent text-[13px] font-sans text-ink" />
          </label>
        </div>
        <nav className="flex-1 overflow-y-auto p-2">
          {list.map((p) => {
            const active = p.id === projectId;
            const st = states[p.id];
            return (
              <Link key={p.id} to={`/external-status/${encodeURIComponent(p.id)}?period=${period}`} aria-current={active ? 'page' : undefined}
                style={{ display: 'flex', gap: 10, padding: 10, borderRadius: 10, textDecoration: 'none', marginBottom: 2, background: active ? C.primaryBg : 'transparent' }}>
                <span className="w-1 rounded-sm shrink-0" style={{ background: p.color || C.primary }} />
                <span className="flex-1 min-w-0">
                  <span className="block text-[13px] font-semibold" style={{ color: active ? C.primary : C.text }}>{p.code || '—'}{p.customerAbbreviation ? ` (${p.customerAbbreviation})` : ''}</span>
                  <span className="block text-[11px] text-ink-2 whitespace-nowrap overflow-hidden text-ellipsis">{p.name}</span>
                  <span className="block text-[11px] mt-0.5" style={{ color: st?.sentAt ? '#047857' : st ? '#B45309' : C.text3 }}>
                    {st?.sentAt ? `Sent ${format(new Date(st.sentAt), 'dd/MM/yyyy')}` : st ? 'Draft' : 'Not started'}
                  </span>
                </span>
              </Link>
            );
          })}
        </nav>
      </aside>}

      <section aria-label="Report" className="flex-1 min-w-0 overflow-y-auto flex flex-col">
        {!selected ? <div className="p-8 text-[13px] text-ink-2">Select a project.</div> : (<>
          <div className="sticky top-0 z-[2] flex items-center gap-2.5 flex-wrap py-3 px-5 bg-white border-b border-b-line">
            {listHidden && <ShowProjectListButton onClick={() => setListHidden(false)} />}
            <div className="flex-[1_1_240px] min-w-0">
              <div className="text-[16px] font-bold text-ink">{selected.code}{selected.customerAbbreviation ? ` (${selected.customerAbbreviation})` : ''} · {periodLabel(period)}</div>
              <div className="text-[11px] text-ink-2">
                Report date {format(rdDate, 'dd/MM/yyyy')} · {frozen && <span className="text-ink-2">Numbers frozen when sent · </span>}{record?.sentAt ? <span className="text-[#047857] font-semibold">Sent {format(new Date(record.sentAt), 'dd/MM/yyyy HH:mm')}{record.sentTo ? ` to ${record.sentTo}` : ''}</span> : <span className="text-[#B45309]">Not sent yet</span>}
              </div>
            </div>
            {canEdit && <Btn small variant="outline" onClick={() => setEditing(true)} disabled={busy || noTable || !!record?.sentAt} title={record?.sentAt ? 'Sent reports are frozen — mark as not sent to edit' : 'Project summary, rationale, accomplishments, next steps'}><Pencil size={13} className="mr-1.5" />Edit report</Btn>}
            <Btn small variant="ghost" onClick={printPdf} disabled={!html || busy} title="Print or save as PDF (A4 landscape, one page per section)"><FileDown size={14} className="mr-1.5" />PDF</Btn>
            <Btn small variant="ghost" onClick={() => void pptx()} disabled={!model || busy} title="Editable PowerPoint"><Presentation size={14} className="mr-1.5" />PowerPoint</Btn>
            {canEdit && <Btn small onClick={() => setSending(true)} disabled={busy || noTable}><Send size={13} className="mr-1.5" />{record?.sentAt ? 'Sent ✓' : 'Mark as sent'}</Btn>}
          </div>
          {noTable && <div className="mt-3 mx-5 mb-0 py-2.5 px-3.5 rounded-[10px] bg-[#FEF2F2] text-[#B91C1C] text-[13px]">Run the migration 2026-12-06-external-status.sql to save the report text and the report log. The preview below works already.</div>}
          {log.length > 0 && (
            <div className="pt-2 px-5 pb-0 text-[11px] text-ink-2 flex gap-1.5 flex-wrap">
              <span className="font-bold">Report log:</span>
              {log.slice(0, 8).map((r) => (
                <button key={r.period} type="button" onClick={() => setPeriod(r.period)} title={r.sentTo ? `To ${r.sentTo}` : undefined}
                  className="border-0 bg-transparent p-0 text-brand font-sans text-[11px] cursor-pointer">
                  {periodLabel(r.period)} (sent {format(new Date(r.sentAt!), 'dd/MM/yyyy')})
                </button>
              ))}
            </div>
          )}
          <div ref={boxRef} className="pt-3 px-5 pb-6 flex-1">
            {!html ? <div className="text-[13px] text-ink-2">Loading…</div> : (
              <iframe ref={frameRef} title="External status report" srcDoc={html} onLoad={fit}
                className="w-full border-0 block rounded-xl" style={{ height: frameH }} />
            )}
          </div>
        </>)}
      </section>

      {editing && selected && (
        <EditReport record={record} period={period} busy={busy} suggestion={suggestion} onClose={() => setEditing(false)}
          onSave={(patch) => void save(patch, 'Saved').then((ok) => { if (ok) setEditing(false); })} />
      )}
      {sending && selected && (
        <SendModal record={record} busy={busy} onClose={() => setSending(false)}
          onSave={(sentTo, unsend) => void save(unsend ? { sentAt: null, sentBy: null, sentTo: '', snapshot: null } : { sentAt: new Date().toISOString(), sentBy: user?.id || null, sentTo, snapshot: liveModel }, unsend ? 'Marked as not sent — numbers are live again' : 'Recorded in the report log · numbers frozen')
            .then((ok) => { if (ok) setSending(false); })} />
      )}
    </div>
  );
}

const area: React.CSSProperties = { ...input, height: 'auto', padding: '8px 12px', lineHeight: 1.5, resize: 'vertical' };

type TextKey = 'projectSummary' | 'rationale' | 'accomplishments' | 'nextSteps';
function EditReport({ record, period, busy, suggestion, onClose, onSave }: { record: StatusReport | null; period: string; busy: boolean; suggestion: SuggestedText | null; onClose: () => void; onSave: (p: StatusReportPatch) => void }) {
  // Saved text wins; a field never saved (empty) starts from the auto text.
  const initial = (k: TextKey) => (record?.[k]?.trim() ? record[k] || '' : suggestion?.[k] || '');
  const [f, setF] = React.useState<StatusReportPatch>({
    reportDate: record?.reportDate || '', overallStatus: '', rationale: initial('rationale'), // overall status follows project health
    accomplishments: initial('accomplishments'), nextSteps: initial('nextSteps'), projectSummary: initial('projectSummary'),
  });
  const [auto, setAuto] = React.useState<Record<TextKey, boolean>>(() => ({
    projectSummary: !record?.projectSummary?.trim() && !!suggestion?.projectSummary, rationale: !record?.rationale?.trim() && !!suggestion?.rationale,
    accomplishments: !record?.accomplishments?.trim() && !!suggestion?.accomplishments, nextSteps: !record?.nextSteps?.trim() && !!suggestion?.nextSteps,
  }));
  const set = (k: keyof StatusReportPatch, v: string) => { setF((x) => ({ ...x, [k]: v })); if (k in auto) setAuto((a) => ({ ...a, [k]: false })); };
  const head = (k: TextKey, label: string) => (
    <span className="flex items-center gap-2">
      <span>{label}</span>
      {auto[k] && <span className="text-[10px] font-bold py-px px-[7px] rounded-full bg-brand-light text-brand">Auto draft</span>}
      <span className="flex-1" />
      <button type="button" disabled={!suggestion || busy} title="Replace this field with text written from the project's numbers"
        onClick={(e) => { e.preventDefault(); if (!suggestion) return; setF((x) => ({ ...x, [k]: suggestion[k] })); setAuto((a) => ({ ...a, [k]: true })); }}
        className="inline-flex items-center gap-1 border-0 bg-transparent p-0 font-sans text-[11px] font-semibold" style={{ color: suggestion ? C.primary : C.text3, cursor: suggestion ? 'pointer' : 'default' }}>
        <Sparkles size={12} />Auto suggestion
      </button>
    </span>
  );
  return (
    <FormModal title={`External Status · ${periodLabel(period)}`} subtitle="Text the customer sees; numbers come from the project" onClose={onClose} busy={busy} width={720}
      footer={<><span className="ml-auto" /><Btn variant="ghost" onClick={onClose} disabled={busy}>Cancel</Btn>
        <Btn onClick={() => onSave({ ...f, reportDate: f.reportDate || null })} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn></>}>
      <div className="grid grid-cols-[1fr_1fr] gap-3">
        <label className={tw.fieldLabel}>Report date<input type="date" value={f.reportDate || ''} onChange={(e) => set('reportDate', e.target.value)} className={tw.input} />
          <span className={tw.hint}>Empty = end of the half-month (today while it runs).</span></label>
        <div className={tw.fieldLabel}>Overall status
          <div className={cx(tw.input, '!flex !items-center !bg-[#F8FAFC] !text-ink-2')}>From project health</div>
          <span className={tw.hint}>Same status as the Project page and One Page.</span></div>
      </div>
      <label className={tw.fieldLabel}>{head('projectSummary', 'Project summary')}<textarea rows={9} value={f.projectSummary || ''} onChange={(e) => set('projectSummary', e.target.value)} style={area}
          placeholder={'Part 1 · Executive summary (3–5 sentences): status, progress vs plan, key achievements, current work, dependencies/risks, next focus\n\nPart 2 · Key highlights & attention required, one per line:\nAchieved: …\nIn progress: …\nAttention required: …'} />
        <span className={tw.hint}>Paragraph = Executive summary. Lines starting with "Achieved:", "In progress:", "Attention required:" (or "- ") = Key highlights &amp; attention required (up to 3 on the slide).</span></label>
      <label className={tw.fieldLabel}>{head('rationale', 'Assessment rationale')}<textarea rows={3} value={f.rationale || ''} onChange={(e) => set('rationale', e.target.value)} style={area} placeholder="2–3 lines: the overall picture and why the status is what it is" /></label>
      <div className="grid grid-cols-[1fr_1fr] gap-3">
        <label className={tw.fieldLabel}>{head('accomplishments', 'Key accomplishments')}<textarea rows={6} value={f.accomplishments || ''} onChange={(e) => set('accomplishments', e.target.value)} style={area} placeholder="One per line" />
          <span className={tw.hint}>Auto = tasks finished in this half-month.</span></label>
        <label className={tw.fieldLabel}>{head('nextSteps', 'Next steps')}<textarea rows={6} value={f.nextSteps || ''} onChange={(e) => set('nextSteps', e.target.value)} style={area} placeholder="One per line" />
          <span className={tw.hint}>Auto = tasks due in the next half-month.</span></label>
      </div>
      <div className={tw.hint}>Issues and risks come from the Issues and Risks tabs (mark them Internal to keep them off this report; set Steering to Decision or Acknowledge for "Items for Steering"). Key milestones come from the Milestones tab.</div>
    </FormModal>
  );
}

function SendModal({ record, busy, onClose, onSave }: { record: StatusReport | null; busy: boolean; onClose: () => void; onSave: (sentTo: string, unsend?: boolean) => void }) {
  const [to, setTo] = React.useState(record?.sentTo || '');
  return (
    <FormModal title="Report log" subtitle="Record that this report was sent to the customer" onClose={onClose} busy={busy} width={480}
      footer={<>{record?.sentAt && <Btn variant="ghost" onClick={() => onSave('', true)} disabled={busy}>Mark as not sent</Btn>}
        <span className="ml-auto" /><Btn variant="ghost" onClick={onClose} disabled={busy}>Cancel</Btn>
        <Btn onClick={() => onSave(to.trim())} disabled={busy}>{busy ? 'Saving…' : 'Mark as sent'}</Btn></>}>
      <label className={tw.fieldLabel}>Sent to<input value={to} onChange={(e) => setTo(e.target.value)} className={tw.input} placeholder="e.g. Khun Wanida (Payroll Supervisor)" /></label>
      <div className={tw.hint}>The date and your name are recorded. Download the PDF or PowerPoint above to attach to the e-mail.</div>
    </FormModal>
  );
}
