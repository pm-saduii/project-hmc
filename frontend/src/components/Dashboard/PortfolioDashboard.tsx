import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { addDays, format, isValid, parseISO } from 'date-fns';
import { AlertTriangle, CalendarClock, CircleDollarSign, FolderKanban, ListChecks, ShieldAlert, TrendingDown, Bug } from 'lucide-react';
import { useStore } from '../../store';
import { milestones as msData, tasks as tasksData } from '../../queries/projectData';

const NO_MILESTONES: Milestone[] = [];
const NO_TASKS: Task[] = [];
import { useAuth } from '../../contexts/AuthContext';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import { issueApi, memberApi, riskApi } from '../../services/api';
import { C, ProgressBar } from '../Common';
import { compareProjectCode, fmtDate, fmtMoney } from '../../utils';
import { HEALTH_LOOK, healthLevel, isClosedStatus, isHyperCareStatus, projectHealth, type ProjectHealth } from '../../utils/projectHealth';
import { isMyTask, myIdentityNames } from '../../utils/myTasks';
import { projectPath } from '../../utils/projectRoutes';
import type { Issue, Member, Milestone, Project, Risk, Task } from '../../types';
import { useMasterCodes, useTeams } from '../../queries';

const F = 'Poppins, sans-serif';

const toDate = (value?: string) => {
  if (!value) return null;
  const d = parseISO(value);
  return isValid(d) ? d : null;
};
const isDone = (t: Task) => t.status === 'Done' || Number(t.percentComplete) >= 100;

interface ProjectRow {
  project: Project;
  health: ProjectHealth;
  overdueTasks: number;
  openIssues: number;
  blockedIssues: number;
  highRisks: number;
  overdueMilestones: number;
  unpaidMilestones: number;
  finished: boolean;
}


/**
 * Home page: what needs attention today and how the portfolio is doing.
 * Each section follows the user's screen permissions: issues, risks and milestones only when
 * those screens are visible, money only when amounts are not masked for the role.
 */
