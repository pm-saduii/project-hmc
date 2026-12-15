import React, { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Plus, Trash2 } from 'lucide-react';
import type { TimesheetEntry } from '../../types';
import { Btn, C, ConfirmModal, FormRow, Input, Modal, Textarea } from '../Common';

/* Timesheet helpers and the dialogs/summary used by TimesheetModal. */
export interface TimesheetDraft {
  workDate: string;
  projectKey: string;
  description: string;
  hours: string;
}

export interface ProjectSummaryRow {
  projectKey: string;
  description: string;
  hoursByDay: Record<number, number>;
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function displayHours(hours: number): string {
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

export function summarizeProjects(entries: TimesheetEntry[], firstDay: number, lastDay: number): ProjectSummaryRow[] {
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

export function sumDayHours(entries: TimesheetEntry[]): Map<string, number> {
  const totals = new Map<string, number>();
  entries.forEach((entry) => totals.set(entry.workDate, (totals.get(entry.workDate) || 0) + Number(entry.hours)));
  return totals;
}

export const TARGET_HOURS = 8;
export const KEY_COLORS = ['#0C4C7D', '#0D7672', '#D1492D', '#7C3AED', '#B5650F', '#2B8FD6', '#1A6E45', '#BE185D'];
export const iso = (d: Date) => format(d, 'yyyy-MM-dd');
export const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;
export type View = 'month' | 'week';

export function HalfMonthSummary({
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
    <section className="border border-line rounded-[14px] overflow-hidden flex-[0_0_auto] bg-white">
      <div className="py-2.5 px-3 bg-[#F8FAFC] text-ink font-bold text-[13px]">{title}</div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-[11px]" style={{ borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={summaryHeaderStyle}>Project</th>
              <th className="min-w-[220px]" style={{ ...summaryHeaderStyle }}>Description</th>
              {dayNumbers.map((day) => <th key={day} className="min-w-[34px] text-center" style={{ ...summaryHeaderStyle }}>{day}</th>)}
              <th className="min-w-[58px] text-center" style={{ ...summaryHeaderStyle }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const total = dayNumbers.reduce((sum, day) => sum + (row.hoursByDay[day] || 0), 0);
              return (
                <tr key={row.projectKey}>
                  <td className="font-bold whitespace-nowrap" style={{ ...summaryCellStyle }}>{row.projectKey}</td>
                  <td title={row.description} className="w-[280px] min-w-[220px] whitespace-normal [overflow-wrap:anywhere]" style={{ ...summaryCellStyle }}>
                    {row.description}
                  </td>
                  {dayNumbers.map((day) => (
                    <td key={day} className="text-center" style={{ ...summaryCellStyle }}>
                      {row.hoursByDay[day] ? displayHours(row.hoursByDay[day]) : '–'}
                    </td>
                  ))}
                  <td className="text-center font-bold" style={{ ...summaryCellStyle }}>{displayHours(total)}</td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr><td colSpan={dayNumbers.length + 3} className="text-center text-ink-3" style={{ ...summaryCellStyle }}>No entries in this period</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function TimesheetEntryModal({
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
      <div className="flex items-center justify-between gap-2.5 mt-[18px]">
        {onDelete ? (
          <Btn variant="danger" disabled={saving || deleting} onClick={() => setConfirmDelete(true)}><Trash2 size={14} /> Delete</Btn>
        ) : <span />}
        <div className="flex gap-2">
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

export const summaryHeaderStyle: React.CSSProperties = {
  padding: '7px 8px',
  borderBottom: `1px solid ${C.border}`,
  background: '#F8FAFC',
  color: C.text2,
  fontWeight: 700,
  whiteSpace: 'nowrap',
};

export const summaryCellStyle: React.CSSProperties = {
  padding: '7px 8px',
  borderBottom: `1px solid ${C.border}`,
  color: C.text,
  verticalAlign: 'top',
};
