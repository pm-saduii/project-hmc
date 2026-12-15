import React from 'react';
import { addMonths, differenceInCalendarDays, format, isValid, parseISO, startOfMonth, endOfMonth } from 'date-fns';
import { CheckCircle2, LayoutGrid, CalendarRange } from 'lucide-react';
import { C } from '../Common';
import { fmtDate } from '../../utils';
import { HEALTH_LOOK, healthLevel, projectHealth } from '../../utils/projectHealth';
import { currentPhase, type MethodPhase, type PhaseGate } from '../../services/methodology';
import { memberApi, taskApi } from '../../services/api';
import { phaseColor, phaseIcon } from '../Methodology/MethodBoard';
import type { Member, Project, Task } from '../../types';
import { fetchMethodology, fetchPhaseGates } from '../../queries';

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
    void Promise.allSettled([fetchMethodology(), fetchPhaseGates(), memberApi.getByProject(), taskApi.getByProject()]).then(([m, g, mb, t]) => {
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
    <div className="p-6 flex flex-col gap-4 font-sans text-ink">
      <div>
        <div className="text-[11px] font-bold tracking-[0.06em] text-ink-2">ONE PAGE · ALL PROJECTS</div>
        <h1 className="mt-1 mx-0 mb-0.5 text-[20px] font-extrabold">Portfolio overview</h1>
        <div className="text-[13px] text-ink-2">{projects.length} running projects · click a project to open its One Page</div>
      </div>

      <section data-card="" style={card} aria-label="Projects by methodology phase">
        <div className="flex items-baseline justify-between gap-2 mb-3">
          <h2 style={h2}><LayoutGrid size={16} color={C.text3} />Projects by methodology phase</h2>
          <span className="text-[11px] text-ink-3">Phase = first phase whose gate is not passed yet</span>
        </div>
        {loading ? <div className="text-[13px] text-ink-2">Loading…</div> : (
          <Board phases={phases} gates={gates} projects={projects} info={info} onOpen={onOpen} />
        )}
      </section>

      <section data-card="" style={card} aria-label="Overall plan">
        <div className="flex items-baseline justify-between gap-2 mb-3">
          <h2 style={h2}><CalendarRange size={16} color={C.text3} />Overall plan</h2>
          <span className="text-[11px] text-ink-3">Project start → end date · fill = progress · line = today</span>
        </div>
        {loading ? <div className="text-[13px] text-ink-2">Loading…</div> : <Plan projects={projects} info={info} onOpen={onOpen} />}
      </section>
    </div>
  );
}

type Info = (p: Project) => { h: ReturnType<typeof projectHealth>; look: (typeof HEALTH_LOOK)[keyof typeof HEALTH_LOOK]; pm: string };

