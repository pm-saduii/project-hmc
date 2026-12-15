import { cx } from '../../utils/cx';
import { tw } from '../Admin/AdminUi';
import React from 'react';
import { CheckCircle2, Circle, CircleDot, MinusCircle } from 'lucide-react';
import { addMonths, differenceInCalendarDays, format, isValid, parseISO, startOfMonth } from 'date-fns';
import { C } from '../Common';
import { PhaseIconBadge } from '../Methodology/MethodBoard';
import type { MonthlyReportData } from '../../utils/monthlyReport';

/** Colours of the five statuses (same as the External Status report). */
export const STATUS_HEX: Record<string, string> = { Completed: '#2f6fde', 'On Track': '#2e9e6b', 'At Risk': '#e0a100', Delayed: '#d64545', 'Not Started': '#94a3b8' };
const LIGHT: Record<string, string> = { Completed: '#c9d8f6', 'On Track': '#cdeadb', 'At Risk': '#f6e7b8', Delayed: '#f5cfcf', 'Not Started': '#dde4ee' };
const toDate = (v?: string | null) => { if (!v) return null; const d = parseISO(v); return isValid(d) ? d : null; };
const dmy = (v?: string | null) => { const d = toDate(v); return d ? format(d, 'dd/MM/yyyy') : '—'; };

const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.border}`, borderRadius: 12, padding: 18, minWidth: 0 };
const h3: React.CSSProperties = { margin: 0, fontSize: 16, fontWeight: 700, color: C.text };
const legendDot = (color: string, label: string, w = 14) => (
  <span key={label} className="inline-flex items-center gap-1.5"><span className="h-2 rounded" style={{ width: w, background: color }} />{label}</span>
);

/* ── Overall Project Timeline (as in the External report) ─────────────── */
export function PhaseTimeline({ plan, asOf, published }: { plan: NonNullable<MonthlyReportData['phasePlan']>; asOf: string; published: boolean }) {
  const phases = plan.phases.filter((p) => toDate(p.start) && toDate(p.end));
  if (!phases.length) return <section data-card="" style={card}><h3 style={h3}>Overall Project Timeline</h3><div className="text-[13px] text-ink-3 mt-2">No plan dates yet.</div></section>;
  const first = startOfMonth(new Date(Math.min(...phases.map((p) => toDate(p.start)!.getTime()))));
  const last = new Date(Math.max(...phases.map((p) => toDate(p.end)!.getTime())));
  const months: Date[] = [];
  for (let m = first; m <= last && months.length < 36; m = addMonths(m, 1)) months.push(m);
  const end = addMonths(months[months.length - 1], 1);
  const span = end.getTime() - first.getTime();
  const X = (d: Date) => Math.min(100, Math.max(0, ((d.getTime() - first.getTime()) / span) * 100));
  const today = toDate(asOf);
  const todayX = today && today >= first && today <= end ? X(today) : null;
  const grid = '300px 56px 110px 1fr';
  return (
    <section data-card="" style={card}>
      <div className="flex justify-between items-baseline flex-wrap gap-2 mb-2.5">
        <h3 style={h3}>Overall Project Timeline</h3>
        <span className="text-[11px] text-ink-2">Light bar = planned window · solid fill = % completed · yellow line = {published ? 'report date' : 'today'} ({dmy(asOf)})</span>
      </div>
      <div className="overflow-x-auto rounded-[10px] border border-line">
        <div className="min-w-[900px]">
          <div className="grid items-center bg-[#0f2a4a] text-[#cfe0f7] text-[10px] font-bold tracking-[0.07em] min-h-9" style={{ gridTemplateColumns: grid }}>
            <div className="py-0 px-2.5">PHASE</div><div className="text-center">DONE</div><div className="py-0 px-2.5">STATUS</div>
            <div className="relative h-9">
              {months.map((m, i) => (
                <span key={i} className="absolute top-3 text-center font-medium tracking-[0px]" style={{ left: `${X(m)}%`, width: `${X(addMonths(m, 1)) - X(m)}%` }}>
                  {format(m, i === 0 || m.getMonth() === 0 ? "MMM ''yy" : 'MMM')}
                </span>
              ))}
              {todayX != null && <b className="absolute top-0.5 bg-[#ffd34d] text-[#0f2a4a] text-[9px] py-0 px-1.5 rounded-[3px]" style={{ left: `${todayX}%`, transform: 'translateX(-50%)' }}>{published ? 'Report' : 'Today'}</b>}
            </div>
          </div>
          {phases.map((p, i) => {
            const s = toDate(p.start)!; const e = toDate(p.end)!;
            const l = X(s); const w = Math.max(0.6, X(new Date(e.getTime() + 86400000)) - l);
            const color = STATUS_HEX[p.status] || '#94a3b8';
            return (
              <div key={i} className="grid items-center min-h-[38px]" style={{ gridTemplateColumns: grid, borderTop: `1px solid #edf1f6`, background: i % 2 ? '#f7f9fc' : C.white }}>
                <div className="py-1 px-2.5 min-w-0">
                  <div className="text-[12.5px] font-semibold whitespace-nowrap overflow-hidden text-ellipsis" title={p.name}>{p.name}</div>
                  <div className="text-[10px] text-[#8796ab]">{dmy(p.start)} – {dmy(p.end)}{p.owner ? ` · ${p.owner}` : ''}</div>
                </div>
                <div className="text-center font-bold text-[12px]" style={{ color }}>{p.percent}%</div>
                <div className="py-0 px-2.5 text-[11px] text-ink-2 whitespace-nowrap"><span className="inline-block w-[9px] h-[9px] rounded-full mr-[5px]" style={{ background: color }} />{p.status}</div>
                <div className="relative h-[38px]">
                  {months.map((m, k) => <i key={k} className="absolute top-0 bottom-0 border-l border-l-[#e6ecf3]" style={{ left: `${X(m)}%` }} />)}
                  <span className="absolute top-3 h-3.5 rounded-[7px] overflow-hidden" style={{ left: `${l}%`, width: `${w}%`, background: LIGHT[p.status] || '#dde4ee' }}>
                    <span className="block h-full" style={{ width: `${Math.min(100, p.percent)}%`, background: color }} />
                  </span>
                  {todayX != null && <span className="absolute top-0 bottom-0 w-0.5 bg-[#e8b400]" style={{ left: `${todayX}%` }} />}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ── Milestone summary: name, type, due date, done or not ─────────────── */
