import { cx } from '../../utils/cx';
import { tw } from '../Admin/AdminUi';
import React from 'react';
import { Check } from 'lucide-react';
import { C } from '../Common';
import { useStore } from '../../store';
import type { Project, ProjectPurchase } from '../../types';

const F = 'Poppins, sans-serif';
export const SOFTWARE: Project['softwareVersion'][] = ['Workplaze', 'Humatrix'];

const label: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: C.text2, textTransform: 'uppercase', letterSpacing: '0.05em' };
const input: React.CSSProperties = { height: 36, border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '0 10px', fontFamily: F, fontSize: 13, color: C.text, background: C.white, outline: 'none', width: '100%', boxSizing: 'border-box' };

function Chips({ options, value, onChange, disabled }: { options: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button key={o.value} type="button" aria-pressed={on} disabled={disabled}
            onClick={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])}
            className="inline-flex items-center gap-[5px] h-[30px] py-0 px-[11px] rounded-full font-sans text-[12px] font-semibold" style={{ cursor: disabled ? 'default' : 'pointer', border: `1.5px solid ${on ? C.primary : C.border}`, background: on ? C.primaryBg : C.white, color: on ? C.primary : C.text2 }}>
            {on && <Check size={13} />}{o.label}
          </button>
        );
      })}
      {options.length === 0 && <span className="text-[12px] text-ink-3">No items set up yet (Settings).</span>}
    </div>
  );
}

/** One choice shown as cards side by side (Software, Type of project). */
function CardPick({ options, value, onChange, disabled, name }: { options: { value: string; label: string }[]; value: string; onChange: (v: string) => void; disabled?: boolean; name: string }) {
  return (
    <span role="radiogroup" aria-label={name} className="flex gap-1.5">
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onChange(o.value)}
            className="flex-1 min-w-0 h-[38px] py-0 px-2 rounded-[10px] font-sans text-[13px] font-bold whitespace-nowrap overflow-hidden text-ellipsis" style={{ cursor: disabled ? 'default' : 'pointer', border: `1.5px solid ${on ? C.primary : C.border}`, background: on ? C.primary : C.white, color: on ? '#fff' : C.text2, boxShadow: on ? '0 2px 6px rgba(12,76,125,0.25)' : 'none' }}>
            {o.label}
          </button>
        );
      })}
      {options.length === 0 && <span className="text-[12px] text-ink-3">Set up in Settings.</span>}
    </span>
  );
}

/** "What the customer bought": software, modules, services and scope. Used on New Project and in Project Settings. */
export default function PurchaseFields({ software, onSoftware, projectType, onProjectType, value, onChange, disabled }: {
  software: Project['softwareVersion']; onSoftware: (v: Project['softwareVersion']) => void;
  /** Type of project (SaaS · Outsource · Hybrid), shown on the same line as the software. */
  projectType: string; onProjectType: (v: string) => void;
  value: ProjectPurchase; onChange: (v: ProjectPurchase) => void; disabled?: boolean;
}) {
  const masterCodes = useStore((s) => s.masterCodes);
  const opts = (type: string) => masterCodes.filter((c) => c.codeType === type && c.active).sort((a, b) => a.sortOrder - b.sortOrder).map((c) => ({ value: c.codeValue, label: c.label }));
  const set = <K extends keyof ProjectPurchase>(k: K, v: ProjectPurchase[K]) => onChange({ ...value, [k]: v });
  const num = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.round(Number(v) || 0)));
  return (
    <div className="flex flex-col gap-3">
      {/* Software and type of project on one line, as cards */}
      <div className="grid grid-cols-[minmax(0,_2fr)_minmax(0,_3fr)] gap-3">
        <div className="flex flex-col gap-1.5 min-w-0">
          <span style={label}>Software</span>
          <CardPick options={SOFTWARE.map((s) => ({ value: s, label: s }))} value={software} onChange={(v) => onSoftware(v as Project['softwareVersion'])} disabled={disabled} name="Software" />
        </div>
        <div className="flex flex-col gap-1.5 min-w-0">
          <span style={label}>Type of project<span className="text-red-500 ml-0.5">*</span></span>
          <CardPick options={opts('project_type')} value={projectType} onChange={onProjectType} disabled={disabled} name="Type of project" />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span style={label}>Modules</span>
        <Chips options={opts('work_system')} value={value.modules || []} onChange={(v) => set('modules', v)} disabled={disabled} />
      </div>
      <div className="flex flex-col gap-1.5">
        <span style={label}>Services</span>
        <Chips options={opts('purchased_service')} value={value.services || []} onChange={(v) => set('services', v)} disabled={disabled} />
      </div>
      <div className="grid grid-cols-[repeat(3,_minmax(0,_1fr))] gap-2.5">
        <label className="flex flex-col gap-1"><span style={label}>Companies in scope</span>
          <input type="number" min={0} value={value.companies ?? ''} disabled={disabled} onChange={(e) => set('companies', num(e.target.value))} className={tw.input} placeholder="e.g. 3" /></label>
        <label className="flex flex-col gap-1"><span style={label}>Employees in scope</span>
          <input type="number" min={0} value={value.employees ?? ''} disabled={disabled} onChange={(e) => set('employees', num(e.target.value))} className={tw.input} placeholder="e.g. 850" /></label>
        <label className="flex flex-col gap-1"><span style={label}>System users / licences</span>
          <input type="number" min={0} value={value.users ?? ''} disabled={disabled} onChange={(e) => set('users', num(e.target.value))} className={tw.input} placeholder="e.g. 20" /></label>
      </div>
      <label className="flex flex-col gap-1"><span style={label}>Notes on the purchase</span>
        <textarea rows={2} value={value.notes || ''} disabled={disabled} onChange={(e) => set('notes', e.target.value)} placeholder="e.g. Quotation no., options, things not included"
          className={cx(tw.input, '!h-auto !py-2 !px-2.5 !resize-y')} /></label>
    </div>
  );
}
