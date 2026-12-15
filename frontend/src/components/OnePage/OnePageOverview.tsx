import React from 'react';
import { addMonths, differenceInCalendarDays, format, isValid, parseISO, startOfMonth, endOfMonth } from 'date-fns';
import { CheckCircle2, LayoutGrid, CalendarRange } from 'lucide-react';
import { C } from '../Common';
import { fmtDate } from '../../utils';
import { HEALTH_LOOK, healthLevel, projectHealth } from '../../utils/projectHealth';
import { currentPhase, methodologyApi, type MethodPhase, type PhaseGate } from '../../services/methodology';
import { memberApi, taskApi } from '../../services/api';
import { phaseColor, phaseIcon } from '../Methodology/MethodBoard';
import type { Member, Project, Task } from '../../types';

const F = 'Poppins, sans-serif';
const toDate = (v?: string | null) => { if (!v) return null; const d = parseISO(String(v).slice(0, 10)); return isValid(d) ? d : null; };

/** Project Manager(s) of a project: the internal members whose role says so (a project can have two). */
const pmOf = (members: Member[], projectId: string) =>
  members.filter((m) => m.projectId === projectId && m.type !== 'client' && /project\s*manager|^pm$/i.test(`${m.role || ''}`.trim()))
    .map((m) => m.name).filter(Boolean).join(', ');

/**
 * One Page home (/one-page): every running project at a glance.
 *  1. Methodology board — a column per methodology phase, each project in the phase it is in now.
 *  2. Overall plan — one bar per project from its start to its end, with the PM and the dates.
 * Clicking a project opens its One Page.
 */
