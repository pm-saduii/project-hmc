import React from 'react';
import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import toast from 'react-hot-toast';
import {
  ArrowRight, CircleDot, ClipboardList, FileSearch, FlaskConical, FolderKanban, Headphones, LayoutGrid, List, Pencil, Rocket, Settings, Trash2,
} from 'lucide-react';
import { useStore } from '../../store';
import { C } from '../Common';
import { fmtDate } from '../../utils';
import { HEALTH_LOOK, healthLevel, projectHealth } from '../../utils/projectHealth';
import type { Project, Task } from '../../types';

const F = 'Poppins, sans-serif';

/** One colour per stage (in stage order), used by the journey, the stepper and the cards. */
const STAGE_COLORS = ['#6366F1', '#0EA5E9', '#F59E0B', '#8B5CF6', '#10B981', '#EC4899', '#14B8A6', '#F97316'];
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

interface Stage { value: string; label: string; color: string }

/**
 * Projects page: a "project journey" infographic across the stages (Project Status) and a card per project
 * with its stage, health, timeline and details that are edited in place (click, type, Enter).
 */
export default function ProjectsBoard({ projects, tasks, canEdit, isMobile, actions, onOpen, onEditFull, onDelete }: {
  projects: Project[]; tasks: Task[]; canEdit: boolean; isMobile: boolean; actions?: React.ReactNode;
  onOpen: (p: Project) => void; onEditFull: (p: Project) => void; onDelete: (p: Project) => void;
}) {
  const masterCodes = useStore((s) => s.masterCodes);
  const updateProject = useStore((s) => s.updateProject);
  const [filter, setFilter] = React.useState<string | null>(null);
  const [view, setView] = React.useState<'board' | 'table'>(() => (localStorage.getItem('hmc-projects-view') === 'table' ? 'table' : 'board'));
  React.useEffect(() => { localStorage.setItem('hmc-projects-view', view); }, [view]);

  // Stages = Project Status (Settings); the standard six until those are loaded.
  const codes = masterCodes.filter((c) => c.codeType === 'project_status' && c.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const stages: Stage[] = (codes.length ? codes.map((c) => ({ value: c.codeValue, label: c.label })) : DEFAULT_STAGES.map((v) => ({ value: v, label: v })))
    .map((s, i) => ({ ...s, color: STAGE_COLORS[i % STAGE_COLORS.length] }));
  const stageIndex = (status: string) => stages.findIndex((s) => s.value === status);

  const tasksBy = React.useMemo(() => {
    const m = new Map<string, Task[]>();
    tasks.forEach((t) => { const l = m.get(t.projectId) || []; l.push(t); m.set(t.projectId, l); });
    return m;
  }, [tasks]);

  const sorted = [...projects].sort((a, b) => (stageIndex(a.status) - stageIndex(b.status)) || String(a.startDate).localeCompare(String(b.startDate)));
  const shown = filter ? sorted.filter((p) => p.status === filter) : sorted;

  const save = async (p: Project, patch: Partial<Project>, what: string) => {
    try { await updateProject(p.id, patch); toast.success(`${what} saved`); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); }
  };

  return (
    <div style={{ padding: isMobile ? '18px 14px' : '24px 32px 32px', fontFamily: F }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 18 }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 800, color: C.text, margin: '0 0 4px' }}>Projects</h2>
          <p style={{ color: C.text2, fontSize: 13, margin: 0 }}>
            {projects.length} projects across {stages.length} stages · click a stage to filter{canEdit ? ', click any detail on a card to edit it' : ''}.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div role="group" aria-label="View" style={{ display: 'inline-flex', border: `1px solid ${C.border}`, borderRadius: 999, overflow: 'hidden', background: C.white }}>
            {([['board', 'Board', <LayoutGrid key="b" size={14} />], ['table', 'Table', <List key="t" size={14} />]] as const).map(([k, label, icon]) => (
              <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 34, padding: '0 14px', border: 0, cursor: 'pointer', fontFamily: F, fontSize: 13, fontWeight: 600,
                  background: view === k ? C.primary : 'transparent', color: view === k ? '#fff' : C.text2 }}>{icon}{label}</button>
            ))}
          </div>
          {actions}
        </div>
      </div>

      <Journey stages={stages} projects={projects} filter={filter} onFilter={setFilter} isMobile={isMobile} onOpen={onOpen} />

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, margin: '20px 0 12px' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>
          {filter ? <>Stage: <span style={{ color: stages.find((s) => s.value === filter)?.color }}>{stages.find((s) => s.value === filter)?.label || filter}</span></> : 'All projects'}
          <span style={{ fontWeight: 400, color: C.text3 }}> · {shown.length}</span>
        </div>
        {filter && <button type="button" onClick={() => setFilter(null)} style={{ border: 0, background: 'transparent', color: C.primary, fontWeight: 600, fontSize: 13, cursor: 'pointer', fontFamily: F }}>Show all</button>}
      </div>

      {shown.length === 0 ? (
        <div style={{ padding: 32, textAlign: 'center', color: C.text3, fontSize: 13, background: C.white, borderRadius: 14, border: `1px dashed ${C.border2}` }}>No projects in this stage.</div>
      ) : view === 'board' ? (
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(340px, 1fr))', gap: 16 }}>
          {shown.map((p) => (
            <ProjectCard key={p.id} project={p} tasks={tasksBy.get(p.id) || []} stages={stages} canEdit={canEdit}
              onOpen={() => onOpen(p)} onEditFull={() => onEditFull(p)} onDelete={() => onDelete(p)} onSave={(patch, what) => save(p, patch, what)} />
          ))}
        </div>
      ) : (
        <ProjectTable projects={shown} tasksBy={tasksBy} stages={stages} canEdit={canEdit} onOpen={onOpen} onEditFull={onEditFull} onDelete={onDelete}
          onSave={(p, patch, what) => save(p, patch, what)} />
      )}
    </div>
  );
}