/* ── 1. Kanban: a column per methodology phase ─────────────────────── */
function Board({ phases, gates, projects, info, onOpen }: { phases: MethodPhase[]; gates: PhaseGate[]; projects: Project[]; info: Info; onOpen: (p: Project) => void }) {
  if (!phases.length) return <div className="text-[13px] text-ink-2">No methodology phases set up (Settings › Methodology).</div>;
  const phaseOf = (p: Project) => currentPhase(phases, gates.filter((g) => g.projectId === p.id));
  const columns = phases.map((ph, i) => ({ key: ph.id, name: ph.name, color: phaseColor(ph, i), Icon: phaseIcon(ph, i), list: projects.filter((p) => phaseOf(p)?.id === ph.id) }));
  const done = projects.filter((p) => !phaseOf(p));
  if (done.length) columns.push({ key: '__done', name: 'All phases passed', color: '#10B981', Icon: CheckCircle2, list: done });
  return (
    <div className="grid gap-2.5 overflow-x-auto pb-1" style={{ gridAutoFlow: 'column', gridAutoColumns: 'minmax(210px, 1fr)' }}>
      {columns.map((col, i) => (
        <div key={col.key} className="flex flex-col min-w-0 bg-[#F8FAFC] rounded-xl border border-line">
          <div className="flex items-center gap-2 py-2.5 px-3" style={{ borderBottom: `3px solid ${col.color}` }}>
            <span className="w-7 h-7 rounded-lg grid place-items-center shrink-0" style={{ background: `${col.color}1F`, color: col.color }}><col.Icon size={16} /></span>
            <span className="flex-1 min-w-0">
              <span className="block text-[10px] font-bold text-ink-3">{col.key === '__done' ? 'DONE' : `PHASE ${i + 1}`}</span>
              <span className="block text-[13px] font-bold text-ink leading-tight">{col.name}</span>
            </span>
            <span className="min-w-6 h-[22px] py-0 px-[7px] rounded-full grid place-items-center text-[12px] font-extrabold" style={{ background: col.list.length ? col.color : C.bg2, color: col.list.length ? '#fff' : C.text3 }}>{col.list.length}</span>
          </div>
          <div className="flex flex-col gap-2 p-2 min-h-16">
            {col.list.length === 0 && <div className="text-[11px] text-ink-3 text-center py-3.5 px-0">—</div>}
            {col.list.map((p) => {
              const { h, look, pm } = info(p);
              return (
                <button key={p.id} type="button" onClick={() => onOpen(p)} title={`Open the One Page of ${p.code}`}
                  className="text-left border border-line rounded-[10px] bg-white py-[9px] px-2.5 cursor-pointer font-sans shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ borderLeft: `4px solid ${col.color}` }}
                  onMouseEnter={(e) => { e.currentTarget.style.boxShadow = '0 6px 16px rgba(15,23,42,0.12)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.boxShadow = '0 1px 2px rgba(15,23,42,0.05)'; }}>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[12px] font-bold text-brand whitespace-nowrap overflow-hidden text-ellipsis">{p.customerAbbreviation || p.code}</span>
                    <span className="text-[10px] font-bold py-px px-[7px] rounded-full whitespace-nowrap" style={{ background: look.bg, color: look.fg }}>{look.label}</span>
                  </div>
                  <div className="text-[12px] text-ink mt-[3px] leading-[1.3] [overflow-wrap:anywhere]">{p.name}</div>
                  <div className="text-[11px] text-ink-3 mt-[3px]">{p.code}{pm ? ` · PM ${pm}` : ''}</div>
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <span className="flex-1 h-[5px] rounded-full bg-page-2 overflow-hidden">
                      <span className="block h-full" style={{ width: `${Math.min(100, h.actual)}%`, background: look.dot }} />
                    </span>
                    <span className="text-[11px] font-bold text-ink-2">{h.actual}%</span>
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
  if (!dated.length) return <div className="text-[13px] text-ink-2">No project has start and end dates yet.</div>;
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
    <div className="flex flex-col gap-2.5">
      {/* Bar colour = project health */}
      <div className="flex flex-wrap gap-3 text-[11px] text-ink-2">
        <span className="font-bold text-ink-3">Bar colour = project health:</span>
        {LEGEND.map((k) => (
          <span key={k} className="inline-flex items-center gap-[5px]">
            <span className="w-3.5 h-2 rounded-full" style={{ background: HEALTH_LOOK[k].dot }} />{HEALTH_LOOK[k].label}
          </span>
        ))}
        <span className="inline-flex items-center gap-[5px]"><span className="w-0.5 h-3 bg-[#F59E0B]" />Today</span>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[920px]">
          {/* header */}
          <div className="grid items-end bg-[#F8FAFC]" style={{ gridTemplateColumns: cols, borderRadius: '10px 10px 0 0' }}>
            <div style={head}>Project</div><div style={head}>Project Manager · Plan</div>
            <div className="relative h-[30px]">
              {months.map((m) => (
                <span key={m.toISOString()} className="absolute bottom-1.5 text-[10px] font-semibold text-ink-3 pl-1 border-l border-l-line-strong whitespace-nowrap" style={{ left: `${pct(m)}%` }}>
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
                className="grid cursor-pointer" style={{ gridTemplateColumns: cols }}
                onMouseEnter={(ev) => { ev.currentTarget.style.background = '#F5F6FF'; }} onMouseLeave={(ev) => { ev.currentTarget.style.background = ''; }}>
                <div style={{ ...cell, boxShadow: `inset 4px 0 0 ${look.dot}` }}>
                  <span className="font-bold text-brand whitespace-nowrap">{p.code}{p.customerAbbreviation ? <span className="text-ink-2 font-semibold"> · {p.customerAbbreviation}</span> : null}</span>
                  <span className="text-ink-2 text-[11px] whitespace-nowrap overflow-hidden text-ellipsis" title={p.name}>{p.name}</span>
                </div>
                {/* PM, then the plan dates under it */}
                <div style={cell}>
                  <span className="font-semibold leading-[1.35] [overflow-wrap:anywhere]" style={{ color: pm ? C.text : C.text3 }}>{pm || 'No PM'}</span>
                  <span className="text-[11px] text-ink-2 mt-0.5 whitespace-nowrap" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtDate(p.startDate) || '—'} → {fmtDate(p.endDate) || '—'}</span>
                </div>
                <div className="relative py-2.5 px-0" style={{ ...cell }}>
                  {/* month grid */}
                  {months.map((m) => <span key={m.toISOString()} aria-hidden="true" className="absolute top-0 bottom-0 border-l border-l-page-2 border-dashed" style={{ left: `${pct(m)}%` }} />)}
                  {todayPct != null && <span aria-hidden="true" title={`Today ${fmtDate(today)}`} className="absolute top-0 bottom-0 w-0.5 bg-[#F59E0B] z-[2]" style={{ left: `${todayPct}%` }} />}
                  {width > 0 ? (
                    <span title={`${fmtDate(p.startDate)} – ${fmtDate(p.endDate)} · ${h.actual}% done · plan ${h.planned}% · ${look.label}`}
                      className="relative z-[1] h-[26px] rounded-lg overflow-hidden block box-border" style={{ marginLeft: `${left}%`, width: `${width}%`, background: look.bg, border: `1px solid ${look.dot}` }}>
                      {/* done = progress, in the health colour */}
                      <span className="absolute top-0 bottom-0 left-0" style={{ width: `${Math.min(100, h.actual)}%`, background: look.dot }} />
                      {/* plan today */}
                      {h.planned > 0 && h.planned < 100 && <span aria-hidden="true" className="absolute top-0 bottom-0 w-0.5 bg-ink opacity-[0.55]" style={{ left: `${h.planned}%` }} />}
                      <span className="absolute inset-0 flex items-center gap-1.5 pl-2 text-[11px] font-bold whitespace-nowrap" style={{ color: h.actual >= 18 ? '#fff' : look.fg, textShadow: h.actual >= 18 ? '0 1px 1px rgba(0,0,0,0.25)' : 'none' }}>
                        {h.actual}% · {look.label}
                      </span>
                    </span>
                  ) : <span className="text-[11px] text-ink-3 pl-2.5">No dates</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
