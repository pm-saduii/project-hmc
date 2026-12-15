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
    <div style={{ padding: isMobile ? '18px 14px' : '24px 32px 32px', fontFamily: F }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 18 }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 800, color: C.text, margin: '0 0 4px' }}>Projects</h2>
          <p style={{ color: C.text2, fontSize: 13, margin: 0 }}>
            {projects.length} projects across {stages.length} stages · click a stage to filter, click a project to open it.
          </p>
        </div>
        {actions}
      </div>

      <Journey stages={stages} projects={projects} filter={filter} onFilter={pickStage} isMobile={isMobile} onOpen={onOpen}
        dimmed={(s) => (scope === 'ongoing' && s.hyperCare) || (scope === 'hypercare' && !s.hyperCare)} />

      {/* List header: scope toggle (Ongoing / Hyper Care / All) + stage filter */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, margin: '20px 0 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div role="radiogroup" aria-label="Show projects" style={{ display: 'inline-flex', padding: 3, gap: 2, borderRadius: 999, background: C.white, border: `1px solid ${C.border}`, boxShadow: '0 1px 2px rgba(0,0,0,0.04)' }}>
            {SCOPES.map((s) => {
              const on = scope === s.key;
              const n = s.key === 'all' ? projects.length : s.key === 'hypercare' ? hcCount : projects.length - hcCount;
              return (
                <button key={s.key} type="button" role="radio" aria-checked={on} onClick={() => pickScope(s.key)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 14px', borderRadius: 999, border: 0, cursor: 'pointer', fontFamily: F, fontSize: 12, fontWeight: 600,
                    background: on ? (s.key === 'hypercare' ? '#EC4899' : C.primary) : 'transparent', color: on ? '#fff' : C.text2, transition: 'background 0.15s' }}>
                  {s.key === 'hypercare' && <Headphones size={13} />}{s.label}
                  <span style={{ fontSize: 11, fontWeight: 700, padding: '0 6px', borderRadius: 999, background: on ? 'rgb(255 255 255 / 0.22)' : C.bg2, color: on ? '#fff' : C.text3 }}>{n}</span>
                </button>
              );
            })}
          </div>
          {filter && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: stages.find((s) => s.value === filter)?.color }}>
              {stageIcon(filter, 14)}{stages.find((s) => s.value === filter)?.label || filter}
              <button type="button" onClick={() => setFilter(null)} aria-label="Clear stage filter"
                style={{ border: 0, background: C.bg2, color: C.text2, borderRadius: 999, padding: '1px 8px', fontSize: 11, cursor: 'pointer', fontFamily: F }}>✕</button>
            </span>
          )}
        </div>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {teamsInUse.length > 0 && (
            <>
              <select value={teamId} onChange={(e) => { setTeamId(e.target.value); setSubTeamId(''); }} aria-label="Team"
                style={{ height: 32, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0 8px', fontFamily: F, fontSize: 12, background: C.white, color: C.text }}>
                <option value="">All teams</option>
                {teamsInUse.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <select value={subTeamId} onChange={(e) => setSubTeamId(e.target.value)} aria-label="Sub-team" disabled={!teamId}
                style={{ height: 32, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0 8px', fontFamily: F, fontSize: 12, background: C.white, color: C.text }}>
                <option value="">All sub-teams</option>
                {(teams?.subTeams || []).filter((x) => x.teamId === teamId).map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}
              </select>
            </>
          )}
          <span style={{ fontSize: 12, color: C.text3 }}>{shown.length} project{shown.length === 1 ? '' : 's'}</span>
        </span>
      </div>

      {shown.length === 0 ? (
        <div style={{ padding: 32, textAlign: 'center', color: C.text3, fontSize: 13, background: C.white, borderRadius: 14, border: `1px dashed ${C.border2}` }}>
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
    <section aria-label="Project journey by stage" style={{
      position: 'relative', borderRadius: 20, padding: isMobile ? '18px 14px' : '20px 22px 18px', overflow: 'hidden', color: '#fff',
      background: 'linear-gradient(135deg, #0C4C7D 0%, #0A3F68 55%, #2F77B0 100%)', boxShadow: '0 12px 32px rgba(67, 56, 202, 0.25)',
    }}>
      {/* soft decoration */}
      <span aria-hidden="true" style={{ position: 'absolute', right: -60, top: -60, width: 220, height: 220, borderRadius: '50%', background: 'rgb(255 255 255 / 0.07)' }} />
      <span aria-hidden="true" style={{ position: 'absolute', left: '35%', bottom: -90, width: 260, height: 260, borderRadius: '50%', background: 'rgb(255 255 255 / 0.05)' }} />

      <div style={{ position: 'relative', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: isMobile ? 12 : 4 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'rgb(255 255 255 / 0.7)' }}>Project journey</div>
          <div style={{ fontSize: 16, fontWeight: 800 }}>{projects.length} projects by stage</div>
        </div>
        {filter && <button type="button" onClick={() => onFilter(null)} style={{ border: '1px solid rgb(255 255 255 / 0.35)', background: 'rgb(255 255 255 / 0.12)', color: '#fff', borderRadius: 999, padding: '4px 12px', fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: F }}>Clear filter</button>}
      </div>

      {isMobile ? (
        // Phone: a vertical list of stages
        <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {stages.map((s) => {
            const on = filter === s.value;
            return (
              <button key={s.value} type="button" onClick={() => onFilter(on ? null : s.value)} aria-pressed={on}
                style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 12px', borderRadius: 14, border: 0, cursor: 'pointer', fontFamily: F, textAlign: 'left',
                  background: on ? '#fff' : 'rgb(255 255 255 / 0.1)', color: on ? s.color : '#fff', opacity: dimmed(s) && !on ? 0.45 : 1 }}>
                <span style={{ width: 36, height: 36, borderRadius: '50%', display: 'grid', placeItems: 'center', background: on ? s.color : '#fff', color: on ? '#fff' : s.color }}>{stageIcon(s.value, 18)}</span>
                <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{s.label}</span>
                <span style={{ fontSize: 18, fontWeight: 800 }}>{count(s.value)}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          <svg viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top: 0, width: '100%', height: 120 }}>
            <path d={path} fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth={14} strokeLinecap="round" />
            <path d={path} fill="none" stroke="rgb(255 255 255 / 0.7)" strokeWidth={2} strokeDasharray="2 10" strokeLinecap="round" />
          </svg>
          <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, paddingBottom: 4 }}>
            {stages.map((s, i) => {
              const on = filter === s.value;
              const faded = dimmed(s) && !on;
              const list = projects.filter((p) => p.status === s.value);
              return (
                <div key={s.value} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: ys[i] - 30, minWidth: 0, opacity: faded ? 0.45 : 1, transition: 'opacity 0.2s' }}>
                  <button type="button" onClick={() => onFilter(on ? null : s.value)} aria-pressed={on} title={on ? 'Show all projects' : `Show only ${s.label}`}
                    style={{ position: 'relative', width: 60, height: 60, borderRadius: '50%', border: 0, cursor: 'pointer', display: 'grid', placeItems: 'center',
                      background: on ? s.color : '#fff', color: on ? '#fff' : s.color, transition: 'transform 0.15s',
                      boxShadow: on ? `0 0 0 5px rgb(255 255 255 / 0.9), 0 10px 24px rgb(0 0 0 / 0.25)` : '0 8px 20px rgb(0 0 0 / 0.2)' }}
                    onMouseEnter={(e) => { e.currentTarget.style.transform = 'scale(1.07)'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.transform = 'none'; }}>
                    {stageIcon(s.value, 24)}
                    <span style={{ position: 'absolute', top: -6, right: -6, minWidth: 24, height: 24, padding: '0 6px', borderRadius: 999, display: 'grid', placeItems: 'center',
                      background: list.length ? s.color : 'rgb(255 255 255 / 0.85)', color: list.length ? '#fff' : C.text3, fontSize: 12, fontWeight: 800, boxShadow: '0 0 0 2px #fff' }}>{list.length}</span>
                  </button>
                  <div style={{ marginTop: 8, fontSize: 11, color: 'rgb(255 255 255 / 0.65)', fontWeight: 600 }}>STAGE {i + 1}</div>
                  <div style={{ fontSize: 13, fontWeight: 700, textAlign: 'center', lineHeight: 1.2 }}>{s.label}</div>
                  {/* projects in this stage */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 4, marginTop: 8, maxWidth: '100%', padding: '0 4px' }}>
                    {list.slice(0, 6).map((p) => (
                      <button key={p.id} type="button" onClick={() => onOpen(p)} title={`${p.code} · ${p.name}`}
                        style={{ maxWidth: '100%', border: 0, cursor: 'pointer', fontFamily: F, fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999,
                          background: 'rgb(255 255 255 / 0.16)', color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {p.customerAbbreviation || p.code}
                      </button>
                    ))}
                    {list.length > 6 && <span style={{ fontSize: 11, color: 'rgb(255 255 255 / 0.75)' }}>+{list.length - 6}</span>}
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
    <div data-card="" style={{ overflowX: 'auto', background: C.white, borderRadius: 16, border: `1px solid ${C.border}`, boxShadow: '0 4px 18px rgba(15, 23, 42, 0.05)' }}>
      <table style={{ width: '100%', minWidth: 1120, borderCollapse: 'separate', borderSpacing: 0, fontFamily: F }}>
        <colgroup>
          <col style={{ width: 210 }} /><col /><col style={{ width: 190 }} /><col style={{ width: 180 }} /><col style={{ width: 230 }} /><col style={{ width: 110 }} /><col style={{ width: 110 }} />
        </colgroup>
        <thead><tr>{['Project', 'Name · Client', 'Stage', 'Progress', 'Timeline', 'Module', ''].map((h) => <th key={h || 'actions'} style={th}>{h}</th>)}</tr></thead>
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
              <tr key={p.id} role="link" tabIndex={0} title={`Open ${p.code} · ${p.name}`} style={{ cursor: 'pointer' }}
                onClick={() => onOpen(p)}
                onKeyDown={(e) => { if (e.key === 'Enter') onOpen(p); }}
                onMouseEnter={(e) => { Array.from(e.currentTarget.cells).forEach((c) => { c.style.background = '#F5F6FF'; }); }}
                onMouseLeave={(e) => { Array.from(e.currentTarget.cells).forEach((c) => { c.style.background = ''; }); }}>
                {/* Project: logo / initials, code, abbreviation, team */}
                <td style={{ ...td, boxShadow: `inset 4px 0 0 ${accent}` }}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                    {p.logo && p.logo.startsWith('data:image/')
                      ? <img src={p.logo} alt="" style={{ width: 36, height: 36, objectFit: 'contain', borderRadius: 10, border: `1px solid ${C.border}`, padding: 2, flexShrink: 0 }} />
                      : <span aria-hidden="true" style={{ width: 36, height: 36, borderRadius: 10, flexShrink: 0, display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 800, color: '#fff', background: `linear-gradient(135deg, ${accent}, ${accent}B3)` }}>{initials(p)}</span>}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: C.primary, whiteSpace: 'nowrap' }}>{p.code}</div>
                      {p.customerAbbreviation && (
                        <span style={{ display: 'inline-block', marginTop: 3, fontSize: 11, fontWeight: 700, color: accent, background: `${accent}14`, padding: '0 8px', borderRadius: 999 }}>{p.customerAbbreviation}</span>
                      )}
                      {teamText(p) && <div style={{ marginTop: 3, fontSize: 10.5, color: C.text3, whiteSpace: 'nowrap' }}>{teamText(p)}</div>}
                    </div>
                  </div>
                </td>
                {/* Name and client */}
                <td style={td}>
                  <div style={{ fontWeight: 600, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{p.name || '—'}</div>
                  <div style={{ marginTop: 3, fontSize: 12, color: C.text2, overflowWrap: 'anywhere' }}>{p.client || '—'}</div>
                </td>
                {/* Stage: label + steps */}
                <td style={td}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: accent, whiteSpace: 'nowrap' }}>{stageIcon(p.status, 14)}{st?.label || p.status || '—'}</span>
                    {idx >= 0 && <span style={{ fontSize: 10, color: C.text3 }}>{idx + 1}/{stages.length}</span>}
                  </div>
                  <div style={{ display: 'flex', gap: 3, marginTop: 8 }} aria-hidden="true">
                    {stages.map((s, i) => {
                      const cur = i === idx; const done = idx >= 0 && i < idx;
                      return <span key={s.value} title={s.label} style={{ flex: 1, height: 6, borderRadius: 999, background: cur ? s.color : done ? `${s.color}88` : C.bg2 }} />;
                    })}
                  </div>
                </td>
                {/* Progress vs plan + health */}
                <td style={td}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ fontSize: 15, fontWeight: 800, color: C.text, lineHeight: 1 }}>{h.actual}%</span>
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: look.bg, color: look.fg, whiteSpace: 'nowrap' }} title="Project health (progress vs plan)">{look.label}</span>
                  </div>
                  <div style={{ position: 'relative', height: 6, borderRadius: 999, background: C.bg2, marginTop: 8 }} title={`Actual ${h.actual}% · plan today ${h.planned}%`}>
                    <div style={{ position: 'absolute', inset: 0, width: `${Math.min(100, h.actual)}%`, borderRadius: 999, background: look.dot }} />
                    {h.planned > 0 && <span style={{ position: 'absolute', top: -3, left: `calc(${Math.min(100, h.planned)}% - 1px)`, width: 2, height: 12, borderRadius: 1, background: C.text }} />}
                  </div>
                  <div style={{ fontSize: 10, color: C.text3, marginTop: 4 }}>plan {h.planned}%</div>
                </td>
                {/* Timeline: dates + bar with today */}
                <td style={td}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>
                    <span>{fmtDate(p.startDate) || '—'}</span>
                    <ArrowRight size={12} color={C.text3} style={{ flexShrink: 0 }} />
                    <span>{fmtDate(p.endDate) || '—'}</span>
                  </div>
                  <div style={{ position: 'relative', height: 6, borderRadius: 999, background: C.bg2, marginTop: 8 }}>
                    <div style={{ position: 'absolute', inset: 0, width: `${timePct}%`, borderRadius: 999, background: `linear-gradient(90deg, ${accent}55, ${accent})` }} />
                    {total > 0 && timePct > 0 && timePct < 100 && <span title={`Today ${format(today, 'dd/MM/yyyy')}`} style={{ position: 'absolute', top: -3, left: `calc(${timePct}% - 1px)`, width: 2, height: 12, borderRadius: 1, background: C.text }} />}
                  </div>
                  <div style={{ fontSize: 10, marginTop: 4, fontWeight: 600, color: daysLeft == null ? C.text3 : daysLeft < 0 ? C.red : daysLeft <= 14 ? C.amber : C.text3 }}>
                    {daysLeft == null ? 'No end date' : daysLeft < 0 ? `${-daysLeft} days over` : daysLeft === 0 ? 'Ends today' : `${daysLeft} days left`}
                  </div>
                </td>
                {/* Module */}
                <td style={td}><span style={{ fontWeight: 600 }}>{p.softwareVersion || '—'}</span></td>
                {/* Actions: edit / delete do not open the project */}
                <td style={{ ...td, whiteSpace: 'nowrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 2 }}>
                    {canEdit && <>
                      <IconBtn title="Edit project" onClick={() => onEditFull(p)}><Pencil size={14} /></IconBtn>
                      <IconBtn title="Delete project" danger onClick={() => onDelete(p)}><Trash2 size={14} /></IconBtn>
                    </>}
                    <ArrowRight size={16} color={C.primary} style={{ marginLeft: 4 }} aria-hidden="true" />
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
      style={{ width: 30, height: 30, display: 'grid', placeItems: 'center', borderRadius: 999, border: 0, background: 'transparent', color: C.text3, cursor: 'pointer' }}
      onMouseEnter={(e) => { e.currentTarget.style.background = danger ? C.redBg : C.bg2; e.currentTarget.style.color = danger ? C.red : C.primary; }}
      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = C.text3; }}>
      {children}
    </button>
  );
}
