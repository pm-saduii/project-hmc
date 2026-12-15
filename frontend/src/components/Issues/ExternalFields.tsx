import React from 'react';
import { C, FormRow, Input, Select } from '../Common';

export interface ExternalFieldValues {
  dueDate?: string | null; impactArea?: string; nextAction?: string; visibility?: 'External' | 'Internal'; steering?: string; steeringAsk?: string;
}
const IMPACTS: [string, string][] = [['S', 'Scope'], ['T', 'Time'], ['C', 'Cost'], ['Q', 'Quality']];

/** Fields an issue or risk needs for the External Status Report (and Items for Steering). */
export default function ExternalFields({ value, withAction, onChange }: {
  value: ExternalFieldValues; withAction?: boolean; onChange: (key: keyof ExternalFieldValues, v: string | null) => void;
}) {
  const picked = new Set(String(value.impactArea || '').split(',').map((x) => x.trim()).filter(Boolean));
  const toggle = (k: string) => {
    const next = new Set(picked);
    if (next.has(k)) next.delete(k); else next.add(k);
    onChange('impactArea', IMPACTS.map(([x]) => x).filter((x) => next.has(x)).join(','));
  };
  return (
    <div className="border border-line-strong border-dashed rounded-[10px] py-2.5 px-3 mt-1 mx-0 mb-2 flex flex-col gap-1">
      <div className="text-[11px] font-bold tracking-[0.04em] text-ink-2">EXTERNAL STATUS REPORT</div>
      <div className="grid grid-cols-[1fr_1fr_1fr] gap-3">
        <FormRow label="Due date"><Input type="date" value={value.dueDate || ''} onChange={(v) => onChange('dueDate', v || null)} /></FormRow>
        <FormRow label="Impact">
          <div role="group" aria-label="Impact" className="flex gap-1 h-9 items-center">
            {IMPACTS.map(([k, label]) => (
              <button key={k} type="button" title={label} aria-pressed={picked.has(k)} onClick={() => toggle(k)}
                className="w-8 h-[30px] rounded-md cursor-pointer font-sans text-[13px] font-bold" style={{ border: `1px solid ${picked.has(k) ? C.primary : C.border}`, background: picked.has(k) ? C.primary : C.white, color: picked.has(k) ? '#fff' : C.text2 }}>{k}</button>
            ))}
          </div>
        </FormRow>
        <FormRow label="Show to customer">
          <Select value={value.visibility || 'External'} onChange={(v) => onChange('visibility', v)}
            options={[{ value: 'External', label: 'Yes (External)' }, { value: 'Internal', label: 'No (Internal)' }]} />
        </FormRow>
      </div>
      {withAction && <FormRow label="Next action"><Input value={value.nextAction || ''} onChange={(v) => onChange('nextAction', v)} placeholder="What happens next and by whom" /></FormRow>}
      <div className="grid grid-cols-[1fr_2fr] gap-3">
        <FormRow label="Steering">
          <Select value={value.steering || ''} onChange={(v) => onChange('steering', v)}
            options={[{ value: '', label: '— Not for Steering —' }, { value: 'Decision', label: 'Decision needed' }, { value: 'Acknowledge', label: 'For acknowledgement' }]} />
        </FormRow>
        {value.steering ? (
          <FormRow label="Ask from Steering"><Input value={value.steeringAsk || ''} onChange={(v) => onChange('steeringAsk', v)} placeholder="e.g. Approve the new UAT date" /></FormRow>
        ) : <span />}
      </div>
    </div>
  );
}
