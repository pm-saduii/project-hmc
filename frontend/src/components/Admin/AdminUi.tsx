import React from 'react';
import { X } from 'lucide-react';
import { C } from '../Common';
import { cx } from '../../utils/cx';

export const F = 'Poppins, sans-serif';

/** Page title block used by every admin page. */
export function AdminHeader({ eyebrow, title, description, actions }: { eyebrow?: React.ReactNode; title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && <div className="mb-0.5 text-[11px] text-ink-2">{eyebrow}</div>}
        <h1 className="m-0 mb-1 text-[20px] font-extrabold text-ink">{title}</h1>
        {description && <p className="m-0 max-w-[720px] text-[13px] text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/**
 * The same looks as Tailwind classes, for new and converted pages (KMS Theme, step 8).
 * Prefer these: `className={tw.td}`; a one-off size can still go in `style`. The style objects below stay
 * for pages not converted yet.
 */
export const tw = {
  panel: 'min-w-0 rounded-xl border border-line bg-white',
  th: 'whitespace-nowrap border-b border-line bg-slate-50 px-3.5 py-2.5 text-left text-[11px] font-bold text-ink-2',
  td: 'border-b border-line px-3.5 py-2.5 align-middle text-[13px] text-ink',
  fieldLabel: 'flex flex-col gap-1.5 text-[13px] font-semibold text-ink',
  input: 'box-border h-[38px] w-full rounded-lg border-[1.5px] border-line bg-white px-3 font-sans text-[13px] font-normal text-ink outline-none',
  hint: 'text-[11px] font-normal text-ink-3',
} as const;

export const panel: React.CSSProperties = { background: C.white, border: `1px solid ${C.border}`, borderRadius: 12, minWidth: 0 };
export const th: React.CSSProperties = { textAlign: 'left', padding: '10px 14px', fontSize: 11, fontWeight: 700, color: C.text2, borderBottom: `1px solid ${C.border}`, background: '#F8FAFC', whiteSpace: 'nowrap' };
export const td: React.CSSProperties = { padding: '10px 14px', fontSize: 13, color: C.text, borderBottom: `1px solid ${C.border}`, verticalAlign: 'middle' };
export const fieldLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600, color: C.text };
export const input: React.CSSProperties = { height: 38, border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '0 12px', fontFamily: F, fontSize: 13, fontWeight: 400, color: C.text, background: C.white, outline: 'none', width: '100%', boxSizing: 'border-box' };
export const hint: React.CSSProperties = { fontSize: 11, color: C.text3, fontWeight: 400 };

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="flex h-[34px] flex-[1_1_240px] items-center gap-2 rounded-lg border border-line bg-page px-2.5">
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={C.text3} strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder}
        className="w-full border-0 bg-transparent font-sans text-[13px] text-ink outline-none" />
    </label>
  );
}

export function Pill({ children, bg, fg }: { children: React.ReactNode; bg: string; fg: string }) {
  return <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: bg, color: fg }}>{children}</span>;
}

export function StatusDot({ active, labels = ['Active', 'Inactive'] }: { active: boolean; labels?: [string, string] }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 text-[13px]', active ? 'text-emerald-700' : 'text-ink-2')}>
      <span aria-hidden="true" className={cx('size-2 rounded-full', active ? 'bg-emerald-500' : 'bg-ink-3')} />
      {active ? labels[0] : labels[1]}
    </span>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cx('box-border inline-flex h-5 w-9 rounded-full border-0 p-0.5 transition-colors', checked ? 'justify-end bg-brand' : 'justify-start bg-line-strong',
        disabled ? 'cursor-default opacity-50' : 'cursor-pointer')}>
      <span className="size-4 rounded-full bg-white" />
    </button>
  );
}

/**
 * Centered dialog for add / edit forms. It closes only from its × button or the footer's
 * Cancel / Close button — never from a click outside or the Escape key, so work is not lost.
 */
export function FormModal({ title, subtitle, onClose, children, footer, busy, width = 560 }: {
  title: string; subtitle?: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode; busy?: boolean; width?: number;
}) {
  return (
    <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 font-sans">
      <div aria-hidden="true" className="absolute inset-0 bg-slate-900/45 backdrop-blur-[4px]" />
      <div role="dialog" aria-modal="true" aria-label={title}
        className="relative flex max-h-[92vh] max-w-full flex-col overflow-hidden rounded-2xl bg-white shadow-[0_20px_50px_rgba(0,0,0,0.25)]" style={{ width }}>
        <div className="flex shrink-0 items-start gap-3 border-b border-line px-[22px] py-[18px]">
          <div className="min-w-0 flex-1">
            <h2 className="m-0 text-[16px] font-bold text-ink">{title}</h2>
            {subtitle && <div className="text-[13px] text-ink-2">{subtitle}</div>}
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close"
            className={cx('grid size-8 place-items-center rounded-lg border border-line bg-white text-ink-2', busy ? 'cursor-default' : 'cursor-pointer')}>
            <X size={16} />
          </button>
        </div>
        {/* Scroll area; the inner column is not height-limited, so tall content scrolls instead of being squashed. */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-4 px-[22px] py-5">{children}</div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-t border-line px-[22px] py-3.5">{footer}</div>
      </div>
    </div>
  );
}
