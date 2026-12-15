import { cx } from '../../utils/cx';
import { tw } from '../Admin/AdminUi';
import React from 'react';
import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import {
  ArrowRight, CircleDot, ClipboardList, FileSearch, FlaskConical, Headphones, Pencil, Rocket, Settings, Trash2,
} from 'lucide-react';
import { useStore } from '../../store';
import { C } from '../Common';
import { compareProjectCode, fmtDate } from '../../utils';
import { HEALTH_LOOK, healthLevel, isHyperCareStatus, projectHealth } from '../../utils/projectHealth';
import type { Project, Task } from '../../types';
import { teamsApi, type TeamsData } from '../../services/teams';

const F = 'Poppins, sans-serif';

/** One colour per stage (in stage order), used by the journey and the table. */
const STAGE_COLORS = ['#2F77B0', '#0EA5E9', '#F59E0B', '#8B5CF6', '#10B981', '#EC4899', '#14B8A6', '#F97316'];
const DEFAULT_STAGES = ['Planning', 'Req & Design', 'Setup', 'Testing', 'Go Live', 'Hyper Care'];

function stageIcon(status: string, size = 20) {
  const s = status.trim().toLowerCase();
  if (s === 'planning') return <ClipboardList size={size} />;
  if (s === 'req & design') return <FileSearch size={size} />;
  if (s === 'setup') return <Settings size={size} />;
  if (s === 'testing') return <FlaskConical size={size} />;
  if (s === 'go live') return <Rocket size={size} />;
  if (s === 'hyper care') return <Headphones size={size} />;
  return <CircleDot size={size} />;
}

const toDate = (v?: string) => { if (!v) return null; const d = parseISO(v); return isValid(d) ? d : null; };
const initials = (p: Project) => (p.customerAbbreviation || p.client || p.name || '?').replace(/[^A-Za-z0-9ก-๙ ]/g, '').trim().slice(0, 2).toUpperCase();

interface Stage { value: string; label: string; color: string; hyperCare: boolean }
type Scope = 'ongoing' | 'hypercare' | 'all';
const SCOPES: { key: Scope; label: string }[] = [
  { key: 'ongoing', label: 'Ongoing' },
  { key: 'hypercare', label: 'Hyper Care' },
  { key: 'all', label: 'All' },
];

/**
 * Projects page: a "project journey" infographic across the stages (Project Status) and a table,
 * one row per project, with stage, health, timeline and details edited in place (click, type, Enter).
 * Hyper Care projects are hidden by default (Ongoing / Hyper Care / All).
 */