/* ── Infographic: the project journey across the stages ─────────────────── */
function Journey({ stages, projects, filter, onFilter, isMobile, onOpen }: {
  stages: Stage[]; projects: Project[]; filter: string | null; onFilter: (v: string | null) => void; isMobile: boolean; onOpen: (p: Project) => void;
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
      background: 'linear-gradient(135deg, #2E2A6E 0%, #4338CA 55%, #6366F1 100%)', boxShadow: '0 12px 32px rgba(67, 56, 202, 0.25)',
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
                  background: on ? '#fff' : 'rgb(255 255 255 / 0.1)', color: on ? s.color : '#fff' }}>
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
              const list = projects.filter((p) => p.status === s.value);
              return (
                <div key={s.value} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: ys[i] - 30, minWidth: 0 }}>
                  <button type="button" onClick={() => onFilter(on ? null : s.value)} aria-pressed={on} title={on ? 'Show all projects' : `Show only ${s.label}`}
                    style={{ position: 'relative', width: 60, height: 60, borderRadius: '50%', border: 0, cursor: 'pointer', display: 'grid', placeItems: 'center',
                      background: on ? s.color : '#fff', color: on ? '#fff' : s.color, transition: 'transform 0.15s',
                      boxShadow: on ? `0 0 0 5px rgb(255 255 255 / 0.9), 0 10px 24px rgb(0 0 0 / 0.25)` : '0 8px 20px rgb(0 0 0 / 0.2)',
                      opacity: filter && !on ? 0.7 : 1 }}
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

