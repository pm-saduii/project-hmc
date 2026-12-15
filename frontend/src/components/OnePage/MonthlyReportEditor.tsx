import React from 'react';
import { Sparkles } from 'lucide-react';
import { suggestOnePageText } from '../../utils/onePageText';
import { Btn, C, Modal } from '../Common';
import { periodLabel, type MonthlyReportData } from '../../utils/monthlyReport';
import type { MonthlyReport, ReportStatus } from '../../types';
import { AREAS, STATUS_LOOK, statusReason, type AreaKey } from './MonthlyReportView';

const F = 'Poppins, sans-serif';
/** Overall and schedule come from project health (read-only); budget, scope and payment are on track / at risk / delayed. */
const AREA_ONLY: ReportStatus[] = ['on_track', 'at_risk', 'off_track'];

export interface ReportDraft {
  summary: string;
  decisions: string;
  overallStatus: ReportStatus | null;
  scheduleStatus: ReportStatus | null;
  budgetStatus: ReportStatus | null;
  scopeStatus: ReportStatus | null;
  paymentStatus: ReportStatus | null;
}

export function draftFrom(record: MonthlyReport | null): ReportDraft {
  return {
    summary: record?.summary || '',
    decisions: record?.decisions || '',
    // Overall and Schedule follow project health; a value saved earlier is cleared on the next save.
    overallStatus: null,
    scheduleStatus: null,
    budgetStatus: record?.budgetStatus ?? null,
    scopeStatus: record?.scopeStatus ?? null,
    paymentStatus: record?.paymentStatus ?? null,
  };
}

interface Props {
  data: MonthlyReportData;
  record: MonthlyReport | null;
  previousSummary: string;
  busy: boolean;
  onClose: () => void;
  onSave: (draft: ReportDraft) => void;
  onPublish: (draft: ReportDraft) => void;
}

