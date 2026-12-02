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
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button key={o.value} type="button" aria-pressed={on} disabled={disabled}
            onClick={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, height: 30, padding: '0 11px', borderRadius: 999, cursor: disabled ? 'default' : 'pointer', fontFamily: F, fontSize: 12, fontWeight: 600,
              border: `1.5px solid ${on ? C.primary : C.border}`, background: on ? C.primaryBg : C.white, color: on ? C.primary : C.text2 }}>
            {on && <Check size={13} />}{o.label}
          </button>
        );
      })}
      {options.length === 0 && <span style={{ fontSize: 12, color: C.text3 }}>No items set up yet (Settings).</span>}
    </div>
  );
}

/** "What the customer bought": software, modules, services and scope. Used on New Project and in Project Settings. */
export default function PurchaseFields({ software, onSoftware, value, onChange, disabled }: {
  software: Project['softwareVersion']; onSoftware: (v: Project['softwareVersion']) => void;
  value: ProjectPurchase; onChange: (v: ProjectPurchase) => void; disabled?: boolean;
}) {
  const masterCodes = useStore((s) => s.masterCodes);
  const opts = (type: string) => masterCodes.filter((c) => c.codeType === type && c.active).sort((a, b) => a.sortOrder - b.sortOrder).map((c) => ({ value: c.codeValue, label: c.label }));
  const set = <K extends keyof ProjectPurchase>(k: K, v: ProjectPurchase[K]) => onChange({ ...value, [k]: v });
  const num = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.round(Number(v) || 0)));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={label}>Software</span>
        <span role="radiogroup" aria-label="Software" style={{ display: 'inline-flex', alignSelf: 'flex-start', border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden' }}>
          {SOFTWARE.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={software === s} disabled={disabled} onClick={() => onSoftware(s)}
              style={{ height: 32, padding: '0 16px', border: 0, cursor: disabled ? 'default' : 'pointer', fontFamily: F, fontSize: 13, fontWeight: 600,
                background: software === s ? C.primary : C.white, color: software === s ? '#fff' : C.text2 }}>{s}</button>
          ))}
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={label}>Modules</span>
        <Chips options={opts('work_system')} value={value.modules || []} onChange={(v) => set('modules', v)} disabled={disabled} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={label}>Services</span>
        <Chips options={opts('purchased_service')} value={value.services || []} onChange={(v) => set('services', v)} disabled={disabled} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><span style={label}>Employees in scope</span>
          <input type="number" min={0} value={value.employees ?? ''} disabled={disabled} onChange={(e) => set('employees', num(e.target.value))} style={input} placeholder="e.g. 850" /></label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><span style={label}>System users / licences</span>
          <input type="number" min={0} value={value.users ?? ''} disabled={disabled} onChange={(e) => set('users', num(e.target.value))} style={input} placeholder="e.g. 20" /></label>
      </div>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><span style={label}>Notes on the purchase</span>
        <textarea rows={2} value={value.notes || ''} disabled={disabled} onChange={(e) => set('notes', e.target.value)} placeholder="e.g. Quotation no., options, things not included"
          style={{ ...input, height: 'auto', padding: '8px 10px', resize: 'vertical' }} /></label>
    </div>
  );
}