/* ── One project card ────────────────────────────────────────────────── */
function ProjectCard({ project: p, tasks, stages, canEdit, onOpen, onEditFull, onDelete, onSave }: {
  project: Project; tasks: Task[]; stages: Stage[]; canEdit: boolean;
  onOpen: () => void; onEditFull: () => void; onDelete: () => void; onSave: (patch: Partial<Project>, what: string) => void;
}) {
  const health = projectHealth(tasks);
  const look = HEALTH_LOOK[healthLevel(health, p.startDate)];
  const idx = stages.findIndex((s) => s.value === p.status);
  const stage = stages[idx];
  const accent = stage?.color || p.color || C.primary;

  // Timeline
  const start = toDate(p.startDate); const end = toDate(p.endDate); const today = new Date();
  const total = start && end ? Math.max(1, differenceInCalendarDays(end, start)) : 0;
  const elapsed = start ? differenceInCalendarDays(today, start) : 0;
  const timePct = total ? Math.min(100, Math.max(0, (elapsed / total) * 100)) : 0;
  const daysLeft = end ? differenceInCalendarDays(end, today) : null;

  return (
    <article style={{ background: C.white, borderRadius: 18, border: `1px solid ${C.border}`, boxShadow: '0 4px 18px rgba(15, 23, 42, 0.06)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      {/* Header band in the stage colour */}
      <div style={{ height: 6, background: `linear-gradient(90deg, ${accent}, ${accent}99)` }} />
      <div style={{ padding: '14px 16px 0', display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        {p.logo && p.logo.startsWith('data:image/')
          ? <img src={p.logo} alt="" style={{ width: 44, height: 44, objectFit: 'contain', borderRadius: 12, border: `1px solid ${C.border}`, padding: 3, flexShrink: 0 }} />
          : <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 12, flexShrink: 0, display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 800, color: '#fff', background: `linear-gradient(135deg, ${accent}, ${accent}B3)` }}>{initials(p)}</span>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: C.primary }}>{p.code}</span>
            <EditableText value={p.customerAbbreviation || ''} placeholder="Abbreviation" canEdit={canEdit} onSave={(v) => onSave({ customerAbbreviation: v }, 'Abbreviation')}
              style={{ fontSize: 11, fontWeight: 700, color: accent, background: `${accent}14`, padding: '0 8px', borderRadius: 999 }} />
          </div>
          <EditableText value={p.name} placeholder="Project name" canEdit={canEdit} onSave={(v) => v && onSave({ name: v }, 'Name')}
            style={{ fontSize: 14, fontWeight: 700, color: C.text, lineHeight: 1.3 }} />
          <EditableText value={p.client} placeholder="Client" canEdit={canEdit} onSave={(v) => onSave({ client: v }, 'Client')}
            style={{ fontSize: 12, color: C.text2 }} />
        </div>
        <span style={{ flexShrink: 0, fontSize: 11, fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: look.bg, color: look.fg }} title="Project health (progress vs plan)">{look.label}</span>
      </div>

      {/* Stage stepper: click a step to move the project */}
      <div style={{ padding: '14px 16px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: accent }}>
            {stageIcon(p.status, 14)}{stage?.label || p.status || 'No stage'}
          </span>
          <span style={{ fontSize: 11, color: C.text3 }}>{idx >= 0 ? `Stage ${idx + 1} of ${stages.length}` : ''}</span>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          {stages.map((s, i) => {
            const done = idx >= 0 && i < idx; const cur = i === idx;
            return (
              <button key={s.value} type="button" disabled={!canEdit || cur} title={canEdit && !cur ? `Move to ${s.label}` : s.label}
                onClick={() => onSave({ status: s.value }, `Stage → ${s.label}`)}
                style={{ flex: 1, height: cur ? 8 : 6, borderRadius: 999, border: 0, padding: 0, cursor: canEdit && !cur ? 'pointer' : 'default', alignSelf: 'center',
                  background: cur ? s.color : done ? `${s.color}88` : C.bg2, boxShadow: cur ? `0 0 0 2px ${s.color}33` : 'none', transition: 'transform 0.1s' }}
                onMouseEnter={(e) => { if (canEdit && !cur) e.currentTarget.style.transform = 'scaleY(1.6)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.transform = 'none'; }} />
            );
          })}
        </div>
      </div>

      {/* Progress ring + timeline */}
      <div style={{ padding: '16px 16px 4px', display: 'grid', gridTemplateColumns: '84px 1fr', gap: 14, alignItems: 'center' }}>
        <Ring actual={health.actual} planned={health.planned} color={look.dot} />
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: C.text3, marginBottom: 6 }}>
            <span>Timeline</span>
            <span style={{ fontWeight: 700, color: daysLeft == null ? C.text3 : daysLeft < 0 ? C.red : daysLeft <= 14 ? C.amber : C.text2 }}>
              {daysLeft == null ? 'No end date' : daysLeft < 0 ? `${-daysLeft} days over` : daysLeft === 0 ? 'Ends today' : `${daysLeft} days left`}
            </span>
          </div>
          <div style={{ position: 'relative', height: 8, borderRadius: 999, background: C.bg2 }}>
            <div style={{ position: 'absolute', inset: 0, width: `${timePct}%`, borderRadius: 999, background: `linear-gradient(90deg, ${accent}55, ${accent})` }} />
            {total > 0 && timePct > 0 && timePct < 100 && <span title={`Today ${format(today, 'dd/MM/yyyy')}`} style={{ position: 'absolute', top: -4, left: `calc(${timePct}% - 2px)`, width: 4, height: 16, borderRadius: 2, background: C.text }} />}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, marginTop: 6 }}>
            <EditableDate value={p.startDate} canEdit={canEdit} label="Start" onSave={(v) => onSave({ startDate: v }, 'Start date')} />
            <EditableDate value={p.endDate} canEdit={canEdit} label="Go-live / end" align="right" onSave={(v) => onSave({ endDate: v }, 'End date')} />
          </div>
        </div>
      </div>

      {/* Module + actions */}
      <div style={{ marginTop: 'auto', padding: '12px 16px 14px', display: 'flex', alignItems: 'center', gap: 8, borderTop: `1px solid ${C.border}`, marginInline: 0 }}>
        <span style={{ fontSize: 11, color: C.text3 }}>Module</span>
        {canEdit ? (
          <select value={p.softwareVersion || ''} onChange={(e) => onSave({ softwareVersion: e.target.value as Project['softwareVersion'] }, 'Module')} aria-label="Module"
            style={{ border: 0, background: 'transparent', fontFamily: F, fontSize: 12, fontWeight: 600, color: C.text, cursor: 'pointer', padding: 0 }}>
            <option value="">—</option><option value="Workplaze">Workplaze</option><option value="Humatrix">Humatrix</option>
          </select>
        ) : <span style={{ fontSize: 12, fontWeight: 600, color: C.text }}>{p.softwareVersion || '—'}</span>}
        <span style={{ flex: 1 }} />
        {canEdit && <>
          <IconBtn title="All settings" onClick={onEditFull}><Pencil size={14} /></IconBtn>
          <IconBtn title="Delete project" danger onClick={onDelete}><Trash2 size={14} /></IconBtn>
        </>}
        <button type="button" onClick={onOpen}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 32, padding: '0 12px', borderRadius: 999, border: 0, cursor: 'pointer', fontFamily: F, fontSize: 12, fontWeight: 600, background: C.primaryBg, color: C.primary }}>
          Open <ArrowRight size={14} />
        </button>
      </div>
    </article>
  );
}