export default function ProjectsBoard({ projects, tasks, canEdit, isMobile, actions, onOpen, onEditFull, onDelete }: {
  projects: Project[]; tasks: Task[]; /** Per project: Super Admin, the team's lead or the PM. */ canEdit: (p: Project) => boolean; isMobile: boolean; actions?: React.ReactNode;
  onOpen: (p: Project) => void; onEditFull: (p: Project) => void; onDelete: (p: Project) => void;
}) {
  const masterCodes = useStore((s) => s.masterCodes);
  const [filter, setFilter] = React.useState<string | null>(null);
  const [scope, setScope] = React.useState<Scope>('ongoing');
  // Main team / sub-team filter (sub-teams are a reference for filtering only)
  const [teams, setTeams] = React.useState<TeamsData | null>(null);
  const [teamId, setTeamId] = React.useState('');
  const [subTeamId, setSubTeamId] = React.useState('');
  React.useEffect(() => { void teamsApi.load().then(setTeams); }, []);
  const teamsInUse = (teams?.teams || []).filter((t) => projects.some((p) => p.teamId === t.id));
  const inTeam = (p: Project) => (!teamId || p.teamId === teamId) && (!subTeamId || p.subTeamId === subTeamId);
  const teamText = (p: Project) => {
    const t = teams?.teams.find((x) => x.id === p.teamId); const st = teams?.subTeams.find((x) => x.id === p.subTeamId);
    return t ? `${t.name}${st ? ` · ${st.code}` : ''}` : '';
  };

  // Stages = Project Status (Settings); the standard six until those are loaded.
  const codes = masterCodes.filter((c) => c.codeType === 'project_status' && c.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const stages: Stage[] = (codes.length ? codes.map((c) => ({ value: c.codeValue, label: c.label })) : DEFAULT_STAGES.map((v) => ({ value: v, label: v })))
    .map((s, i) => ({ ...s, color: STAGE_COLORS[i % STAGE_COLORS.length], hyperCare: isHyperCareStatus(s.value, s.label) }));
  const stageIndex = (status: string) => stages.findIndex((s) => s.value === status);
  const isHC = (p: Project) => isHyperCareStatus(p.status, stages.find((s) => s.value === p.status)?.label || '');
  const inScope = (p: Project) => scope === 'all' || (scope === 'hypercare' ? isHC(p) : !isHC(p));

  const tasksBy = React.useMemo(() => {
    const m = new Map<string, Task[]>();
    tasks.forEach((t) => { const l = m.get(t.projectId) || []; l.push(t); m.set(t.projectId, l); });
    return m;
  }, [tasks]);

  const sorted = [...projects].sort(compareProjectCode);   // project-code order, like every list
  const scoped = sorted.filter(inTeam).filter(inScope);
  const shown = filter ? scoped.filter((p) => p.status === filter) : scoped;
  const hcCount = projects.filter(isHC).length;

  // Clicking a stage outside the current scope switches the scope so the projects show.
  const pickStage = (value: string | null) => {
    setFilter(value);
    const st = stages.find((s) => s.value === value);
    if (st && scope === 'ongoing' && st.hyperCare) setScope('hypercare');
    if (st && scope === 'hypercare' && !st.hyperCare) setScope('ongoing');
  };
  const pickScope = (s: Scope) => {
    setScope(s);
    const st = stages.find((x) => x.value === filter);
    if (st && ((s === 'ongoing' && st.hyperCare) || (s === 'hypercare' && !st.hyperCare))) setFilter(null);
  };

  return (
    <div className="font-sans" style={{ padding: isMobile ? '18px 14px' : '24px 32px 32px' }}>
      <div className="flex flex-wrap items-end justify-between gap-3 mb-[18px]">
        <div>
          <h2 className="text-[20px] font-extrabold text-ink mt-0 mx-0 mb-1">Projects</h2>
          <p className="text-ink-2 text-[13px] m-0">
            {projects.length} projects across {stages.length} stages · click a stage to filter, click a project to open it.
          </p>
        </div>
        {actions}
      </div>

      <Journey stages={stages} projects={projects} filter={filter} onFilter={pickStage} isMobile={isMobile} onOpen={onOpen}
        dimmed={(s) => (scope === 'ongoing' && s.hyperCare) || (scope === 'hypercare' && !s.hyperCare)} />

      {/* List header: scope toggle (Ongoing / Hyper Care / All) + stage filter */}
      <div className="flex items-center justify-between flex-wrap gap-2.5 mt-5 mx-0 mb-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div role="radiogroup" aria-label="Show projects" className="inline-flex p-[3px] gap-0.5 rounded-full bg-white border border-line shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            {SCOPES.map((s) => {
              const on = scope === s.key;
              const n = s.key === 'all' ? projects.length : s.key === 'hypercare' ? hcCount : projects.length - hcCount;
              return (
                <button key={s.key} type="button" role="radio" aria-checked={on} onClick={() => pickScope(s.key)}
                  className="inline-flex items-center gap-1.5 h-[30px] py-0 px-3.5 rounded-full border-0 cursor-pointer font-sans text-[12px] font-semibold" style={{ background: on ? (s.key === 'hypercare' ? '#EC4899' : C.primary) : 'transparent', color: on ? '#fff' : C.text2, transition: 'background 0.15s' }}>
                  {s.key === 'hypercare' && <Headphones size={13} />}{s.label}
                  <span className="text-[11px] font-bold py-0 px-1.5 rounded-full" style={{ background: on ? 'rgb(255 255 255 / 0.22)' : C.bg2, color: on ? '#fff' : C.text3 }}>{n}</span>
                </button>
              );
            })}
          </div>
          {filter && (
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: stages.find((s) => s.value === filter)?.color }}>
              {stageIcon(filter, 14)}{stages.find((s) => s.value === filter)?.label || filter}
              <button type="button" onClick={() => setFilter(null)} aria-label="Clear stage filter"
                className="border-0 bg-page-2 text-ink-2 rounded-full py-px px-2 text-[11px] cursor-pointer font-sans">✕</button>
            </span>
          )}
        </div>
        <span className="flex items-center gap-2">
          {teamsInUse.length > 0 && (
            <>
              <select value={teamId} onChange={(e) => { setTeamId(e.target.value); setSubTeamId(''); }} aria-label="Team"
                className="h-8 border border-line rounded-lg py-0 px-2 font-sans text-[12px] bg-white text-ink">
                <option value="">All teams</option>
                {teamsInUse.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <select value={subTeamId} onChange={(e) => setSubTeamId(e.target.value)} aria-label="Sub-team" disabled={!teamId}
                className="h-8 border border-line rounded-lg py-0 px-2 font-sans text-[12px] bg-white text-ink">
                <option value="">All sub-teams</option>
                {(teams?.subTeams || []).filter((x) => x.teamId === teamId).map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}
              </select>
            </>
          )}
          <span className="text-[12px] text-ink-3">{shown.length} project{shown.length === 1 ? '' : 's'}</span>
        </span>
      </div>

      {shown.length === 0 ? (
        <div className="p-8 text-center text-ink-3 text-[13px] bg-white rounded-[14px] border border-line-strong border-dashed">
          {scope === 'ongoing' && hcCount && !filter ? 'No ongoing projects. Hyper Care projects are hidden — choose Hyper Care or All.' : 'No projects here.'}
        </div>
      ) : (
        <ProjectTable projects={shown} teamText={teamText} tasksBy={tasksBy} stages={stages} canEdit={canEdit} onOpen={onOpen} onEditFull={onEditFull} onDelete={onDelete} />
      )}
    </div>
  );
}