/** PM writes the month's summary, decisions and status by area, then saves or publishes. */
export default function MonthlyReportEditor({ data, record, previousSummary, busy, onClose, onSave, onPublish }: Props) {
  // Saved text wins; a field never saved (empty) starts from the auto draft.
  const suggestion = React.useMemo(() => { try { return suggestOnePageText(data); } catch { return null; } }, [data]);
  const [draft, setDraft] = React.useState<ReportDraft>(() => {
    const d = draftFrom(record);
    return { ...d, summary: d.summary.trim() ? d.summary : suggestion?.summary || '', decisions: d.decisions.trim() ? d.decisions : suggestion?.decisions || '' };
  });
  const [auto, setAuto] = React.useState(() => ({ summary: !record?.summary?.trim() && !!suggestion?.summary, decisions: !record?.decisions?.trim() && !!suggestion?.decisions }));
  const set = <K extends keyof ReportDraft>(key: K, value: ReportDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    if (key === 'summary' || key === 'decisions') setAuto((a) => ({ ...a, [key]: false }));
  };
  const autoTools = (key: 'summary' | 'decisions') => (
    <>
      {auto[key] && <span className="text-[10px] font-bold py-px px-[7px] rounded-full bg-brand-light text-brand">Auto draft</span>}
      <button type="button" disabled={!suggestion || busy} title="Replace this field with text written from this month's numbers"
        onClick={() => { if (!suggestion) return; setDraft((d) => ({ ...d, [key]: suggestion[key] })); setAuto((a) => ({ ...a, [key]: true })); }}
        className="inline-flex items-center gap-1 border-0 bg-transparent p-0 text-brand font-sans text-[11px] font-semibold cursor-pointer">
        <Sparkles size={12} />Auto suggestion
      </button>
    </>
  );
  const fieldOf = (key: AreaKey | 'overall') => (key === 'overall' ? 'overallStatus' : `${key}Status`) as keyof ReportDraft;

  const picker = (key: AreaKey | 'overall', label: string, reason: string) => {
    const field = fieldOf(key);
    const suggested = data.suggested[key];
    const chosen = (draft[field] as ReportStatus | null) ?? suggested;
    if (key === 'overall' || key === 'schedule') {
      // Read-only: the same status as the Project page and the External report.
      const look = STATUS_LOOK[suggested];
      return (
        <div key={key} className="border border-line rounded-[10px] py-2.5 px-3 bg-[#F8FAFC]">
          <div className="flex justify-between items-center gap-2">
            <span className="text-[13px] font-semibold">{label}</span>
            <span className="inline-flex items-center gap-1.5 h-[26px] py-0 px-2.5 rounded-full text-[11px] font-semibold" style={{ background: look.bg, color: look.fg }}>
              <span aria-hidden="true" className="w-2 h-2 rounded-full" style={{ background: look.dot }} />{look.label}
            </span>
          </div>
          <div className="text-[11px] text-ink-3 mt-1.5">From project health{reason ? ` · ${reason}` : ''} — same as the Project page and the External report.</div>
        </div>
      );
    }
    return (
      <div key={key} className="border border-line rounded-[10px] py-2.5 px-3">
        <div className="flex justify-between items-baseline gap-2">
          <span className="text-[13px] font-semibold">{label}</span>
          <span className="text-[11px] text-ink-3">Suggested: {STATUS_LOOK[suggested].label}</span>
        </div>
        <div role="radiogroup" aria-label={`${label} status`} className="flex gap-1.5 mt-2 flex-wrap">
          {AREA_ONLY.map((option) => {
            const look = STATUS_LOOK[option];
            const on = chosen === option;
            return (
              <button key={option} type="button" role="radio" aria-checked={on}
                onClick={() => set(field, (option === suggested ? null : option) as never)}
                className="inline-flex items-center gap-1.5 h-[30px] py-0 px-2.5 rounded-full cursor-pointer font-sans text-[11px] font-semibold" style={{ border: `1px solid ${on ? look.dot : C.border}`, background: on ? look.bg : C.white, color: on ? look.fg : C.text2 }}>
                <span aria-hidden="true" className="w-2 h-2 rounded-full" style={{ background: look.dot }} />{look.label}
              </button>
            );
          })}
        </div>
        {reason && <div className="text-[11px] text-ink-3 mt-1.5">{reason}</div>}
      </div>
    );
  };

  const textarea = (value: string, onChange: (v: string) => void, rows: number, placeholder: string, id: string) => (
    <textarea id={id} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
      className="font-sans text-[13px] leading-[1.6] py-2.5 px-3 border-[1.5px] border-line rounded-[10px] resize-y w-full box-border text-ink outline-none" />
  );

  return (
    <Modal title={`Monthly report · ${periodLabel(data.period)}`} onClose={busy ? () => undefined : onClose} width={760} closeOnBackdrop={false}>
      <div className="flex flex-col gap-[18px] font-sans">
        <div className="flex flex-col gap-1.5">
          <div className="flex justify-between items-baseline gap-2 flex-wrap">
            <label htmlFor="mr-summary" className="text-[13px] font-semibold">
              Executive summary <span className="font-normal text-ink-3">· paragraph + key highlights &amp; attention required</span>
            </label>
            <span className="flex-1" />
            {autoTools('summary')}
            {previousSummary && (
              <button type="button" onClick={() => set('summary', previousSummary)}
                className="border-0 bg-transparent text-brand font-sans text-[11px] font-semibold cursor-pointer">
                Copy last month's text
              </button>
            )}
          </div>
          {textarea(draft.summary, (v) => set('summary', v), 9, 'Part 1 · Executive summary (3–5 sentences): status, progress vs plan, achievements, current work, risks, next focus\n\nPart 2 · one per line:\nAchieved: …\nIn progress: …\nAttention required: …', 'mr-summary')}
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold">Status <span className="font-normal text-ink-3">· Overall = project health; the other areas are for information and can be changed</span></span>
          {picker('overall', 'Overall', statusReason(data, 'schedule'))}
          <div className="grid grid-cols-[repeat(auto-fit,_minmax(300px,_1fr))] gap-2.5">
            {AREAS.map((a) => picker(a.key, a.label, statusReason(data, a.key)))}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline gap-2 flex-wrap">
            <label htmlFor="mr-decisions" className="text-[13px] font-semibold">
              Decisions needed from management <span className="font-normal text-ink-3">· optional, one per line</span>
            </label>
            <span className="flex-1" />
            {autoTools('decisions')}
          </div>
          {textarea(draft.decisions, (v) => set('decisions', v), 3, 'e.g. Approve moving UAT start to 15 Dec', 'mr-decisions')}
        </div>

        <div className="flex gap-2.5 py-2.5 px-3 rounded-[10px] bg-brand-light text-[13px] text-[#083354] leading-normal">
          Publishing freezes this month's numbers, lists and text so the report shows the same thing at every later meeting. You can unpublish to correct it.
        </div>

        <div className="flex gap-2.5 justify-end flex-wrap">
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn variant="outline" onClick={() => onSave(draft)} disabled={busy}>{busy ? 'Saving…' : 'Save draft'}</Btn>
          <Btn onClick={() => onPublish(draft)} disabled={busy}>Publish {periodLabel(data.period).split(' ')[0]}</Btn>
        </div>
      </div>
    </Modal>
  );
}