/** Progress ring: actual % (filled) with a tick at the planned %. */
function Ring({ actual, planned, color }: { actual: number; planned: number; color: string }) {
  const r = 34; const c = 2 * Math.PI * r;
  const a = Math.min(100, Math.max(0, actual)); const pl = Math.min(100, Math.max(0, planned));
  const tick = (pl / 100) * 2 * Math.PI - Math.PI / 2;
  return (
    <div style={{ position: 'relative', width: 84, height: 84 }} title={`Actual ${actual}% · plan today ${planned}%`}>
      <svg width={84} height={84} viewBox="0 0 84 84" aria-hidden="true">
        <circle cx={42} cy={42} r={r} fill="none" stroke={C.bg2} strokeWidth={8} />
        <circle cx={42} cy={42} r={r} fill="none" stroke={color} strokeWidth={8} strokeLinecap="round"
          strokeDasharray={`${(a / 100) * c} ${c}`} transform="rotate(-90 42 42)" />
        {pl > 0 && <line x1={42 + (r - 7) * Math.cos(tick)} y1={42 + (r - 7) * Math.sin(tick)} x2={42 + (r + 7) * Math.cos(tick)} y2={42 + (r + 7) * Math.sin(tick)} stroke={C.text} strokeWidth={2.5} strokeLinecap="round" />}
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center', lineHeight: 1.1 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 800, color: C.text }}>{actual}%</div>
          <div style={{ fontSize: 10, color: C.text3 }}>plan {planned}%</div>
        </div>
      </div>
    </div>
  );
}