export default function PortfolioDashboard({ isMobile }: { isMobile: boolean }) {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const role = profile?.role || 'member';
  const permissions = useRolePermissions();
  const showTasks = permissions.isTabVisible('tasks');
  const showIssues = permissions.isTabVisible('issues');
  const showRisks = permissions.isTabVisible('risks');
  const showMs = permissions.isTabVisible('ms');
  const canSeeBilling = showMs && permissions.getMaskedAmount(1) !== 0;
  // Team filter (Super Admin and Sponsors see every team; others usually one)
  const [teamId, setTeamId] = React.useState('');
  const teams = useTeams().data ?? null;
  const allProjects = useStore((s) => s.projects);
  const projects = React.useMemo(() => (teamId ? allProjects.filter((p) => p.teamId === teamId) : allProjects), [allProjects, teamId]);
  const inTeam = React.useMemo(() => new Set(projects.map((p) => p.id)), [projects]);
  const allTasks = tasksData.useAll().data ?? NO_TASKS;
  const allMilestones = msData.useAll().data ?? NO_MILESTONES;
  const tasks = React.useMemo(() => allTasks.filter((t) => inTeam.has(t.projectId)), [allTasks, inTeam]);
  const milestones = React.useMemo(() => allMilestones.filter((m) => inTeam.has(m.projectId)), [allMilestones, inTeam]);
  const teamsInUse = (teams?.teams || []).filter((t) => allProjects.some((p) => p.teamId === t.id));
  const masterCodes = useMasterCodes();
  const [allIssues, setIssues] = React.useState<Issue[]>([]);
  const [allRisks, setRisks] = React.useState<Risk[]>([]);
  const [allMembers, setMembers] = React.useState<Member[]>([]);
  const issues = React.useMemo(() => allIssues.filter((x) => inTeam.has(x.projectId)), [allIssues, inTeam]);
  const risks = React.useMemo(() => allRisks.filter((x) => inTeam.has(x.projectId)), [allRisks, inTeam]);
  const members = React.useMemo(() => allMembers.filter((x) => inTeam.has(x.projectId)), [allMembers, inTeam]);

  // Cross-project lists the store does not hold; RLS limits them to the user's projects.
  React.useEffect(() => {
    let alive = true;
    const safe = <T,>(p: Promise<{ data: T[] }>) => p.then((r) => r.data).catch(() => [] as T[]);
    void Promise.all([
      showIssues ? safe(issueApi.getByProject()) : Promise.resolve([] as Issue[]),
      showRisks ? safe(riskApi.getByProject()) : Promise.resolve([] as Risk[]),
      safe(memberApi.getByProject()),
    ]).then(([i, r, m]) => {
      if (!alive) return;
      setIssues(i); setRisks(r); setMembers(m);
    });
    return () => { alive = false; };
  }, [showIssues, showRisks]);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const in7 = addDays(today, 7);
  const in14 = addDays(today, 14);

  const statusLabel = (p: Project) => masterCodes.find((c) => c.codeType === 'project_status' && c.codeValue === p.status)?.label || p.status || '—';
  const isHyperCare = (p: Project) => isHyperCareStatus(p.status, statusLabel(p));

  // ── Per-project numbers ───────────────────────────────────────────────────
  const tasksByProject = new Map<string, Task[]>();
  tasks.forEach((t) => { const list = tasksByProject.get(t.projectId) || []; list.push(t); tasksByProject.set(t.projectId, list); });
  const parentIds = new Set(tasks.map((t) => t.parentId).filter(Boolean));
  const leafTasks = tasks.filter((t) => !parentIds.has(t.id));
  const overdueLeaf = (showTasks ? leafTasks : []).filter((t) => { const d = toDate(t.endDate); return !isDone(t) && !!d && d < today; });
  const openIssues = issues.filter((i) => i.status !== 'Resolved');
  const highRisks = risks.filter((r) => r.status !== 'Closed' && (r.probability === 'High' || r.impact === 'High'));
  const pendingMilestones = (showMs ? milestones : []).filter((m) => String(m.status).toLowerCase() === 'pending');
  const overdueMilestones = pendingMilestones.filter((m) => { const d = toDate(m.dueDate); return !!d && d < today; });

  const unpaidMilestones = (showMs ? milestones : []).filter((m) => String(m.status).toLowerCase() !== 'paid');
  const count = <T extends { projectId: string }>(list: T[], id: string) => list.filter((x) => x.projectId === id).length;
  const rows: ProjectRow[] = projects.map((project) => ({
    project,
    health: projectHealth(tasksByProject.get(project.id) || []),
    overdueTasks: count(overdueLeaf, project.id),
    openIssues: count(openIssues, project.id),
    blockedIssues: openIssues.filter((i) => i.projectId === project.id && i.status === 'Blocked').length,
    highRisks: count(highRisks, project.id),
    overdueMilestones: count(overdueMilestones, project.id),
    unpaidMilestones: count(unpaidMilestones, project.id),
    finished: false,
  }));
  const activeRows = rows.filter((r) => !isHyperCare(r.project));
  const behind = activeRows.filter((r) => r.health.status === 'Delay' || r.health.status === 'Stoper');

  // Finished = Hyper Care (already live), 100% complete, or a closed / completed / cancelled status.
  // Running projects: schedule, overdue tasks, blocked issues, past-due milestones, high risks.
  // Finished projects: only money not yet paid and issues not yet resolved (risks no longer matter).
  rows.forEach((r) => {
    r.finished = isHyperCare(r.project)
      || r.health.actual >= 100
      || isClosedStatus(r.project.status, statusLabel(r.project));
  });
  const attention = rows
    .filter((r) => (r.finished
      ? r.unpaidMilestones > 0 || r.openIssues > 0
      : r.health.status === 'Delay' || r.health.status === 'Stoper'
        || r.overdueTasks || r.blockedIssues || r.overdueMilestones || r.highRisks))
    .sort((a, b) => compareProjectCode(a.project, b.project));   // project-code order, like every list

  // ── Billing (admin / PM) ──────────────────────────────────────────────────
  const monthKey = (d: Date) => format(d, 'yyyy-MM');
  const billingDate = (m: Milestone) => toDate(m.billingDate) || toDate(m.dueDate);
  const thisMonth = monthKey(today);
  const amount = (m: Milestone) => Number(m.amount) || 0;
  const dueThisMonth = pendingMilestones.filter((m) => { const d = billingDate(m); return !!d && (monthKey(d) <= thisMonth); });
  const billedUnpaid = (canSeeBilling ? milestones : []).filter((m) => m.status === 'billed');
  const paidThisYear = (canSeeBilling ? milestones : []).filter((m) => m.status === 'paid' && (billingDate(m)?.getFullYear() === today.getFullYear()));
  const months = Array.from({ length: 6 }, (_, i) => new Date(today.getFullYear(), today.getMonth() + i, 1));
  const pendingByMonth = months.map((d) => ({
    label: format(d, 'MMM yyyy'),
    value: pendingMilestones.filter((m) => { const b = billingDate(m); return !!b && monthKey(b) === monthKey(d); }).reduce((s, m) => s + amount(m), 0),
  }));
  const maxMonth = Math.max(1, ...pendingByMonth.map((m) => m.value));

  // ── My work ───────────────────────────────────────────────────────────────
  const names = myIdentityNames(user?.email || '', profile?.fullName || '', members);
  const myOpen = tasks.filter((t) => isMyTask(t, names, parentIds) && !isDone(t));
  const myOverdue = myOpen.filter((t) => { const d = toDate(t.endDate); return !!d && d < today; });
  const myWeek = myOpen.filter((t) => { const d = toDate(t.endDate); return !!d && d >= today && d <= in7; });
  const myList = [...myOverdue, ...myWeek].sort((a, b) => a.endDate.localeCompare(b.endDate)).slice(0, 6);

  // ── Next 14 days ──────────────────────────────────────────────────────────
  const projectById = new Map(projects.map((p) => [p.id, p]));
  type Upcoming = { date: Date; key: string; kind: 'Milestone' | 'Billing' | 'Tasks'; label: string; project?: Project; to: string };
  const upcoming: Upcoming[] = [];
  pendingMilestones.forEach((m) => {
    const p = projectById.get(m.projectId);
    const due = toDate(m.dueDate);
    if (due && due >= today && due <= in14) upcoming.push({ date: due, key: `m-${m.id}`, kind: 'Milestone', label: m.name, project: p, to: projectPath(m.projectId, 'ms') });
    const bill = toDate(m.billingDate);
    if (canSeeBilling && bill && bill >= today && bill <= in14 && m.billingDate !== m.dueDate) {
      upcoming.push({ date: bill, key: `b-${m.id}`, kind: 'Billing', label: `${m.name} · ฿${fmtMoney(amount(m))}`, project: p, to: projectPath(m.projectId, 'ms') });
    }
  });
  if (showTasks) {
    const grouped = new Map<string, { date: Date; projectId: string; n: number }>();
    leafTasks.forEach((t) => {
      const d = toDate(t.endDate);
      if (!d || isDone(t) || d < today || d > in14) return;
      const k = `${t.endDate}|${t.projectId}`;
      const g = grouped.get(k) || { date: d, projectId: t.projectId, n: 0 };
      g.n += 1;
      grouped.set(k, g);
    });
    grouped.forEach((g, k) => upcoming.push({
      date: g.date, key: `t-${k}`, kind: 'Tasks', label: `${g.n} task${g.n > 1 ? 's' : ''} due`,
      project: projectById.get(g.projectId), to: projectPath(g.projectId, 'tasks'),
    }));
  }
  upcoming.sort((a, b) => a.date.getTime() - b.date.getTime() || a.kind.localeCompare(b.kind));
  const upcomingDays = new Map<string, Upcoming[]>();
  upcoming.forEach((u) => { const k = format(u.date, 'yyyy-MM-dd'); upcomingDays.set(k, [...(upcomingDays.get(k) || []), u]); });

  // ── KPIs ──────────────────────────────────────────────────────────────────
  const hyperCareCount = rows.length - activeRows.length;
  const kpis: { label: string; value: string; sub?: string; icon: React.ReactNode; color: string; to?: string; hidden?: boolean }[] = [
    { label: 'Active projects', value: String(activeRows.length), sub: hyperCareCount ? `+${hyperCareCount} in Hyper Care` : undefined, icon: <FolderKanban size={18} />, color: C.primary, to: '/projects' },
    { label: 'Behind schedule', value: String(behind.length), sub: `${behind.filter((r) => r.health.status === 'Stoper').length} critical`, icon: <TrendingDown size={18} />, color: behind.length ? C.amber : C.green },
    { label: 'Overdue tasks', value: String(overdueLeaf.length), icon: <AlertTriangle size={18} />, color: overdueLeaf.length ? C.red : C.green, hidden: !showTasks },
    { label: 'Open issues', value: String(openIssues.length), sub: `${openIssues.filter((i) => i.status === 'Blocked').length} blocked`, icon: <Bug size={18} />, color: C.blue, hidden: !showIssues },
    { label: 'High risks', value: String(highRisks.length), icon: <ShieldAlert size={18} />, color: highRisks.length ? C.red : C.green, hidden: !showRisks },
    { label: 'Pending billing', value: `฿${fmtMoney(dueThisMonth.reduce((s, m) => s + amount(m), 0))}`, sub: `${dueThisMonth.length} milestone${dueThisMonth.length === 1 ? '' : 's'} due by month end`, icon: <CircleDollarSign size={18} />, color: C.green, hidden: !canSeeBilling },
  ].filter((k) => !k.hidden);

  // ── Layout pieces ─────────────────────────────────────────────────────────
  const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: C.shadow, padding: 18, minWidth: 0 };
  const sectionTitle = (title: string, extra?: React.ReactNode) => (
    <div className="flex items-center justify-between gap-2 mb-3">
      <h3 className="m-0 text-[13px] font-bold text-ink">{title}</h3>
      {extra}
    </div>
  );
  const empty = (text: string) => <div className="text-[13px] text-ink-2 py-2 px-0">{text}</div>;
  const chip = (text: string, color: string, bg: string, to: string) => (
    <Link key={text} to={to} onClick={(e) => e.stopPropagation()}
      style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, background: bg, color, textDecoration: 'none', whiteSpace: 'nowrap' }}>
      {text}
    </Link>
  );

  const myWorkCard = showTasks && role !== 'client' && (
    <section data-card="" style={card} aria-label="My work">
      {sectionTitle('My work', <Link to="/my-tasks" style={{ fontSize: 13, color: C.primary, fontWeight: 600, textDecoration: 'none' }}>All my tasks →</Link>)}
      <div className="flex gap-2.5 mb-3">
        <div className="flex-1 py-2.5 px-3 rounded-[10px]" style={{ background: myOverdue.length ? C.redBg : C.bg }}>
          <div className="text-[20px] font-extrabold" style={{ color: myOverdue.length ? C.red : C.text }}>{myOverdue.length}</div>
          <div className="text-[11px] text-ink-2">Overdue</div>
        </div>
        <div className="flex-1 py-2.5 px-3 rounded-[10px] bg-page">
          <div className="text-[20px] font-extrabold text-ink">{myWeek.length}</div>
          <div className="text-[11px] text-ink-2">Due in 7 days</div>
        </div>
        <div className="flex-1 py-2.5 px-3 rounded-[10px] bg-page">
          <div className="text-[20px] font-extrabold text-ink">{myOpen.length}</div>
          <div className="text-[11px] text-ink-2">Open</div>
        </div>
      </div>
      {myList.length === 0 ? empty('Nothing overdue or due this week.') : myList.map((t) => {
        const p = projectById.get(t.projectId);
        const d = toDate(t.endDate);
        const late = !!d && d < today;
        return (
          <Link key={t.id} to={projectPath(t.projectId, 'tasks')} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: `1px solid ${C.border}`, textDecoration: 'none' }}>
            <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: p?.color || C.primary }} />
            <span className="flex-1 min-w-0">
              <span className="block text-[13px] font-semibold text-ink whitespace-nowrap overflow-hidden text-ellipsis">{t.taskName}</span>
              <span className="block text-[11px] text-ink-3">{p?.code || ''}</span>
            </span>
            <span className="text-[11px] font-semibold whitespace-nowrap" style={{ color: late ? C.red : C.text2 }}>{fmtDate(t.endDate)}</span>
          </Link>
        );
      })}
    </section>
  );

  const attentionCard = (
    <section data-card="" style={card} aria-label="Needs attention">
      {sectionTitle('Needs attention', <span className="text-[11px] text-ink-3">{attention.length} project{attention.length === 1 ? '' : 's'}</span>)}
      {attention.length === 0 ? empty('All projects are on track. Nothing overdue.') : (
        <div className="flex flex-col">
          {attention.slice(0, 8).map((r) => {
            const id = r.project.id;
            return (
              <div key={id} role="link" tabIndex={0} onClick={() => navigate(projectPath(id))}
                onKeyDown={(e) => { if (e.key === 'Enter') navigate(projectPath(id)); }}
                className="flex items-center gap-3 py-2.5 px-0 border-t border-t-line cursor-pointer" style={{ flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
                <span className="w-1 self-stretch rounded-sm shrink-0" style={{ background: r.project.color || C.primary }} />
                <div className="flex-1 min-w-[160px]">
                  <div className="text-[13px] font-bold text-ink">
                    <span className="text-brand">{r.project.code}</span> · {r.project.name}
                  </div>
                  <div className="flex gap-1.5 flex-wrap mt-[5px]">
                    {r.finished ? <>
                      {r.unpaidMilestones > 0 && chip(`${r.unpaidMilestones} milestone${r.unpaidMilestones > 1 ? 's' : ''} not paid`, C.amber, C.amberBg, projectPath(id, 'ms'))}
                      {r.openIssues > 0 && chip(`${r.openIssues} open issue${r.openIssues > 1 ? 's' : ''}`, C.red, C.redBg, projectPath(id, 'issues'))}
                    </> : <>
                      {r.overdueTasks > 0 && chip(`${r.overdueTasks} overdue task${r.overdueTasks > 1 ? 's' : ''}`, C.red, C.redBg, projectPath(id, 'tasks'))}
                      {r.blockedIssues > 0 && chip(`${r.blockedIssues} blocked issue${r.blockedIssues > 1 ? 's' : ''}`, C.red, C.redBg, projectPath(id, 'issues'))}
                      {r.highRisks > 0 && chip(`${r.highRisks} high risk${r.highRisks > 1 ? 's' : ''}`, C.amber, C.amberBg, projectPath(id, 'risks'))}
                      {r.overdueMilestones > 0 && chip(`${r.overdueMilestones} milestone${r.overdueMilestones > 1 ? 's' : ''} past due`, C.amber, C.amberBg, projectPath(id, 'ms'))}
                    </>}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  {r.finished ? (
                    <span className="text-[11px] font-bold py-0.5 px-2 rounded-full bg-page-2 text-ink-2">Finished · {statusLabel(r.project)}</span>
                  ) : <>
                    {(() => { const look = HEALTH_LOOK[healthLevel(r.health, r.project.startDate)]; return (
                      <span className="text-[11px] font-bold py-0.5 px-2 rounded-full" style={{ background: look.bg, color: look.fg }}>{look.label}</span>
                    ); })()}
                    <div className="text-[11px] text-ink-2 mt-1">{r.health.actual}% of {r.health.planned}% planned</div>
                  </>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const chartRows = [...activeRows].sort((a, b) => compareProjectCode(a.project, b.project));
  const healthCard = (
    <section data-card="" style={card} aria-label="Portfolio health">
      {sectionTitle('Portfolio health', (
        <span className="flex gap-3 text-[11px] text-ink-2">
          <span className="inline-flex items-center gap-[5px]"><span className="w-2.5 h-1.5 rounded-[3px] bg-brand" />Actual</span>
          <span className="inline-flex items-center gap-[5px]"><span className="w-0.5 h-2.5 bg-ink" />Plan today</span>
        </span>
      ))}
      {chartRows.length === 0 ? empty('No active projects.') : (
        <div className="flex flex-col gap-2.5">
          {chartRows.map((r) => {
            const look = HEALTH_LOOK[healthLevel(r.health, r.project.startDate)];
            const hs = { color: look.dot };
            return (
              <Link key={r.project.id} to={projectPath(r.project.id)} title={`${r.project.name}: ${look.label} · ${r.health.actual}% actual, ${r.health.planned}% planned (${statusLabel(r.project)})`}
                style={{ display: 'grid', gridTemplateColumns: isMobile ? '130px 1fr 64px' : 'minmax(110px, 160px) 1fr 76px', alignItems: 'center', gap: 10, textDecoration: 'none' }}>
                <span className="text-[13px] font-semibold text-ink whitespace-nowrap overflow-hidden text-ellipsis">
                  {r.project.code || r.project.name}{r.project.customerAbbreviation ? ` (${r.project.customerAbbreviation})` : ''}
                </span>
                <span className="relative h-2.5 bg-page-2 rounded-[5px]">
                  <span className="absolute left-0 top-0 bottom-0 rounded-[5px]" style={{ width: `${Math.min(100, r.health.actual)}%`, background: r.health.status === 'On Track' ? C.primary : hs.color }} />
                  {r.health.status !== 'Plan N/A' && (
                    <span className="absolute -top-[3px] -bottom-[3px] w-0.5 bg-ink rounded-[1px]" style={{ left: `calc(${Math.min(100, r.health.planned)}% - 1px)` }} />
                  )}
                </span>
                <span className="text-[11px] font-semibold text-right whitespace-nowrap" style={{ color: hs.color }}>
                  {r.health.actual}%{r.health.status !== 'Plan N/A' && r.health.gap > 0 ? ` (−${r.health.gap})` : ''}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );

  const kindStyle: Record<Upcoming['kind'], { color: string; bg: string }> = {
    Milestone: { color: C.primary, bg: C.primaryBg },
    Billing: { color: C.green, bg: C.greenBg },
    Tasks: { color: C.text2, bg: C.bg2 },
  };
  const upcomingCard = (
    <section data-card="" className="flex flex-col" style={{ ...card }} aria-label="Next 14 days">
      {sectionTitle('Next 14 days', <CalendarClock size={16} color={C.text3} aria-hidden="true" />)}
      {upcomingDays.size === 0 ? empty('Nothing due in the next 14 days.') : (
        <div className="flex flex-col flex-1 min-h-0 max-h-[420px] overflow-y-auto">
          {[...upcomingDays.entries()].map(([day, items]) => {
            const d = parseISO(day);
            const isToday = day === format(today, 'yyyy-MM-dd');
            return (
              <div key={day} className="grid grid-cols-[56px_minmax(0,_1fr)] gap-2.5 py-2 px-0 border-t border-t-line">
                {/* Date: one compact line block ("Mon 7 Dec" / "Today") */}
                <div className="text-center py-[3px] px-0 rounded-lg self-start leading-tight" style={{ background: isToday ? C.primaryBg : C.bg }}>
                  <div className="text-[11px] font-semibold" style={{ color: isToday ? C.primary : C.text3 }}>{isToday ? 'Today' : format(d, 'EEE')}</div>
                  <div className="text-[13px] font-extrabold whitespace-nowrap" style={{ color: isToday ? C.primary : C.text }}>{format(d, 'd MMM')}</div>
                </div>
                <div className="flex flex-col gap-1.5 min-w-0">
                  {items.map((u) => (
                    // Fixed kind column so labels line up; label wraps (max 2 lines) instead of being cut.
                    <Link key={u.key} to={u.to} title={`${u.project?.code ? `${u.project.code} · ` : ''}${u.label}`}
                      style={{ display: 'grid', gridTemplateColumns: '70px minmax(0, 1fr) auto', alignItems: 'start', gap: 8, textDecoration: 'none' }}>
                      <span className="text-[11px] font-bold py-px px-0 text-center rounded-full" style={{ background: kindStyle[u.kind].bg, color: kindStyle[u.kind].color }}>{u.kind}</span>
                      <span className="text-[13px] text-ink leading-[1.35] [overflow-wrap:anywhere] overflow-hidden" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{u.label}</span>
                      <span className="text-[11px] font-semibold text-ink-3 whitespace-nowrap pt-0.5">{u.project?.code || ''}</span>
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const billingCard = canSeeBilling && (
    <section data-card="" style={card} aria-label="Billing">
      {sectionTitle('Billing')}
      <div className="grid grid-cols-[repeat(3,_minmax(0,_1fr))] gap-2.5 mb-4">
        {[
          { label: 'Pending (due by this month)', value: dueThisMonth.reduce((s, m) => s + amount(m), 0), color: C.amber },
          { label: 'Billed, awaiting payment', value: billedUnpaid.reduce((s, m) => s + amount(m), 0), color: C.blue },
          { label: `Paid in ${today.getFullYear()}`, value: paidThisYear.reduce((s, m) => s + amount(m), 0), color: C.green },
        ].map((b) => (
          <div key={b.label} className="py-2.5 px-3 rounded-[10px] bg-page">
            <div className="font-extrabold" style={{ fontSize: isMobile ? 13 : 16, color: b.color }}>฿{fmtMoney(b.value)}</div>
            <div className="text-[11px] text-ink-2">{b.label}</div>
          </div>
        ))}
      </div>
      <div className="text-[11px] font-semibold text-ink-2 mb-2">Pending billing by month</div>
      <div className="flex flex-col gap-2">
        {pendingByMonth.map((m) => (
          <div key={m.label} className="grid grid-cols-[72px_1fr_110px] items-center gap-2.5">
            <span className="text-[11px] text-ink-2">{m.label}</span>
            <ProgressBar value={(m.value / maxMonth) * 100} color={C.green} height={8} />
            <span className="text-[13px] font-semibold text-ink text-right">฿{fmtMoney(m.value)}</span>
          </div>
        ))}
      </div>
    </section>
  );

  const twoCol: React.CSSProperties = { display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(0, 3fr) minmax(0, 2fr)', gap: 16, marginBottom: 16, alignItems: 'start' };

  return (
    <div className="font-sans" style={{ padding: isMobile ? '18px 14px' : '28px 32px' }}>
      <div className="mb-5 flex justify-between items-end gap-3 flex-wrap">
        <div>
          <h2 className="text-[20px] font-extrabold text-ink mt-0 mx-0 mb-1.5">Dashboard</h2>
          <p className="text-ink-2 text-[13px] m-0">{format(today, 'EEEE dd/MM/yyyy')} · what needs attention across your projects</p>
        </div>
        {teamsInUse.length > 1 && (
          <select value={teamId} onChange={(e) => setTeamId(e.target.value)} aria-label="Team"
            className="h-[34px] border border-line rounded-lg py-0 px-2.5 font-sans text-[13px] bg-white text-ink">
            <option value="">All teams</option>
            {teamsInUse.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        )}
      </div>

      <div className="grid gap-3 mb-4" style={{ gridTemplateColumns: isMobile ? 'repeat(2, minmax(0, 1fr))' : `repeat(${kpis.length}, minmax(0, 1fr))` }}>
        {kpis.map((k) => {
          const body = (
            <>
              <div className="flex items-center gap-2 mb-1.5" style={{ color: k.color }}>
                <span aria-hidden="true" className="inline-flex">{k.icon}</span>
                <span className="text-[11px] text-ink-2 font-medium">{k.label}</span>
              </div>
              <div className="text-[20px] font-extrabold text-ink whitespace-nowrap overflow-hidden text-ellipsis">{k.value}</div>
              {k.sub && <div className="text-[11px] text-ink-3 mt-0.5">{k.sub}</div>}
            </>
          );
          const style: React.CSSProperties = { ...card, padding: '14px 16px', borderTop: `3px solid ${k.color}`, textDecoration: 'none', display: 'block' };
          return k.to ? <Link key={k.label} to={k.to} style={style}>{body}</Link> : <div key={k.label} style={style}>{body}</div>;
        })}
      </div>

      {/* Members see their own work first; managers see the portfolio first. */}
      {role === 'member' ? (
        <div style={twoCol}>{myWorkCard}{attentionCard}</div>
      ) : myWorkCard ? (
        <div style={twoCol}>{attentionCard}{myWorkCard}</div>
      ) : (
        <div className="mb-4">{attentionCard}</div>
      )}
      {/* Equal halves, same height: the chart and the upcoming list sit side by side. */}
      <div className="items-stretch" style={{ ...twoCol, gridTemplateColumns: isMobile ? '1fr' : 'minmax(0, 1fr) minmax(0, 1fr)' }}>
        {healthCard}
        {upcomingCard}
      </div>
      {billingCard && <div className="mb-4">{billingCard}</div>}
      {!projects.length && (
        <div data-card="" className="text-center text-ink-2 text-[13px]" style={{ ...card }}>
          <ListChecks size={20} className="mb-1.5" /><br />No projects yet. <Link to="/projects" style={{ color: C.primary }}>Go to Projects</Link>
        </div>
      )}
    </div>
  );
}