/* ── Infographic: the project journey across the stages ─────────────────── */
function Journey({ stages, projects, filter, onFilter, isMobile, onOpen, dimmed }: {
  stages: Stage[]; projects: Project[]; filter: string | null; onFilter: (v: string | null) => void; isMobile: boolean; onOpen: (p: Project) => void;
  /** Stages outside the current Ongoing / Hyper Care choice: shown faded. */
  dimmed: (s: Stage) => boolean;
}) {
  if (!stages.length) return null;
  const count = (v: string) => projects.filter((p) => p.status === v).length;
  const n = stages.length;
  // The road: a gentle wave through the stage nodes (SVG in a 1000 × 120 box, stretched to the width).
  const xs = stages.map((_, i) => (n === 1 ? 500 : 60 + (i * 880) / (n - 1)));
  const ys = stages.map((_, i) => (i % 2 === 0 ? 70 : 42));
  const path = xs.reduce((d, x, i) => (i === 0 ? `M ${x} ${ys[i]}` : `${d} C ${(xs[i - 1] + x) / 2} ${ys[i - 1]}, ${(xs[i - 1] + x) / 2} ${ys[i]}, ${x} ${ys[i]}`), '');

  return (
    <section aria-label="Project journey by stage" className="relative rounded-[20px] overflow-hidden text-[#fff] shadow-[0_12px_32px_rgba(67,56,202,0.25)]" style={{ padding: isMobile ? '18px 14px' : '20px 22px 18px', background: 'linear-gradient(135deg, #0C4C7D 0%, #0A3F68 55%, #2F77B0 100%)' }}>
      {/* soft decoration */}
      <span aria-hidden="true" className="absolute -right-[60px] -top-[60px] w-[220px] h-[220px] rounded-full" style={{ background: 'rgb(255 255 255 / 0.07)' }} />
      <span aria-hidden="true" className="absolute left-[35%] -bottom-[90px] w-[260px] h-[260px] rounded-full" style={{ background: 'rgb(255 255 255 / 0.05)' }} />

      <div className="relative flex items-baseline justify-between gap-2" style={{ marginBottom: isMobile ? 12 : 4 }}>
        <div>
          <div className="text-[11px] font-semibold tracking-[0.08em] uppercase" style={{ color: 'rgb(255 255 255 / 0.7)' }}>Project journey</div>
          <div className="text-[16px] font-extrabold">{projects.length} projects by stage</div>
        </div>
        {filter && <button type="button" onClick={() => onFilter(null)} className="text-[#fff] rounded-full py-1 px-3 text-[11px] font-semibold cursor-pointer font-sans" style={{ border: '1px solid rgb(255 255 255 / 0.35)', background: 'rgb(255 255 255 / 0.12)' }}>Clear filter</button>}
      </div>

      {isMobile ? (
        // Phone: a vertical list of stages
        <div className="relative flex flex-col gap-2">
          {stages.map((s) => {
            const on = filter === s.value;
            return (
              <button key={s.value} type="button" onClick={() => onFilter(on ? null : s.value)} aria-pressed={on}
                className="flex items-center gap-3 py-2 px-3 rounded-[14px] border-0 cursor-pointer font-sans text-left" style={{ background: on ? '#fff' : 'rgb(255 255 255 / 0.1)', color: on ? s.color : '#fff', opacity: dimmed(s) && !on ? 0.45 : 1 }}>
                <span className="w-9 h-9 rounded-full grid place-items-center" style={{ background: on ? s.color : '#fff', color: on ? '#fff' : s.color }}>{stageIcon(s.value, 18)}</span>
                <span className="flex-1 text-[13px] font-semibold">{s.label}</span>
                <span className="text-[18px] font-extrabold">{count(s.value)}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="relative">
          <svg viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true" className="absolute left-0 right-0 top-0 w-full h-[120px]">
            <path d={path} fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth={14} strokeLinecap="round" />
            <path d={path} fill="none" stroke="rgb(255 255 255 / 0.7)" strokeWidth={2} strokeDasharray="2 10" strokeLinecap="round" />
          </svg>
          <div className="relative grid pb-1" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
            {stages.map((s, i) => {
              const on = filter === s.value;
              const faded = dimmed(s) && !on;
              const list = projects.filter((p) => p.status === s.value);
              return (
                <div key={s.value} className="flex flex-col items-center min-w-0" style={{ paddingTop: ys[i] - 30, opacity: faded ? 0.45 : 1, transition: 'opacity 0.2s' }}>
                  <button type="button" onClick={() => onFilter(on ? null : s.value)} aria-pressed={on} title={on ? 'Show all projects' : `Show only ${s.label}`}
                    className="relative w-[60px] h-[60px] rounded-full border-0 cursor-pointer grid place-items-center" style={{ background: on ? s.color : '#fff', color: on ? '#fff' : s.color, transition: 'transform 0.15s', boxShadow: on ? `0 0 0 5px rgb(255 255 255 / 0.9), 0 10px 24px rgb(0 0 0 / 0.25)` : '0 8px 20px rgb(0 0 0 / 0.2)' }}
                    onMouseEnter={(e) => { e.currentTarget.style.transform = 'scale(1.07)'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.transform = 'none'; }}>
                    {stageIcon(s.value, 24)}
                    <span className="absolute -top-1.5 -right-1.5 min-w-6 h-6 py-0 px-1.5 rounded-full grid place-items-center text-[12px] font-extrabold shadow-[0_0_0_2px_#fff]" style={{ background: list.length ? s.color : 'rgb(255 255 255 / 0.85)', color: list.length ? '#fff' : C.text3 }}>{list.length}</span>
                  </button>
                  <div className="mt-2 text-[11px] font-semibold" style={{ color: 'rgb(255 255 255 / 0.65)' }}>STAGE {i + 1}</div>
                  <div className="text-[13px] font-bold text-center leading-[1.2]">{s.label}</div>
                  {/* projects in this stage */}
                  <div className="flex flex-wrap justify-center gap-1 mt-2 max-w-full py-0 px-1">
                    {list.slice(0, 6).map((p) => (
                      <button key={p.id} type="button" onClick={() => onOpen(p)} title={`${p.code} · ${p.name}`}
                        className="max-w-full border-0 cursor-pointer font-sans text-[11px] font-semibold py-0.5 px-2 rounded-full text-[#fff] whitespace-nowrap overflow-hidden text-ellipsis" style={{ background: 'rgb(255 255 255 / 0.16)' }}>
                        {p.customerAbbreviation || p.code}
                      </button>
                    ))}
                    {list.length > 6 && <span className="text-[11px]" style={{ color: 'rgb(255 255 255 / 0.75)' }}>+{list.length - 6}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}


/* ── Table: one row per project, read-only; click anywhere on a row to open the project ── */
function ProjectTable({ projects, teamText, tasksBy, stages, canEdit: canEditRow, onOpen, onEditFull, onDelete }: {
  projects: Project[]; teamText: (p: Project) => string; tasksBy: Map<string, Task[]>; stages: Stage[]; canEdit: (p: Project) => boolean;
  onOpen: (p: Project) => void; onEditFull: (p: Project) => void; onDelete: (p: Project) => void;
}) {
  const th: React.CSSProperties = { position: 'sticky', top: 0, zIndex: 1, textAlign: 'left', padding: '11px 14px', fontSize: 11, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: C.text3, background: '#F8FAFC', borderBottom: `1px solid ${C.border}`, whiteSpace: 'nowrap' };
  const td: React.CSSProperties = { padding: '12px 14px', fontSize: 13, color: C.text, borderBottom: `1px solid ${C.border}`, verticalAlign: 'top' };
  const today = new Date();
  return (
    <div data-card="" className="overflow-x-auto bg-white rounded-2xl border border-line shadow-[0_4px_18px_rgba(15,23,42,0.05)]">
      <table className="w-full min-w-[1120px] font-sans" style={{ borderCollapse: 'separate', borderSpacing: 0 }}>
        <colgroup>
          <col className="w-[210px]" /><col /><col className="w-[190px]" /><col className="w-[180px]" /><col className="w-[230px]" /><col className="w-[110px]" /><col className="w-[110px]" />
        </colgroup>
        <thead><tr>{['Project', 'Name · Client', 'Stage', 'Progress', 'Timeline', 'Module', ''].map((h) => <th key={h || 'actions'} className={tw.th}>{h}</th>)}</tr></thead>
        <tbody>
          {projects.map((p) => {
            const canEdit = canEditRow(p);
            const h = projectHealth(tasksBy.get(p.id) || []);
            const look = HEALTH_LOOK[healthLevel(h, p.startDate)];
            const idx = stages.findIndex((s) => s.value === p.status);
            const st = stages[idx];
            const accent = st?.color || C.primary;
            const start = toDate(p.startDate); const end = toDate(p.endDate);
            const total = start && end ? Math.max(1, differenceInCalendarDays(end, start)) : 0;
            const timePct = total && start ? Math.min(100, Math.max(0, (differenceInCalendarDays(today, start) / total) * 100)) : 0;
            const daysLeft = end ? differenceInCalendarDays(end, today) : null;
            return (
              <tr key={p.id} role="link" tabIndex={0} title={`Open ${p.code} · ${p.name}`} className="cursor-pointer"
                onClick={() => onOpen(p)}
                onKeyDown={(e) => { if (e.key === 'Enter') onOpen(p); }}
                onMouseEnter={(e) => { Array.from(e.currentTarget.cells).forEach((c) => { c.style.background = '#F5F6FF'; }); }}
                onMouseLeave={(e) => { Array.from(e.currentTarget.cells).forEach((c) => { c.style.background = ''; }); }}>
                {/* Project: logo / initials, code, abbreviation, team */}
                <td className={cx(tw.td)} style={{ boxShadow: `inset 4px 0 0 ${accent}` }}>
                  <div className="flex gap-2.5 items-start">
                    {p.logo && p.logo.startsWith('data:image/')
                      ? <img src={p.logo} alt="" className="w-9 h-9 rounded-[10px] border border-line p-0.5 shrink-0" style={{ objectFit: 'contain' }} />
                      : <span aria-hidden="true" className="w-9 h-9 rounded-[10px] shrink-0 grid place-items-center text-[12px] font-extrabold text-[#fff]" style={{ background: `linear-gradient(135deg, ${accent}, ${accent}B3)` }}>{initials(p)}</span>}
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-brand whitespace-nowrap">{p.code}</div>
                      {p.customerAbbreviation && (
                        <span className="inline-block mt-[3px] text-[11px] font-bold py-0 px-2 rounded-full" style={{ color: accent, background: `${accent}14` }}>{p.customerAbbreviation}</span>
                      )}
                      {teamText(p) && <div className="mt-[3px] text-[10.5px] text-ink-3 whitespace-nowrap">{teamText(p)}</div>}
                    </div>
                  </div>
                </td>
                {/* Name and client */}
                <td className={tw.td}>
                  <div className="font-semibold leading-[1.35] [overflow-wrap:anywhere]">{p.name || '—'}</div>
                  <div className="mt-[3px] text-[12px] text-ink-2 [overflow-wrap:anywhere]">{p.client || '—'}</div>
                </td>
                {/* Stage: label + steps */}
                <td className={tw.td}>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-bold whitespace-nowrap" style={{ color: accent }}>{stageIcon(p.status, 14)}{st?.label || p.status || '—'}</span>
                    {idx >= 0 && <span className="text-[10px] text-ink-3">{idx + 1}/{stages.length}</span>}
                  </div>
                  <div className="flex gap-[3px] mt-2" aria-hidden="true">
                    {stages.map((s, i) => {
                      const cur = i === idx; const done = idx >= 0 && i < idx;
                      return <span key={s.value} title={s.label} className="flex-1 h-1.5 rounded-full" style={{ background: cur ? s.color : done ? `${s.color}88` : C.bg2 }} />;
                    })}
                  </div>
                </td>
                {/* Progress vs plan + health */}
                <td className={tw.td}>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[15px] font-extrabold text-ink leading-none">{h.actual}%</span>
                    <span className="text-[11px] font-bold py-0.5 px-2 rounded-full whitespace-nowrap" style={{ background: look.bg, color: look.fg }} title="Project health (progress vs plan)">{look.label}</span>
                  </div>
                  <div className="relative h-1.5 rounded-full bg-page-2 mt-2" title={`Actual ${h.actual}% · plan today ${h.planned}%`}>
                    <div className="absolute inset-0 rounded-full" style={{ width: `${Math.min(100, h.actual)}%`, background: look.dot }} />
                    {h.planned > 0 && <span className="absolute -top-[3px] w-0.5 h-3 rounded-[1px] bg-ink" style={{ left: `calc(${Math.min(100, h.planned)}% - 1px)` }} />}
                  </div>
                  <div className="text-[10px] text-ink-3 mt-1">plan {h.planned}%</div>
                </td>
                {/* Timeline: dates + bar with today */}
                <td className={tw.td}>
                  <div className="flex items-center justify-between gap-1.5 text-[12px] font-semibold whitespace-nowrap">
                    <span>{fmtDate(p.startDate) || '—'}</span>
                    <ArrowRight size={12} color={C.text3} className="shrink-0" />
                    <span>{fmtDate(p.endDate) || '—'}</span>
                  </div>
                  <div className="relative h-1.5 rounded-full bg-page-2 mt-2">
                    <div className="absolute inset-0 rounded-full" style={{ width: `${timePct}%`, background: `linear-gradient(90deg, ${accent}55, ${accent})` }} />
                    {total > 0 && timePct > 0 && timePct < 100 && <span title={`Today ${format(today, 'dd/MM/yyyy')}`} className="absolute -top-[3px] w-0.5 h-3 rounded-[1px] bg-ink" style={{ left: `calc(${timePct}% - 1px)` }} />}
                  </div>
                  <div className="text-[10px] mt-1 font-semibold" style={{ color: daysLeft == null ? C.text3 : daysLeft < 0 ? C.red : daysLeft <= 14 ? C.amber : C.text3 }}>
                    {daysLeft == null ? 'No end date' : daysLeft < 0 ? `${-daysLeft} days over` : daysLeft === 0 ? 'Ends today' : `${daysLeft} days left`}
                  </div>
                </td>
                {/* Module */}
                <td className={tw.td}><span className="font-semibold">{p.softwareVersion || '—'}</span></td>
                {/* Actions: edit / delete do not open the project */}
                <td className={cx(tw.td, '!whitespace-nowrap')}>
                  <div className="flex items-center justify-end gap-0.5">
                    {canEdit && <>
                      <IconBtn title="Edit project" onClick={() => onEditFull(p)}><Pencil size={14} /></IconBtn>
                      <IconBtn title="Delete project" danger onClick={() => onDelete(p)}><Trash2 size={14} /></IconBtn>
                    </>}
                    <ArrowRight size={16} color={C.primary} className="ml-1" aria-hidden="true" />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function IconBtn({ title, onClick, danger, children }: { title: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={(e) => { e.stopPropagation(); onClick(); }} onKeyDown={(e) => e.stopPropagation()}
      className="w-[30px] h-[30px] grid place-items-center rounded-full border-0 bg-transparent text-ink-3 cursor-pointer"
      onMouseEnter={(e) => { e.currentTarget.style.background = danger ? C.redBg : C.bg2; e.currentTarget.style.color = danger ? C.red : C.primary; }}
      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = C.text3; }}>
      {children}
    </button>
  );
}