function IconBtn({ title, onClick, danger, children }: { title: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick}
      style={{ width: 30, height: 30, display: 'grid', placeItems: 'center', borderRadius: 999, border: 0, background: 'transparent', color: C.text3, cursor: 'pointer' }}
      onMouseEnter={(e) => { e.currentTarget.style.background = danger ? C.redBg : C.bg2; e.currentTarget.style.color = danger ? C.red : C.primary; }}
      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = C.text3; }}>
      {children}
    </button>
  );
}

/* ── In-place editing ───────────────────────────────────────────────── */
/** Text that becomes an input on click; Enter or leaving the field saves, Esc cancels. */
function EditableText({ value, placeholder, canEdit, onSave, style }: {
  value: string; placeholder: string; canEdit: boolean; onSave: (v: string) => void; style?: React.CSSProperties;
}) {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);
  const commit = () => { setEditing(false); const v = draft.trim(); if (v !== (value || '').trim()) onSave(v); };
  if (editing) {
    return (
      <input autoFocus value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setDraft(value); setEditing(false); } }}
        style={{ ...style, display: 'block', width: '100%', boxSizing: 'border-box', border: `1.5px solid ${C.primary}`, borderRadius: 8, padding: '2px 6px', outline: 'none', fontFamily: F, background: C.white }} />
    );
  }
  return (
    <span role={canEdit ? 'button' : undefined} tabIndex={canEdit ? 0 : undefined} title={canEdit ? `Click to edit ${placeholder.toLowerCase()}` : undefined}
      onClick={() => canEdit && setEditing(true)} onKeyDown={(e) => { if (canEdit && e.key === 'Enter') setEditing(true); }}
      style={{ ...style, display: style?.display ?? 'block', cursor: canEdit ? 'text' : 'default', borderRadius: 6, overflowWrap: 'anywhere', color: value ? style?.color : C.text3 }}
      onMouseEnter={(e) => { if (canEdit) e.currentTarget.style.boxShadow = `inset 0 -1px 0 ${C.border2}`; }}
      onMouseLeave={(e) => { e.currentTarget.style.boxShadow = 'none'; }}>
      {value || (canEdit ? `+ ${placeholder}` : '—')}
    </span>
  );
}

/** A date that opens a date picker on click and saves when picked. */
function EditableDate({ value, canEdit, label, align = 'left', onSave }: { value: string; canEdit: boolean; label: string; align?: 'left' | 'right'; onSave: (v: string) => void }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', alignItems: align === 'right' ? 'flex-end' : 'flex-start', fontSize: 10, color: C.text3, minWidth: 0 }}>
      {label}
      {canEdit ? (
        <input type="date" value={(value || '').slice(0, 10)} onChange={(e) => { if (e.target.value && e.target.value !== value) onSave(e.target.value); }}
          aria-label={label} style={{ border: 0, padding: 0, background: 'transparent', fontFamily: F, fontSize: 12, fontWeight: 600, color: C.text, cursor: 'pointer', textAlign: align, maxWidth: 130 }} />
      ) : <span style={{ fontSize: 12, fontWeight: 600, color: C.text }}>{fmtDate(value) || '—'}</span>}
    </label>
  );
}

