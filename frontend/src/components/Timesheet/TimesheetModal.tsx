import React, { useEffect, useMemo, useState } from 'react';
import { addDays, addMonths, addWeeks, eachDayOfInterval, endOfMonth, endOfWeek, format, getDaysInMonth, isSameMonth, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { AnimatePresence, motion } from 'motion/react';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import { CalendarDays, ChevronLeft, ChevronRight, Download, Plus, Trash2 } from 'lucide-react';
import type { TimesheetEntry } from '../../types';
import { timesheetApi } from '../../services/api';
import { useStore } from '../../store';
import { compareProjectCode, fmtDate } from '../../utils';
import { Btn, C, ConfirmModal, FormRow, Input, Modal, ProgressBar, Textarea } from '../Common';

interface Props {
  onClose: () => void;
  /** Render as a page section instead of a popup. */
  inline?: boolean;
}

interface TimesheetDraft {
  workDate: string;
  projectKey: string;
  description: string;
  hours: string;
}

interface ProjectSummaryRow {
  projectKey: string;
  description: string;
  hoursByDay: Record<number, number>;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function displayHours(hours: number): string {
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function summarizeProjects(entries: TimesheetEntry[], firstDay: number, lastDay: number): ProjectSummaryRow[] {
  const grouped = new Map<string, { descriptions: Set<string>; hoursByDay: Record<number, number> }>();
  entries.forEach((entry) => {
    const day = Number(entry.workDate.slice(-2));
    if (day < firstDay || day > lastDay) return;
    const row = grouped.get(entry.projectKey) || { descriptions: new Set<string>(), hoursByDay: {} };
    if (entry.description.trim()) row.descriptions.add(entry.description.trim());
    row.hoursByDay[day] = (row.hoursByDay[day] || 0) + Number(entry.hours);
    grouped.set(entry.projectKey, row);
  });

  return Array.from(grouped, ([projectKey, value]) => ({
    projectKey,
    description: Array.from(value.descriptions).join('; '),
    hoursByDay: value.hoursByDay,
  })).sort((a, b) => a.projectKey.localeCompare(b.projectKey));
}

function sumDayHours(entries: TimesheetEntry[]): Map<string, number> {
  const totals = new Map<string, number>();
  entries.forEach((entry) => totals.set(entry.workDate, (totals.get(entry.workDate) || 0) + Number(entry.hours)));
  return totals;
}

const TARGET_HOURS = 8;
const KEY_COLORS = ['#0C4C7D', '#0D7672', '#D1492D', '#7C3AED', '#B5650F', '#2B8FD6', '#1A6E45', '#BE185D'];
const iso = (d: Date) => format(d, 'yyyy-MM-dd');
const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;
type View = 'month' | 'week';

/**
 * Personal Timesheet (KMS Theme calendar): a month or week of rounded day tiles beside a panel for the
 * selected day. Click a day to see it, then add or edit its entries; project chips filter the calendar.
 */
export default function TimesheetModal({ onClose, inline = false }: Props) {
  const projects = useStore((state) => state.projects);
  const today = iso(new Date());
  const [anchor, setAnchor] = useState(() => new Date());
  const [dir, setDir] = useState(0);
  const [view, setView] = useState<View>('month');
  const [selected, setSelected] = useState(today);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [entries, setEntries] = useState<TimesheetEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState<{ entry: TimesheetEntry | null; date: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const month = startOfMonth(anchor);
  const monthKey = format(month, 'yyyy-MM');
  const daysInMonth = getDaysInMonth(month);
  // The month grid (whole weeks) is loaded; it always contains the selected week too.
  const gridStart = startOfWeek(month);
  const gridEnd = endOfWeek(endOfMonth(month));
  const rangeStart = iso(gridStart);
  const rangeEnd = iso(gridEnd);
  const dailyHours = useMemo(() => sumDayHours(entries), [entries]);
  const monthEntries = useMemo(() => entries.filter((e) => e.workDate.startsWith(monthKey)), [entries, monthKey]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    timesheetApi.getByDateRange(rangeStart, rangeEnd)
      .then(({ data }) => { if (active) setEntries(data); })
      .catch((error: unknown) => {
        if (!active) return;
        const message = error instanceof Error ? error.message : 'Failed to load timesheets';
        setLoadError(message);
        toast.error(message);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [rangeStart, rangeEnd]);

  const entriesByDate = useMemo(() => {
    const grouped = new Map<string, TimesheetEntry[]>();
    entries.forEach((entry) => {
      const current = grouped.get(entry.workDate) || [];
      current.push(entry);
      grouped.set(entry.workDate, current);
    });
    return grouped;
  }, [entries]);

  const days = useMemo(() => (view === 'month'
    ? eachDayOfInterval({ start: gridStart, end: gridEnd })
    : eachDayOfInterval({ start: startOfWeek(anchor), end: endOfWeek(anchor) })), [view, rangeStart, rangeEnd, anchor]); // eslint-disable-line react-hooks/exhaustive-deps

  // Colour per project key: the project's own colour, else a fixed palette.
  const keyColor = useMemo(() => {
    const map = new Map<string, string>();
    const keys = Array.from(new Set(entries.map((e) => e.projectKey))).sort();
    keys.forEach((key, i) => {
      const project = projects.find((p) => p.customerAbbreviation?.trim() === key || p.code === key);
      map.set(key, project?.color || KEY_COLORS[i % KEY_COLORS.length]);
    });
    return (key: string) => map.get(key) || C.primary;
  }, [entries, projects]);

  const keyTotals = useMemo(() => {
    const totals = new Map<string, number>();
    monthEntries.forEach((e) => totals.set(e.projectKey, (totals.get(e.projectKey) || 0) + Number(e.hours)));
    return [...totals].sort((a, b) => a[0].localeCompare(b[0]));
  }, [monthEntries]);
  const shown = (e: TimesheetEntry) => !hidden.has(e.projectKey);
  const toggleKey = (key: string) => setHidden((cur) => {
    const next = new Set(cur);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  // Working days of this month up to today with less than 8 h.
  const missing = useMemo(() => eachDayOfInterval({ start: month, end: endOfMonth(month) })
    .filter((d) => !isWeekend(d) && iso(d) < today)
    .map((d) => ({ date: iso(d), hours: dailyHours.get(iso(d)) || 0 }))
    .filter((d) => d.hours < TARGET_HOURS), [monthKey, dailyHours, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const monthTotal = monthEntries.reduce((t, e) => t + Number(e.hours), 0);
  const workdaysSoFar = eachDayOfInterval({ start: month, end: endOfMonth(month) }).filter((d) => !isWeekend(d) && iso(d) <= today).length;

  const go = (step: number) => {
    setDir(step);
    const next = view === 'month' ? addMonths(anchor, step) : addWeeks(anchor, step);
    setAnchor(next);
    setSelected(iso(next));
  };
  const goToday = () => { const now = new Date(); setDir(iso(now) < iso(anchor) ? -1 : 1); setAnchor(now); setSelected(today); };
  const pick = (d: Date) => {
    const key = iso(d);
    setSelected(key);
    if (!isSameMonth(d, anchor) || view === 'week') { setDir(key < iso(anchor) ? -1 : 1); setAnchor(d); }
  };
  const onGridKey = (event: React.KeyboardEvent) => {
    const step = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: view === 'month' ? -7 : 0, ArrowDown: view === 'month' ? 7 : 0 } as Record<string, number>)[event.key];
    if (step) { event.preventDefault(); pick(addDays(parseISO(selected), step)); return; }
    if (event.key === 'Enter') { event.preventDefault(); setEditing({ entry: null, date: selected }); }
  };

  const saveEntry = async (draft: TimesheetDraft, entry: TimesheetEntry | null) => {
    const hours = Number(draft.hours);
    if (!draft.projectKey.trim() || !draft.description.trim() || !draft.workDate || !Number.isFinite(hours) || hours <= 0 || hours > 24) {
      toast.error('Please enter a project, a description and valid hours (0–24)');
      return;
    }

    const existingHours = entries
      .filter((item) => item.workDate === draft.workDate && item.id !== entry?.id)
      .reduce((total, item) => total + Number(item.hours), 0);
    if (existingHours + hours > 24) {
      toast.error('Total hours for a day cannot exceed 24');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        workDate: draft.workDate,
        projectKey: draft.projectKey.trim(),
        description: draft.description.trim(),
        hours,
      };
      const { data } = entry
        ? await timesheetApi.update(entry.id, payload)
        : await timesheetApi.create(payload);
      setEntries((current) => entry
        ? current.map((item) => item.id === data.id ? data : item)
        : [...current, data]);
      setEditing(null);
      toast.success(entry ? 'Timesheet entry updated' : 'Timesheet entry added');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save timesheet');
    } finally {
      setSaving(false);
    }
  };

  const deleteEntry = async (entry: TimesheetEntry): Promise<boolean> => {
    try {
      await timesheetApi.remove(entry.id);
      setEntries((current) => current.filter((item) => item.id !== entry.id));
      setEditing(null);
      toast.success('Timesheet entry deleted');
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete timesheet');
      return false;
    }
  };

  const firstHalfRows = useMemo(() => summarizeProjects(monthEntries, 1, 15), [monthEntries]);
  const secondHalfRows = useMemo(() => summarizeProjects(monthEntries, 16, daysInMonth), [monthEntries, daysInMonth]);

  const exportExcel = () => {
    const workbook = XLSX.utils.book_new();
    const addHalfMonthSheet = (name: string, rows: ProjectSummaryRow[], firstDay: number, lastDay: number) => {
      const dayNumbers = Array.from({ length: lastDay - firstDay + 1 }, (_, index) => firstDay + index);
      const data = [
        ['Project', 'Description', ...dayNumbers.map(String), 'Total Hours'],
        ...rows.map((row) => [
          row.projectKey,
          row.description,
          ...dayNumbers.map((day) => Number((row.hoursByDay[day] || 0).toFixed(2))),
          Number(dayNumbers.reduce((total, day) => total + (row.hoursByDay[day] || 0), 0).toFixed(2)),
        ]),
      ];
      const sheet = XLSX.utils.aoa_to_sheet(data);
      sheet['!cols'] = [{ wch: 20 }, { wch: 48 }, ...dayNumbers.map(() => ({ wch: 9 })), { wch: 14 }];
      XLSX.utils.book_append_sheet(workbook, sheet, name);
    };

    addHalfMonthSheet('Days 1-15', firstHalfRows, 1, Math.min(15, daysInMonth));
    addHalfMonthSheet('Days 16-End', secondHalfRows, 16, daysInMonth);
    XLSX.writeFile(workbook, `timesheet-${monthKey}.xlsx`);
  };

  const projectLabel = (key: string) => {
    const project = projects.find((item) => item.customerAbbreviation?.trim() === key || item.code === key);
    return project ? `${key} · ${project.name}` : key;
  };
  const editedEntry = editing?.entry;
  const period = view === 'month'
    ? format(month, 'MMMM yyyy')
    : `${format(startOfWeek(anchor), 'd MMM')} – ${format(endOfWeek(anchor), 'd MMM yyyy')}`;
  const periodKey = view === 'month' ? `m-${monthKey}` : `w-${iso(startOfWeek(anchor))}`;
  const selDate = parseISO(selected);
  const selEntries = entriesByDate.get(selected) || [];
  const selHours = dailyHours.get(selected) || 0;

  const hoursTag = (d: Date) => {
    const h = dailyHours.get(iso(d)) || 0;
    if (isWeekend(d)) return h ? { text: `${displayHours(h)}h`, tone: 'muted' } : null;
    if (h >= TARGET_HOURS) return { text: `${displayHours(h)}h`, tone: 'ok' };
    if (iso(d) < today) return { text: `${displayHours(h)}/8h`, tone: 'late' };
    return h ? { text: `${displayHours(h)}/8h`, tone: 'muted' } : null;
  };

  const body = (
    <div className="ts" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Toolbar: project filter chips · export · add */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div role="group" aria-label="Filter by project" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
          <button type="button" className="ts-fchip press" aria-pressed={hidden.size === 0} onClick={() => setHidden(new Set())}>All projects</button>
          {keyTotals.length > 0 && <span aria-hidden="true" style={{ width: 1, height: 22, background: C.border2, margin: '0 2px' }} />}
          {keyTotals.map(([key, h]) => (
            <button key={key} type="button" className="ts-fchip press" aria-pressed={!hidden.has(key)} onClick={() => toggleKey(key)} title={projectLabel(key)}>
              <i className="ts-dot" style={{ background: keyColor(key) }} />{key}<span className="ts-fchip__n">{displayHours(h)}h</span>
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Btn small variant="ghost" onClick={exportExcel}><Download size={14} /> Export Excel</Btn>
          <Btn small onClick={() => setEditing({ entry: null, date: selected })}><Plus size={14} /> Add entry</Btn>
        </div>
      </div>

      {loadError && (
        <div role="alert" style={{ padding: 12, borderRadius: 12, color: C.red, background: C.redBg, fontSize: 13 }}>
          Unable to load timesheet: {loadError}
        </div>
      )}

      <div className="ts-grid">
        {/* Calendar card */}
        <section data-card="" aria-label="Calendar" style={{ background: C.white, border: `1px solid ${C.border}`, padding: 18, minWidth: 0 }}>
          <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, minWidth: 0 }}>
              <h2 aria-live="polite" style={{ margin: 0, fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em', color: C.text, whiteSpace: 'nowrap' }}>{period}</h2>
              {loading && <span style={{ fontSize: 11, color: C.text3 }}>Loading…</span>}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div className="ts-seg" role="tablist" aria-label="Calendar view">
                {(['month', 'week'] as View[]).map((v) => (
                  <button key={v} type="button" role="tab" aria-selected={view === v} className="press" onClick={() => { setDir(0); setView(v); setAnchor(selDate); }}>
                    {view === v && <motion.span layoutId="ts-seg-pill" className="ts-seg__pill" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                    <span style={{ position: 'relative' }}>{v === 'month' ? 'Month' : 'Week'}</span>
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button type="button" className="ts-icon press" onClick={() => go(-1)} aria-label={view === 'month' ? 'Previous month' : 'Previous week'}><ChevronLeft size={16} /></button>
                <button type="button" className="ts-today press" onClick={goToday}>Today</button>
                <button type="button" className="ts-icon press" onClick={() => go(1)} aria-label={view === 'month' ? 'Next month' : 'Next week'}><ChevronRight size={16} /></button>
              </div>
            </div>
          </header>

          <div className="ts-dow" aria-hidden="true">{WEEKDAYS.map((d) => <span key={d}>{d}</span>)}</div>
          <div style={{ position: 'relative', overflow: 'hidden', margin: -6, padding: 6 }}>
            <AnimatePresence initial={false} mode="popLayout" custom={dir}>
              <motion.div key={periodKey} custom={dir}
                variants={{ enter: (d: number) => ({ opacity: 0, x: d * 48 }), center: { opacity: 1, x: 0 }, exit: (d: number) => ({ opacity: 0, x: d * -48 }) }}
                initial="enter" animate="center" exit="exit" transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                role="grid" aria-label={period} tabIndex={0} onKeyDown={onGridKey}
                className={view === 'month' ? 'ts-cells' : 'ts-week'}>
                {days.map((d, i) => {
                  const key = iso(d);
                  const all = entriesByDate.get(key) || [];
                  const list = all.filter(shown);
                  const tag = hoursTag(d);
                  const cls = ['ts-day',
                    view === 'month' && !isSameMonth(d, month) ? 'is-out' : '',
                    all.length ? 'has' : '', isWeekend(d) ? 'is-weekend' : '',
                    key === today ? 'is-today' : '', key === selected ? 'is-sel' : ''].filter(Boolean).join(' ');
                  return (
                    <motion.div key={key} role="gridcell" aria-selected={key === selected} className={cls}
                      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35, delay: Math.min(i * 0.008, 0.3), ease: [0.22, 1, 0.36, 1] }}
                      onClick={() => pick(d)} onDoubleClick={() => setEditing({ entry: null, date: key })}
                      title={`${format(d, 'EEE d MMM')} · ${displayHours(dailyHours.get(key) || 0)} h${list.length ? '' : ' · double-click to add'}`}>
                      <div className="ts-day__top">
                        <span className="ts-num">{view === 'week' ? `${format(d, 'EEE')} ${d.getDate()}` : d.getDate()}</span>
                        {tag && <span className={`ts-tag ts-tag--${tag.tone}`}>{tag.text}</span>}
                      </div>
                      {view === 'month' ? (
                        <div className="ts-day__chips">
                          {list.slice(0, 2).map((e) => (
                            <span key={e.id} className="ts-chip"><i className="ts-dot" style={{ background: keyColor(e.projectKey) }} /><span className="ts-chip__t">{e.projectKey}</span><b>{displayHours(Number(e.hours))}</b></span>
                          ))}
                          {list.length > 2 && <span className="ts-more">+{list.length - 2} more</span>}
                        </div>
                      ) : (
                        <div className="ts-week__list">
                          {list.map((e) => (
                            <button key={e.id} type="button" className="ts-block lift" style={{ borderLeftColor: keyColor(e.projectKey) }}
                              onClick={(ev) => { ev.stopPropagation(); setSelected(key); setEditing({ entry: e, date: key }); }}>
                              <span className="ts-block__h"><b>{e.projectKey}</b><span>{displayHours(Number(e.hours))} h</span></span>
                              <span className="ts-block__d">{e.description}</span>
                            </button>
                          ))}
                          <button type="button" className="ts-add press" onClick={(ev) => { ev.stopPropagation(); setSelected(key); setEditing({ entry: null, date: key }); }}>
                            <Plus size={13} /> Add
                          </button>
                        </div>
                      )}
                    </motion.div>
                  );
                })}
              </motion.div>
            </AnimatePresence>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginTop: 12, fontSize: 11, color: C.text2 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span className="ts-tag ts-tag--ok">8h</span>Complete</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span className="ts-tag ts-tag--late">5/8h</span>Working day under 8 h</span>
            <span style={{ marginLeft: 'auto', color: C.text3 }}>Click a day to see it · double-click to add · arrow keys move</span>
          </div>
        </section>

        {/* Selected day */}
        <aside data-card="" aria-label="Selected day" style={{ background: C.white, border: `1px solid ${C.border}`, padding: 18, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: C.text3 }}>{selected === today ? 'Today' : format(selDate, 'EEEE')}</div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: C.text }}>{fmtDate(selected)}</h3>
              <button type="button" className="ts-icon press" aria-label="Add an entry on this day" title="Add an entry on this day" onClick={() => setEditing({ entry: null, date: selected })}><Plus size={16} /></button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10 }}>
              <div style={{ flex: 1 }}><ProgressBar value={(selHours / TARGET_HOURS) * 100} color={selHours >= TARGET_HOURS ? C.green : C.primary} height={8} /></div>
              <span style={{ fontSize: 12, fontWeight: 700, color: selHours >= TARGET_HOURS ? C.green : C.text2, whiteSpace: 'nowrap' }}>
                {isWeekend(selDate) ? `${displayHours(selHours)} h · Weekend` : `${displayHours(selHours)} / 8 h`}
              </span>
            </div>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.ul key={selected} className="ts-list" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.22 }}>
              {selEntries.length === 0 ? (
                <li className="ts-empty">
                  <CalendarDays size={22} color={C.text3} />
                  <span>Nothing logged on this day.</span>
                  <Btn small onClick={() => setEditing({ entry: null, date: selected })}><Plus size={13} /> Add entry</Btn>
                </li>
              ) : selEntries.map((e) => (
                <li key={e.id}>
                  <button type="button" className="ts-row lift" onClick={() => setEditing({ entry: e, date: selected })} title="Click to edit">
                    <i className="ts-bar" style={{ background: keyColor(e.projectKey) }} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <b style={{ display: 'block', fontSize: 13, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{projectLabel(e.projectKey)}</b>
                      <span style={{ display: 'block', fontSize: 12, color: C.text2, overflowWrap: 'anywhere' }}>{e.description}</span>
                    </span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: C.text, whiteSpace: 'nowrap' }}>{displayHours(Number(e.hours))} h</span>
                  </button>
                </li>
              ))}
            </motion.ul>
          </AnimatePresence>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div className="ts-stat"><span>This month</span><b>{displayHours(monthTotal)} h</b></div>
            <div className="ts-stat"><span>Days complete</span><b>{workdaysSoFar - missing.length} / {workdaysSoFar}</b></div>
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>Missing hours</span>
              {missing.length > 0 && <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: C.redBg, color: C.red }}>{missing.length}</span>}
            </div>
            {missing.length === 0 ? (
              <div style={{ fontSize: 12, color: C.green }}>Every working day so far has 8 h. Nice.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {missing.slice(0, 6).map((m) => (
                  <button key={m.date} type="button" className="ts-late press" onClick={() => pick(parseISO(m.date))}>
                    <span>{format(parseISO(m.date), 'EEE d MMM')}</span>
                    <b>{displayHours(m.hours)} / 8 h</b>
                  </button>
                ))}
                {missing.length > 6 && <span style={{ fontSize: 11, color: C.text3, paddingLeft: 10 }}>and {missing.length - 6} more</span>}
              </div>
            )}
          </div>
        </aside>
      </div>

      <section data-card="" style={{ background: C.white, border: `1px solid ${C.border}`, padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0, color: C.text, fontSize: 16 }}>
            <CalendarDays size={17} /> Monthly Summary · {format(month, 'MMMM yyyy')}
          </h3>
          <span style={{ fontSize: 11, color: C.text2 }}>Daily hours by project</span>
        </div>
        <HalfMonthSummary title={`Days 1–15 ${format(month, 'MMMM')}`} rows={firstHalfRows} firstDay={1} lastDay={Math.min(15, daysInMonth)} />
        <HalfMonthSummary title={`Days 16–${daysInMonth} ${format(month, 'MMMM')}`} rows={secondHalfRows} firstDay={16} lastDay={daysInMonth} />
      </section>

      {editing && (
        <TimesheetEntryModal
          entry={editing.entry}
          date={editing.date}
          projectKeys={Array.from(new Set([...projects].sort(compareProjectCode).map((project) => project.customerAbbreviation.trim()).filter(Boolean)))}
          saving={saving}
          onClose={() => setEditing(null)}
          onSave={(draft) => saveEntry(draft, editing.entry)}
          onDelete={editedEntry ? () => deleteEntry(editedEntry) : undefined}
        />
      )}
    </div>
  );

  if (inline) {
    return (
      <div style={{ maxWidth: 1600, margin: '0 auto', fontFamily: 'Poppins, sans-serif' }}>
        <div style={{ marginBottom: 14 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: C.text }}>Timesheet</h1>
          <p style={{ margin: '2px 0 0', fontSize: 13, color: C.text2 }}>Log your hours for each working day (8 h a day).</p>
        </div>
        {body}
      </div>
    );
  }
  return (
    <Modal title="Personal Timesheet" onClose={onClose} width={1400} height="92vh" closeOnBackdrop={false} contentStyle={{ background: C.bg }}>
      {body}
    </Modal>
  );
}

function HalfMonthSummary({
  title,
  rows,
  firstDay,
  lastDay,
}: {
  title: string;
  rows: ProjectSummaryRow[];
  firstDay: number;
  lastDay: number;
}) {
  const dayNumbers = Array.from({ length: Math.max(0, lastDay - firstDay + 1) }, (_, index) => firstDay + index);
  return (
    <section style={{ border: `1px solid ${C.border}`, borderRadius: 14, overflow: 'hidden', flex: '0 0 auto', background: C.white }}>
      <div style={{ padding: '10px 12px', background: '#F8FAFC', color: C.text, fontWeight: 700, fontSize: 13 }}>{title}</div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', minWidth: 600, borderCollapse: 'collapse', fontSize: 11 }}>
          <thead>
            <tr>
              <th style={summaryHeaderStyle}>Project</th>
              <th style={{ ...summaryHeaderStyle, minWidth: 220 }}>Description</th>
              {dayNumbers.map((day) => <th key={day} style={{ ...summaryHeaderStyle, minWidth: 34, textAlign: 'center' }}>{day}</th>)}
              <th style={{ ...summaryHeaderStyle, minWidth: 58, textAlign: 'center' }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const total = dayNumbers.reduce((sum, day) => sum + (row.hoursByDay[day] || 0), 0);
              return (
                <tr key={row.projectKey}>
                  <td style={{ ...summaryCellStyle, fontWeight: 700, whiteSpace: 'nowrap' }}>{row.projectKey}</td>
                  <td title={row.description} style={{ ...summaryCellStyle, width: 280, minWidth: 220, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                    {row.description}
                  </td>
                  {dayNumbers.map((day) => (
                    <td key={day} style={{ ...summaryCellStyle, textAlign: 'center' }}>
                      {row.hoursByDay[day] ? displayHours(row.hoursByDay[day]) : '–'}
                    </td>
                  ))}
                  <td style={{ ...summaryCellStyle, textAlign: 'center', fontWeight: 700 }}>{displayHours(total)}</td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr><td colSpan={dayNumbers.length + 3} style={{ ...summaryCellStyle, textAlign: 'center', color: C.text3 }}>No entries in this period</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TimesheetEntryModal({
  entry,
  date,
  projectKeys,
  saving,
  onClose,
  onSave,
  onDelete,
}: {
  entry: TimesheetEntry | null;
  date: string;
  projectKeys: string[];
  saving: boolean;
  onClose: () => void;
  onSave: (draft: TimesheetDraft) => Promise<void>;
  onDelete?: () => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<TimesheetDraft>({
    workDate: entry?.workDate || date,
    projectKey: entry?.projectKey || '',
    description: entry?.description || '',
    hours: entry ? String(entry.hours) : '',
  });
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setDraft({
      workDate: entry?.workDate || date,
      projectKey: entry?.projectKey || '',
      description: entry?.description || '',
      hours: entry ? String(entry.hours) : '',
    });
  }, [entry, date]);

  const update = (key: keyof TimesheetDraft, value: string) => setDraft((current) => ({ ...current, [key]: value }));

  const handleDelete = async () => {
    if (!onDelete) return;
    setDeleting(true);
    try {
      if (await onDelete()) setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal title={entry ? 'Edit Timesheet Entry' : 'Add Timesheet Entry'} onClose={onClose} width={560} closeOnBackdrop={false}>
      <FormRow label="Date" required>
        <Input type="date" value={draft.workDate} onChange={(value) => update('workDate', value)} />
      </FormRow>
      <FormRow label="Project Key (Customer Abbreviation)" required>
        <Input
          value={draft.projectKey}
          onChange={(value) => update('projectKey', value)}
          placeholder="Select or type a customer abbreviation"
          list="timesheet-project-keys"
        />
        <datalist id="timesheet-project-keys">
          {projectKeys.map((key) => <option key={key} value={key} />)}
        </datalist>
      </FormRow>
      <FormRow label="Description" required>
        <Textarea value={draft.description} onChange={(value) => update('description', value)} rows={3} placeholder="What did you work on?" />
      </FormRow>
      <FormRow label="Hours" required>
        <Input
          type="number"
          value={draft.hours}
          onChange={(value) => update('hours', value)}
          placeholder="e.g. 2 or 7.5"
          style={{ maxWidth: 180 }}
        />
      </FormRow>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 18 }}>
        {onDelete ? (
          <Btn variant="danger" disabled={saving || deleting} onClick={() => setConfirmDelete(true)}><Trash2 size={14} /> Delete</Btn>
        ) : <span />}
        <div style={{ display: 'flex', gap: 8 }}>
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn disabled={saving || deleting} onClick={() => onSave(draft)}>
            <Plus size={14} /> {saving ? 'Saving…' : 'Save'}
          </Btn>
        </div>
      </div>
      {confirmDelete && (
        <ConfirmModal
          message={`Delete the timesheet entry for ${entry?.workDate}?`}
          onConfirm={() => { void handleDelete(); }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </Modal>
  );
}

const summaryHeaderStyle: React.CSSProperties = {
  padding: '7px 8px',
  borderBottom: `1px solid ${C.border}`,
  background: '#F8FAFC',
  color: C.text2,
  fontWeight: 700,
  whiteSpace: 'nowrap',
};

const summaryCellStyle: React.CSSProperties = {
  padding: '7px 8px',
  borderBottom: `1px solid ${C.border}`,
  color: C.text,
  verticalAlign: 'top',
};