function MilestoneSummary({ list: all }: { list?: NonNullable<MonthlyReportData['progressChart']>['milestoneList'] }) {
  // Project milestones only (key milestones of the plan); billing milestones are in "Milestones & billing".
  const list = all?.filter((m) => m.group === 'project');
  const th: React.CSSProperties = { textAlign: 'left', padding: '7px 10px', fontSize: 10, fontWeight: 700, letterSpacing: '0.05em', color: C.text2, background: '#F1F5F9', whiteSpace: 'nowrap' };
  const td: React.CSSProperties = { padding: '7px 10px', fontSize: 12, borderTop: `1px solid ${C.border}`, verticalAlign: 'middle' };
  const done = (list || []).filter((m) => m.status === 'Completed').length;
  return (
    <div>
      <div className="flex justify-between items-baseline gap-2 mb-2">
        <div className="text-[11px] font-bold tracking-[0.05em] text-ink-2">MILESTONE SUMMARY</div>
        {list && list.length > 0 && <span className="text-[11px] text-ink-2"><b className="text-ink">{done}</b> of {list.length} done</span>}
      </div>
      {!list ? <div className="text-[13px] text-ink-3">Not in this published report (published before the milestone summary was added).</div>
        : list.length === 0 ? <div className="text-[13px] text-ink-3">No project milestones (mark tasks as Key milestone in Tasks).</div> : (
          <div className="overflow-x-auto border border-line rounded-[10px]">
            <table className="w-full min-w-[560px]" style={{ borderCollapse: 'collapse' }}>
              <thead><tr><th className={tw.th}>Milestone</th><th className={tw.th}>Due date</th><th className={tw.th}>Status</th></tr></thead>
              <tbody>
                {list.map((m, i) => {
                  const isDone = m.status === 'Completed';
                  const hex = STATUS_HEX[m.status] || C.text3;
                  return (
                    <tr key={`${m.name}-${i}`}>
                      <td className={cx(tw.td, '!font-semibold')}>{m.name}</td>
                      <td className={cx(tw.td, '!whitespace-nowrap')} style={{ fontVariantNumeric: 'tabular-nums' }}>{m.due ? format(parseISO(m.due), 'dd/MM/yyyy') : '—'}</td>
                      <td className={cx(tw.td, '!whitespace-nowrap')}>
                        {isDone ? (
                          <span className="inline-flex items-center gap-[5px] text-[11px] font-bold py-0.5 px-[9px] rounded-full bg-[#DBE7FB] text-[#1E4FA8]">✓ Done</span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="text-[11px] font-bold py-0.5 px-[9px] rounded-full bg-page-2 text-ink-2">Not done{m.percent ? ` · ${m.percent}%` : ''}</span>
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: hex }}>
                              <span className="w-2 h-2 rounded-full" style={{ background: hex }} />{m.status}
                            </span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
    </div>
  );
}

/* ── Progress Overview (as in the External report) ───────────────────── */
export function ProgressOverview({ chart }: { chart: NonNullable<MonthlyReportData['progressChart']> }) {
  const { labels, plan, actual } = chart;
  const Wd = 1040, Ht = 250, L = 40, R = 24, T = 18, B = 26, iw = Wd - L - R, ih = Ht - T - B, N = labels.length;
  const x = (i: number) => L + (N <= 1 ? iw / 2 : (i * iw) / (N - 1));
  const y = (v: number) => T + ih - (v / 100) * ih;
  const path = (arr: (number | null)[]) => { let d = ''; let on = false; arr.forEach((v, i) => { if (v == null) { on = false; return; } d += `${on ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `; on = true; }); return d; };
  const gapColor = (g: number) => (g < 0 ? '#d64545' : g > 0 ? '#2e9e6b' : C.text2);
  return (
    <section data-card="" className="flex flex-col gap-4" style={{ ...card }}>
      <div className="flex justify-between items-baseline flex-wrap gap-2">
        <h3 style={h3}>Progress Overview</h3>
        <span className="flex gap-3.5 flex-wrap text-[11px] text-ink-2">
          {legendDot('#9fb8da', 'Plan')}{legendDot('#1b4f8f', 'Actual')}{legendDot('#f5cfcf', 'Behind plan')}{legendDot('#cdeadb', 'Ahead of plan')}
        </span>
      </div>
      {/* overall: plan vs actual by month */}
      <div>
        <div className="text-[11px] font-bold tracking-[0.05em] text-ink-2 mb-1">OVERALL PROGRESS · PLAN VS ACTUAL BY MONTH</div>
        {N === 0 ? <div className="text-[13px] text-ink-3">No plan dates yet.</div> : (<>
          <svg viewBox={`0 0 ${Wd} ${Ht}`} width="100%" className="block" role="img" aria-label="Plan and actual progress by month">
            {[0, 25, 50, 75, 100].map((g) => (
              <g key={g}><line x1={L} x2={Wd - R} y1={y(g)} y2={y(g)} stroke="#e6ecf3" /><text x={L - 6} y={y(g) + 3} fontSize={9} textAnchor="end" fill="#8796ab">{g}%</text></g>
            ))}
            {labels.map((lb, i) => <text key={lb + i} x={x(i)} y={Ht - 8} fontSize={9.5} textAnchor="middle" fill="#5b6b82">{lb}</text>)}
            {actual.map((a, i) => { const p = plan[i]; if (a == null || p == null || a === p) return null;
              return <line key={`g${i}`} x1={x(i)} x2={x(i)} y1={y(p)} y2={y(a)} stroke={a < p ? '#d64545' : '#2e9e6b'} strokeWidth={6} strokeOpacity={0.22} strokeLinecap="round" />; })}
            <path d={path(plan)} fill="none" stroke="#9fb8da" strokeWidth={2.5} strokeDasharray="6 4" />
            <path d={path(actual)} fill="none" stroke="#1b4f8f" strokeWidth={3} />
            {plan.map((p, i) => { if (p == null) return null; const a = actual[i]; const above = a == null || p >= a;
              return (<g key={`p${i}`}><circle cx={x(i)} cy={y(p)} r={3} fill="#fff" stroke="#9fb8da" strokeWidth={2} />
                {!above && p < 8 ? <text x={x(i) + 7} y={y(p) - 3} fontSize={9.5} fill="#6f8bb0">{p}%</text>
                  : <text x={x(i)} y={y(p) + (above ? -8 : 15)} fontSize={9.5} textAnchor="middle" fill="#6f8bb0">{p}%</text>}</g>); })}
            {actual.map((a, i) => { if (a == null) return null; const p = plan[i]; const above = p == null || a > p;
              return (<g key={`a${i}`}><circle cx={x(i)} cy={y(a)} r={4} fill="#1b4f8f" />
                <text x={x(i)} y={y(a) + (above ? -9 : 16)} fontSize={10.5} fontWeight={700} textAnchor="middle" fill="#0f2a4a">{a}%</text></g>); })}
          </svg>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]" style={{ borderCollapse: 'collapse', tableLayout: 'fixed' }}>
              <tbody>
                <tr><td className="w-[70px] font-bold text-[#6f8bb0] py-[3px] px-1.5">Plan</td>{plan.map((v, i) => <td key={i} className="text-center p-[3px]">{v == null ? '–' : `${v}%`}</td>)}</tr>
                <tr className="bg-[#f7f9fc]"><td className="font-bold text-[#0f2a4a] py-[3px] px-1.5">Actual</td>{actual.map((v, i) => <td key={i} className="text-center p-[3px] font-bold">{v == null ? '–' : `${v}%`}</td>)}</tr>
                <tr><td className="font-bold text-ink-2 py-[3px] px-1.5">Gap</td>{actual.map((a, i) => { const p = plan[i]; if (a == null || p == null) return <td key={i} className="text-center p-[3px]">–</td>;
                  const g = a - p; return <td key={i} className="text-center p-[3px] font-bold" style={{ color: gapColor(g) }}>{g > 0 ? '+' : ''}{g}</td>; })}</tr>
              </tbody>
            </table>
          </div>
        </>)}
      </div>
      {/* milestone summary: each key milestone, its due date and whether it is done */}
      <MilestoneSummary list={chart.milestoneList} />
    </section>
  );
}

/* ── Methodology stages with the project checklist of each stage ─────── */
export function MethodologyStages({ stages, asOf, startDate }: { stages: NonNullable<MonthlyReportData['stages']>; asOf: string; startDate: string }) {
  const days = toDate(startDate) && toDate(asOf) ? differenceInCalendarDays(toDate(asOf)!, toDate(startDate)!) : null;
  const LIM = 12;
  return (
    <section data-card="" style={card}>
      <div className="flex justify-between items-baseline flex-wrap gap-2 mb-3">
        <h3 style={h3}>Progress by methodology stage</h3>
        <span className="text-[11px] text-ink-3">Methodology steps of each stage{days != null && days >= 0 ? ` · day ${days + 1} since project start (${dmy(startDate)})` : ''}</span>
      </div>
      <div className="grid grid-cols-[repeat(3,_minmax(0,_1fr))] gap-3">
        {stages.map((st, i) => {
          const done = st.items.filter((x) => x.state === 'done').length;
          const total = st.items.filter((x) => x.state !== 'na').length;
          const pct = total ? Math.round((done / total) * 100) : 0;
          const tone = st.state === 'passed' ? { bg: '#F0FDF4', label: 'Completed', fg: '#047857' } : st.state === 'current' ? { bg: '#F8FAFF', label: 'In progress', fg: '#0A3F68' } : { bg: C.white, label: 'Upcoming', fg: C.text3 };
          return (
            <div key={i} className="rounded-[10px] p-3 flex flex-col gap-2 min-w-0" style={{ border: `1px solid ${st.state === 'current' ? '#B8D3EA' : C.border}`, background: tone.bg }}>
              <div className="flex items-center gap-2">
                <PhaseIconBadge phase={{ icon: st.icon, color: st.color }} index={i} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-bold leading-[1.2]">{String(i + 1).padStart(2, '0')} · {st.name}</div>
                  <div className="text-[10.5px] font-bold" style={{ color: tone.fg }}>{tone.label}{st.noGate ? '' : ''}</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="flex-1 h-1.5 rounded-[3px] bg-page-2 overflow-hidden"><span className="block h-full" style={{ width: `${pct}%`, background: st.state === 'passed' ? C.green : C.primary }} /></span>
                <span className="text-[10.5px] text-ink-2 whitespace-nowrap">{done}/{total} steps</span>
              </div>
              {st.deliverablesTotal > 0 && <div className="text-[10.5px] text-ink-2">Deliverables {st.deliverablesDone}/{st.deliverablesTotal}</div>}
              <div className="flex flex-col gap-[3px]">
                {st.items.length === 0 && <span className="text-[11px] text-ink-3">No steps</span>}
                {st.items.slice(0, LIM).map((it, k) => (
                  <div key={k} className="flex gap-[5px] items-start text-[12px] leading-[1.35]" style={{ color: it.state === 'na' ? C.text3 : it.state === 'upcoming' ? C.text2 : C.text, textDecoration: it.state === 'na' ? 'line-through' : 'none' }}>
                    <span className="shrink-0 mt-px inline-flex">
                      {it.state === 'done' ? <CheckCircle2 size={12} color="#047857" /> : it.state === 'current' ? <CircleDot size={12} color={C.primary} /> : it.state === 'na' ? <MinusCircle size={12} color={C.text3} /> : <Circle size={12} color={C.text3} />}
                    </span>
                    <span>{it.title}</span>
                  </div>
                ))}
                {st.items.length > LIM && <span className="text-[10.5px] text-ink-3">+{st.items.length - LIM} more</span>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