/* ── Table view (same in-place editing) ─────────────────────────────── */
function ProjectTable({ projects, tasksBy, stages, canEdit, onOpen, onEditFull, onDelete, onSave }: {
  projects: Project[]; tasksBy: Map<string, Task[]>; stages: Stage[]; canEdit: boolean;
  onOpen: (p: Project) => void; onEditFull: (p: Project) => void; onDelete: (p: Project) => void; onSave: (p: Project, patch: Partial<Project>, what: string) => void;
}) {
  const th: React.CSSProperties = { textAlign: 'left', padding: '10px 12px', fontSize: 11, fontWeight: 700, color: C.text2, background: '#F8FAFC', borderBottom: `1px solid ${C.border}`, whiteSpace: 'nowrap' };
  const td: React.CSSProperties = { padding: '8px 12px', fontSize: 13, color: C.text, borderBottom: `1px solid ${C.border}`, verticalAlign: 'middle' };
  return (
    <div style={{ overflowX: 'auto', background: C.white, borderRadius: 14, border: `1px solid ${C.border}` }}>
      <table style={{ width: '100%', minWidth: 980, borderCollapse: 'collapse', fontFamily: F }}>
        <thead><tr>{['Project', 'Name', 'Client', 'Stage', 'Health', 'Start', 'End', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
        <tbody>
          {projects.map((p) => {
            const h = projectHealth(tasksBy.get(p.id) || []);
            const look = HEALTH_LOOK[healthLevel(h, p.startDate)];
            const st = stages.find((s) => s.value === p.status);
            return (
              <tr key={p.id}>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>
                  <button type="button" onClick={() => onOpen(p)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: 0, background: 'transparent', padding: 0, cursor: 'pointer', fontFamily: F, fontSize: 13, fontWeight: 700, color: C.primary }}>
                    <FolderKanban size={14} color={st?.color || C.primary} />{p.code}
                  </button>
                  <EditableText value={p.customerAbbreviation || ''} placeholder="Abbreviation" canEdit={canEdit} onSave={(v) => onSave(p, { customerAbbreviation: v }, 'Abbreviation')} style={{ fontSize: 11, color: C.text3 }} />
                </td>
                <td style={td}><EditableText value={p.name} placeholder="Project name" canEdit={canEdit} onSave={(v) => v && onSave(p, { name: v }, 'Name')} style={{ fontWeight: 600 }} /></td>
                <td style={td}><EditableText value={p.client} placeholder="Client" canEdit={canEdit} onSave={(v) => onSave(p, { client: v }, 'Client')} style={{ color: C.text2 }} /></td>
                <td style={td}>
                  {canEdit ? (
                    <select value={p.status} onChange={(e) => onSave(p, { status: e.target.value }, 'Stage')} aria-label={`${p.code} stage`}
                      style={{ height: 30, border: 0, borderRadius: 999, padding: '0 10px', fontFamily: F, fontSize: 12, fontWeight: 700, cursor: 'pointer', background: `${st?.color || C.text3}1A`, color: st?.color || C.text2 }}>
                      {!st && <option value={p.status}>{p.status || '—'}</option>}
                      {stages.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                  ) : <span style={{ fontSize: 12, fontWeight: 700, color: st?.color || C.text2 }}>{st?.label || p.status}</span>}
                </td>
                <td style={td}><span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: look.bg, color: look.fg, whiteSpace: 'nowrap' }}>{look.label} · {h.actual}%</span></td>
                <td style={td}><EditableDate value={p.startDate} canEdit={canEdit} label="" onSave={(v) => onSave(p, { startDate: v }, 'Start date')} /></td>
                <td style={td}><EditableDate value={p.endDate} canEdit={canEdit} label="" onSave={(v) => onSave(p, { endDate: v }, 'End date')} /></td>
                <td style={{ ...td, whiteSpace: 'nowrap', width: 90 }}>
                  {canEdit && <><IconBtn title="All settings" onClick={() => onEditFull(p)}><Pencil size={14} /></IconBtn><IconBtn title="Delete project" danger onClick={() => onDelete(p)}><Trash2 size={14} /></IconBtn></>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