export default function OnePageOverview({ projects, onOpen }: { projects: Project[]; onOpen: (p: Project) => void }) {
  const [phases, setPhases] = React.useState<MethodPhase[]>([]);
  const [gates, setGates] = React.useState<PhaseGate[]>([]);
  const [members, setMembers] = React.useState<Member[]>([]);
  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [loading, setLoading] = React.useState(true);

  // Loaded here (not through the store) so the project open in other screens keeps its own data.
  React.useEffect(() => {
    let alive = true;
    void Promise.allSettled([methodologyApi.load(), methodologyApi.allGates(), memberApi.getByProject(), taskApi.getByProject()]).then(([m, g, mb, t]) => {
      if (!alive) return;
      if (m.status === 'fulfilled') setPhases(m.value.phases.filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder));
      if (g.status === 'fulfilled') setGates(g.value);
      if (mb.status === 'fulfilled') setMembers(mb.value.data);
      if (t.status === 'fulfilled') setTasks(t.value.data);
      setLoading(false);
    });
    return () => { alive = false; };
  }, []);

  const tasksBy = React.useMemo(() => {
    const m = new Map<string, Task[]>();
    tasks.forEach((t) => { const l = m.get(t.projectId) || []; l.push(t); m.set(t.projectId, l); });
    return m;
  }, [tasks]);
  const info = (p: Project) => {
    const h = projectHealth(tasksBy.get(p.id) || []);
    return { h, look: HEALTH_LOOK[healthLevel(h, p.startDate)], pm: pmOf(members, p.id) };
  };

  const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.border}`, borderRadius: 14, padding: 18, minWidth: 0 };
  const h2: React.CSSProperties = { margin: 0, fontSize: 16, fontWeight: 700, color: C.text, display: 'flex', alignItems: 'center', gap: 8 };

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, fontFamily: F, color: C.text }}>
      <div>
        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', color: C.text2 }}>ONE PAGE · ALL PROJECTS</div>
        <h1 style={{ margin: '4px 0 2px', fontSize: 20, fontWeight: 800 }}>Portfolio overview</h1>
        <div style={{ fontSize: 13, color: C.text2 }}>{projects.length} running projects · click a project to open its One Page</div>
      </div>

      <section data-card="" style={card} aria-label="Projects by methodology phase">
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
          <h2 style={h2}><LayoutGrid size={16} color={C.text3} />Projects by methodology phase</h2>
          <span style={{ fontSize: 11, color: C.text3 }}>Phase = first phase whose gate is not passed yet</span>
        </div>
        {loading ? <div style={{ fontSize: 13, color: C.text2 }}>Loading…</div> : (
          <Board phases={phases} gates={gates} projects={projects} info={info} onOpen={onOpen} />
        )}
      </section>

      <section data-card="" style={card} aria-label="Overall plan">
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 12 }}>
          <h2 style={h2}><CalendarRange size={16} color={C.text3} />Overall plan</h2>
          <span style={{ fontSize: 11, color: C.text3 }}>Project start → end date · fill = progress · line = today</span>
        </div>
        {loading ? <div style={{ fontSize: 13, color: C.text2 }}>Loading…</div> : <Plan projects={projects} info={info} onOpen={onOpen} />}
      </section>
    </div>
  );
}

type Info = (p: Project) => { h: ReturnType<typeof projectHealth>; look: (typeof HEALTH_LOOK)[keyof typeof HEALTH_LOOK]; pm: string };

/* ── 1. Kanban: a column per methodology phase ─────────────────────── */
function Board({ phases, gates, projects, info, onOpen }: { phases: MethodPhase[]; gates: PhaseGate[]; projects: Project[]; info: Info; onOpen: (p: Project) => void }) {
  if (!phases.length) return <div style={{ fontSize: 13, color: C.text2 }}>No methodology phases set up (Settings › Methodology).</div>;
  const phaseOf = (p: Project) => currentPhase(phases, gates.filter((g) => g.projectId === p.id));
  const columns = phases.map((ph, i) => ({ key: ph.id, name: ph.name, color: phaseColor(ph, i), Icon: phaseIcon(ph, i), list: projects.filter((p) => phaseOf(p)?.id === ph.id) }));
  const done = projects.filter((p) => !phaseOf(p));
  if (done.length) columns.push({ key: '__done', name: 'All phases passed', color: '#10B981', Icon: CheckCircle2, list: done });
  return (
    <div style={{ display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(210px, 1fr)', gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
      {columns.map((col, i) => (
        <div key={col.key} style={{ display: 'flex', flexDirection: 'column', minWidth: 0, background: '#F8FAFC', borderRadius: 12, border: `1px solid ${C.border}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderBottom: `3px solid ${col.color}` }}>
            <span style={{ width: 28, height: 28, borderRadius: 8, display: 'grid', placeItems: 'center', background: `${col.color}1F`, color: col.color, flexShrink: 0 }}><col.Icon size={16} /></span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 10, fontWeight: 700, color: C.text3 }}>{col.key === '__done' ? 'DONE' : `PHASE ${i + 1}`}</span>
              <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: C.text, lineHeight: 1.25 }}>{col.name}</span>
            </span>
            <span style={{ minWidth: 24, height: 22, padding: '0 7px', borderRadius: 999, display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 800, background: col.list.length ? col.color : C.bg2, color: col.list.length ? '#fff' : C.text3 }}>{col.list.length}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 8, minHeight: 64 }}>
            {col.list.length === 0 && <div style={{ fontSize: 11, color: C.text3, textAlign: 'center', padding: '14px 0' }}>—</div>}
            {col.list.map((p) => {
              const { h, look, pm } = info(p);
              return (
                <button key={p.id} type="button" onClick={() => onOpen(p)} title={`Open the One Page of ${p.code}`}
                  style={{ textAlign: 'left', border: `1px solid ${C.border}`, borderLeft: `4px solid ${col.color}`, borderRadius: 10, background: C.white, padding: '9px 10px', cursor: 'pointer', fontFamily: F, boxShadow: '0 1px 2px rgba(15,23,42,0.05)' }}
                  onMouseEnter={(e) => { e.currentTarget.style.boxShadow = '0 6px 16px rgba(15,23,42,0.12)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.boxShadow = '0 1px 2px rgba(15,23,42,0.05)'; }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: C.primary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.customerAbbreviation || p.code}</span>
                    <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 7px', borderRadius: 999, background: look.bg, color: look.fg, whiteSpace: 'nowrap' }}>{look.label}</span>
                  </div>
                  <div style={{ fontSize: 12, color: C.text, marginTop: 3, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{p.name}</div>
                  <div style={{ fontSize: 11, color: C.text3, marginTop: 3 }}>{p.code}{pm ? ` · PM ${pm}` : ''}</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
                    <span style={{ flex: 1, height: 5, borderRadius: 999, background: C.bg2, overflow: 'hidden' }}>
                      <span style={{ display: 'block', height: '100%', width: `${Math.min(100, h.actual)}%`, background: look.dot }} />
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: C.text2 }}>{h.actual}%</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── 2. Overall plan: one bar per project ──────────────────────────── */
const LEGEND: (keyof typeof HEALTH_LOOK)[] = ['on_track', 'at_risk', 'off_track', 'completed', 'not_started', 'plan_na'];

function Plan({ projects, info, onOpen }: { projects: Project[]; info: Info; onOpen: (p: Project) => void }) {
  const dated = projects.filter((p) => toDate(p.startDate) && toDate(p.endDate));
  if (!dated.length) return <div style={{ fontSize: 13, color: C.text2 }}>No project has start and end dates yet.</div>;
  const first = startOfMonth(new Date(Math.min(...dated.map((p) => toDate(p.startDate)!.getTime()))));
  const last = endOfMonth(new Date(Math.max(...dated.map((p) => toDate(p.endDate)!.getTime()))));
  const months: Date[] = [];
  for (let m = first; m <= last && months.length < 60; m = addMonths(m, 1)) months.push(m);
  const span = Math.max(1, differenceInCalendarDays(last, first) + 1);
  const pct = (d: Date) => Math.min(100, Math.max(0, (differenceInCalendarDays(d, first) / span) * 100));
  const today = new Date();
  const todayPct = today >= first && today <= last ? pct(today) : null;
  // Project | PM with its plan dates under it | the bar gets the rest of the width
  const cols = '220px 200px minmax(480px, 1fr)';
  const head: React.CSSProperties = { fontSize: 10, fontWeight: 700, letterSpacing: '0.05em', color: C.text3, textTransform: 'uppercase', padding: '8px 10px' };
  const cell: React.CSSProperties = { padding: '10px', fontSize: 12, minWidth: 0, borderTop: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', justifyContent: 'center' };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Bar colour = project health */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 11, color: C.text2 }}>
        <span style={{ fontWeight: 700, color: C.text3 }}>Bar colour = project health:</span>
        {LEGEND.map((k) => (
          <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 14, height: 8, borderRadius: 999, background: HEALTH_LOOK[k].dot }} />{HEALTH_LOOK[k].label}
          </span>
        ))}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ width: 2, height: 12, background: '#F59E0B' }} />Today</span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <div style={{ minWidth: 920 }}>
          {/* header */}
          <div style={{ display: 'grid', gridTemplateColumns: cols, alignItems: 'end', background: '#F8FAFC', borderRadius: '10px 10px 0 0' }}>
            <div style={head}>Project</div><div style={head}>Project Manager · Plan</div>
            <div style={{ position: 'relative', height: 30 }}>
              {months.map((m) => (
                <span key={m.toISOString()} style={{ position: 'absolute', left: `${pct(m)}%`, bottom: 6, fontSize: 10, fontWeight: 600, color: C.text3, paddingLeft: 4, borderLeft: `1px solid ${C.border2}`, whiteSpace: 'nowrap' }}>
                  {format(m, months.length > 18 ? 'MMM' : 'MMM yy')}
                </span>
              ))}
            </div>
          </div>
          {/* rows */}
          {projects.map((p) => {
            const s = toDate(p.startDate); const e = toDate(p.endDate);
            const { h, look, pm } = info(p);
            const left = s ? pct(s) : 0; const width = s && e ? Math.max(1, pct(e) - left) : 0;
            return (
              <div key={p.id} role="link" tabIndex={0} onClick={() => onOpen(p)} onKeyDown={(ev) => { if (ev.key === 'Enter') onOpen(p); }} title={`Open the One Page of ${p.code}`}
                style={{ display: 'grid', gridTemplateColumns: cols, cursor: 'pointer' }}
                onMouseEnter={(ev) => { ev.currentTarget.style.background = '#F5F6FF'; }} onMouseLeave={(ev) => { ev.currentTarget.style.background = ''; }}>
                <div style={{ ...cell, boxShadow: `inset 4px 0 0 ${look.dot}` }}>
                  <span style={{ fontWeight: 700, color: C.primary, whiteSpace: 'nowrap' }}>{p.code}{p.customerAbbreviation ? <span style={{ color: C.text2, fontWeight: 600 }}> · {p.customerAbbreviation}</span> : null}</span>
                  <span style={{ color: C.text2, fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={p.name}>{p.name}</span>
                </div>
                {/* PM, then the plan dates under it */}
                <div style={cell}>
                  <span style={{ fontWeight: 600, color: pm ? C.text : C.text3, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{pm || 'No PM'}</span>
                  <span style={{ fontSize: 11, color: C.text2, marginTop: 2, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{fmtDate(p.startDate) || '—'} → {fmtDate(p.endDate) || '—'}</span>
                </div>
                <div style={{ ...cell, position: 'relative', padding: '10px 0' }}>
                  {/* month grid */}
                  {months.map((m) => <span key={m.toISOString()} aria-hidden="true" style={{ position: 'absolute', top: 0, bottom: 0, left: `${pct(m)}%`, borderLeft: `1px dashed ${C.bg2}` }} />)}
                  {todayPct != null && <span aria-hidden="true" title={`Today ${fmtDate(today)}`} style={{ position: 'absolute', top: 0, bottom: 0, left: `${todayPct}%`, width: 2, background: '#F59E0B', zIndex: 2 }} />}
                  {width > 0 ? (
                    <span title={`${fmtDate(p.startDate)} – ${fmtDate(p.endDate)} · ${h.actual}% done · plan ${h.planned}% · ${look.label}`}
                      style={{ position: 'relative', zIndex: 1, marginLeft: `${left}%`, width: `${width}%`, height: 26, borderRadius: 8, background: look.bg, border: `1px solid ${look.dot}`, overflow: 'hidden', display: 'block', boxSizing: 'border-box' }}>
                      {/* done = progress, in the health colour */}
                      <span style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${Math.min(100, h.actual)}%`, background: look.dot }} />
                      {/* plan today */}
                      {h.planned > 0 && h.planned < 100 && <span aria-hidden="true" style={{ position: 'absolute', top: 0, bottom: 0, left: `${h.planned}%`, width: 2, background: C.text, opacity: 0.55 }} />}
                      <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 8, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', color: h.actual >= 18 ? '#fff' : look.fg, textShadow: h.actual >= 18 ? '0 1px 1px rgba(0,0,0,0.25)' : 'none' }}>
                        {h.actual}% · {look.label}
                      </span>
                    </span>
                  ) : <span style={{ fontSize: 11, color: C.text3, paddingLeft: 10 }}>No dates</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
