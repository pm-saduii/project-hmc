import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Calendar } from 'lucide-react';
import { motion } from 'motion/react';
import { LiquidPill } from '../../theme/Motion';
import { cx } from '../../utils/cx';
import { avatarColor, getInitials, dmyToIso, isoToDmy } from '../../utils';

export const C = {
  white: '#FFFFFF', bg: '#F5F7FA', bg2: '#EEF1F6',
  border: '#E2E8F0', border2: '#CBD5E1',
  text: '#0F172A', text2: '#475569', text3: '#94A3B8',
  primary: '#0C4C7D', primaryHov: '#0A3F68', primaryBg: '#E8F1F8',
  green: '#10B981', greenBg: '#D1FAE5',
  amber: '#F59E0B', amberBg: '#FEF3C7',
  red: '#EF4444', redBg: '#FEE2E2',
  blue: '#3B82F6', blueBg: '#DBEAFE',
  shadow: '0 1px 3px rgba(0,0,0,0.08),0 1px 2px rgba(0,0,0,0.04)',
  shadow2: '0 4px 16px rgba(0,0,0,0.10)',
};

/**
 * Type scale used by every screen (px). Pick one of these for any new UI text:
 * caption = meta text, badges, table headers · body = text, cells, inputs, buttons, menus ·
 * section = card / modal titles · title = page titles · stat = big numbers on stat cards.
 * (PDF exports and SVG chart labels use their own sizes.)
 */
export const FONT_SIZE = { caption: 11, body: 13, section: 16, title: 20, stat: 24 } as const;

// Shared Tailwind classes (KMS Theme). A caller's `style` still overrides any of them.
const CARD = 'rounded-xl border border-slate-200 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.04)]';
const FIELD = 'w-full rounded-lg border-[1.5px] border-slate-200 bg-white px-3 py-2 font-sans text-[13px] text-slate-900 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/15 disabled:cursor-not-allowed disabled:bg-slate-50';
const BTN_BASE = 'press inline-flex cursor-pointer items-center gap-1.5 rounded-full font-sans text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-[0.55]';
const BTN: Record<'primary' | 'outline' | 'ghost' | 'danger', string> = {
  primary: 'border-0 bg-brand text-white hover:bg-brand-deep',
  outline: 'border-[1.5px] border-brand bg-transparent text-brand hover:bg-brand-light',
  ghost: 'border border-slate-200 bg-transparent text-slate-600 hover:bg-slate-50',
  danger: 'border border-red-200 bg-red-100 text-red-500 hover:bg-red-50',
};

/** Card (KMS Theme): frosted glass in light mode; lifts toward the pointer when clickable. A coloured `style.background` keeps its colour. */
export const Card: React.FC<{
  children: React.ReactNode; style?: React.CSSProperties;
  onClick?: () => void; onMouseEnter?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onMouseLeave?: (e: React.MouseEvent<HTMLDivElement>) => void;
}> = ({ children, style, onClick, onMouseEnter, onMouseLeave }) => {
  const tinted = style?.background != null && !['#fff', '#FFF', '#ffffff', '#FFFFFF', C.white].includes(String(style.background));
  return (
    <div data-card="" data-tint={tinted ? '' : undefined} className={cx(CARD, onClick && 'lift')}
      onClick={onClick} onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave} style={style}>
      {children}
    </div>
  );
};

type BtnVariant = keyof typeof BTN;
export const Btn: React.FC<{
  children: React.ReactNode; onClick?: () => void; variant?: BtnVariant;
  small?: boolean; disabled?: boolean; style?: React.CSSProperties; title?: string; className?: string;
}> = ({ children, onClick, variant = 'primary', small = false, disabled = false, style, title, className }) => (
  // KMS Theme: pill shape, squish on press with a spring back, ripple from the pointer
  <button data-ripple="" disabled={disabled} onClick={onClick} title={title} style={style}
    className={cx(BTN_BASE, small ? 'px-3.5 py-1.5' : 'px-[18px] py-[9px]', BTN[variant], className)}>
    {children}
  </button>
);

export const Input: React.FC<{
  value: string | number; onChange: (v: string) => void;
  placeholder?: string; type?: string; style?: React.CSSProperties; autoFocus?: boolean; list?: string;
  disabled?: boolean; 'aria-label'?: string;
}> = ({ value, onChange, placeholder = '', type = 'text', style, autoFocus, list, disabled = false, 'aria-label': ariaLabel }) => {
  const [draft, setDraft] = useState(type === 'date' ? (value ? isoToDmy(String(value)) : '') : String(value ?? ''));
  const dateInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (type === 'date') {
      setDraft(value ? isoToDmy(String(value)) : '');
    } else {
      setDraft(String(value ?? ''));
    }
  }, [value, type]);

  const handleDateChange = (next: string) => {
    setDraft(next);
    if (next === '') {
      onChange('');
      return;
    }
    const iso = dmyToIso(next);
    if (iso) onChange(iso);
  };

  const handleNativeDateChange = (isoDate: string) => {
    const text = isoDate ? isoToDmy(isoDate) : '';
    setDraft(text);
    onChange(isoDate);
  };

  const handleDateBlur = () => {
    if (!draft) return;
    const iso = dmyToIso(draft);
    if (!iso) {
      setDraft(value ? isoToDmy(String(value)) : '');
    }
  };

  const openNativePicker = () => {
    if (!disabled && dateInputRef.current) {
      dateInputRef.current.showPicker?.();
      dateInputRef.current.focus();
    }
  };

  if (type === 'date') {
    return (
      <div className="relative w-full" style={{ ...style }}>
        <input autoFocus={autoFocus} aria-label={ariaLabel} type="text" value={draft} placeholder={placeholder} list={list} disabled={disabled}
          onChange={e => handleDateChange(e.target.value)}
          onBlur={handleDateBlur}
          onKeyDown={e => { if (e.key === 'Enter') { e.currentTarget.blur(); } }}
          className={cx(FIELD, 'pr-10')}
        />
        <input ref={dateInputRef} type="date" value={value ? String(value) : ''} disabled={disabled}
          onChange={e => handleNativeDateChange(e.target.value)}
          className="absolute right-0 top-0 w-9 h-full opacity-[0] border-0 bg-transparent cursor-pointer p-0 m-0"
        />
        <div onClick={openNativePicker}
          className="absolute right-3 top-[50%] text-ink-3 w-4 h-4 flex items-center justify-center" style={{ transform: 'translateY(-50%)', cursor: disabled ? 'not-allowed' : 'pointer' }}>
          <Calendar size={16} />
        </div>
      </div>
    );
  }

  return (
    <input autoFocus={autoFocus} aria-label={ariaLabel} type={type} value={value ?? ''} placeholder={placeholder} list={list} disabled={disabled}
      onChange={e => onChange(e.target.value)} className={FIELD} style={style}
    />
  );
};

export const Textarea: React.FC<{ value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }> = ({ value, onChange, rows = 3, placeholder }) => (
  <textarea rows={rows} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} className={cx(FIELD, 'resize-y')} />
);

export const Select: React.FC<{
  value: string; onChange: (v: string) => void;
  options: { value: string; label: string }[]; style?: React.CSSProperties; disabled?: boolean;
}> = ({ value, onChange, options, style, disabled = false }) => (
  <select value={value} onChange={e => onChange(e.target.value)} disabled={disabled} className={FIELD} style={style}>
    {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
  </select>
);

export interface StatItem { label: string; value: React.ReactNode; color: string; icon?: React.ReactNode }

/** Compact one-line summary chips (icon · value · label) used at the top of project tabs. */
export const StatStrip: React.FC<{ items: StatItem[]; style?: React.CSSProperties }> = ({ items, style }) => (
  <div className="flex flex-wrap gap-2 mb-3" style={{ ...style }}>
    {items.map((s) => (
      <div key={s.label} className="inline-flex items-center gap-1.5 py-[5px] px-3 bg-white border border-line rounded-[10px] font-sans whitespace-nowrap">
        {s.icon != null && <span aria-hidden="true" className="text-[13px] leading-none">{s.icon}</span>}
        <span className="text-[14px] font-extrabold" style={{ color: s.color }}>{s.value}</span>
        <span className="text-[11px] text-ink-2">{s.label}</span>
      </div>
    ))}
  </div>
);

export const Badge: React.FC<{ children: React.ReactNode; bg: string; color: string }> = ({ children, bg, color }) => (
  <span className="whitespace-nowrap rounded-full px-2.5 py-[3px] font-sans text-[11px] font-semibold" style={{ background: bg, color }}>
    {children}
  </span>
);

export const Avatar: React.FC<{ name: string; size?: number }> = ({ name, size = 30 }) => (
  <div className="rounded-full flex items-center justify-center text-[#fff] font-bold font-sans shrink-0" style={{ width: size, height: size, background: avatarColor(name), fontSize: size * 0.36 }}>
    {getInitials(name)}
  </div>
);

export const ProgressBar: React.FC<{ value: number; color?: string; height?: number }> = ({ value, color = C.primary, height = 6 }) => (
  <div className="w-full bg-page-2 overflow-hidden" style={{ height, borderRadius: height / 2 }}>
    {/* shows its value straight away; glides only when the value changes */}
    <motion.div className="h-full" style={{ background: color, borderRadius: height / 2 }} initial={false}
      animate={{ width: `${Math.min(100, Math.max(0, value))}%` }} transition={{ type: 'spring', stiffness: 90, damping: 20 }} />
  </div>
);

export const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; width?: number; height?: number | string; contentStyle?: React.CSSProperties; closeOnBackdrop?: boolean; inline?: boolean }> = ({ title, onClose, children, width = 540, height, contentStyle, closeOnBackdrop = true, inline = false }) => inline ? (
  // Page mode: the same content rendered as a section of a routed page (no backdrop, no close button).
  <section data-card="" className="flex flex-col bg-white rounded-xl border border-line shadow-[0_1px_3px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.04)] min-h-0 font-sans" style={{ height }}>
    <div className="py-3.5 px-5 border-b border-b-line shrink-0">
      <span className="text-[16px] font-bold text-ink">{title}</span>
    </div>
    <div className="p-5" style={{ ...(height ? { flex: '1 1 auto', minHeight: 0, overflowY: 'auto' as const } : {}), ...contentStyle }}>{children}</div>
  </section>
) : (
  <div className="fixed inset-0 z-[300] flex items-center justify-center">
    {/* KMS Theme: the backdrop fades in, the dialog pops up with a small overshoot */}
    <motion.div className={cx('glass-overlay', 'absolute inset-0 bg-[rgba(15,23,42,0.45)]')} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}
       style={{ backdropFilter: 'blur(4px)' }} onClick={closeOnBackdrop ? onClose : undefined} />
    <motion.div className={cx('glass-pop', 'relative bg-white rounded-2xl max-w-[calc(100vw_-_32px)] max-h-[92vh] shadow-[0_24px_64px_rgba(0,0,0,0.18)] font-sans')} initial={{ opacity: 0, y: 20, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.5, ease: [0.34, 1.3, 0.64, 1] }}
       style={{ display: height ? 'flex' : undefined, flexDirection: height ? 'column' : undefined, width, height, overflowY: height ? 'hidden' : 'auto' }}>
      <div className="flex items-center justify-between py-[18px] px-6 border-b border-b-line sticky top-0 bg-white z-[1] shrink-0">
        <span className="text-[16px] font-bold text-ink">{title}</span>
        <button onClick={onClose} className="border-0 cursor-pointer text-[20px] text-ink-3" style={{ background: 'none' }}>✕</button>
      </div>
      <div className="p-6" style={{ ...(height ? { flex: '1 1 auto', minHeight: 0, overflowY: 'auto' as const } : {}), ...contentStyle }}>{children}</div>
    </motion.div>
  </div>
);

export const FormRow: React.FC<{ label: string; children: React.ReactNode; required?: boolean }> = ({ label, children, required }) => (
  <div className="mb-3.5">
    <label className="mb-[5px] block font-sans text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-600">
      {label}{required && <span className="ml-0.5 text-red-500">*</span>}
    </label>
    {children}
  </div>
);

export const Tabs: React.FC<{
  tabs: { id: string; label: string; icon?: string; count?: number }[];
  active: string; onChange: (id: string) => void;
  /** underline (default) or pill: a rounded outline around the active tab. */
  variant?: 'underline' | 'pill';
}> = ({ tabs, active, onChange, variant = 'underline' }) => {
  const [isMobile, setIsMobile] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const pill = variant === 'pill';

  // keep the active tab in view when the row scrolls sideways
  useEffect(() => {
    const el = track.current?.querySelector<HTMLElement>(`[data-pill-key="${CSS.escape(active)}"]`);
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [active]);

  useEffect(() => {
    const update = () => setIsMobile(window.innerWidth < 768);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  if (isMobile) {
    return (
      <div className="pt-0 px-3.5 pb-3">
        <select
          value={active}
          onChange={e => onChange(e.target.value)}
          className="w-full font-sans text-[13px] py-2.5 px-3 rounded-[10px] border border-line bg-white text-ink cursor-pointer box-border" style={{ appearance: 'none', WebkitAppearance: 'none', MozAppearance: 'none' }}>
          {tabs.map(t => (
            <option key={t.id} value={t.id}>
              {t.icon ? `${t.icon} ` : ''}{t.label}{t.count != null ? ` (${t.count})` : ''}
            </option>
          ))}
        </select>
      </div>
    );
  }

  if (pill) {
    return (
      // KMS Theme: a rounded frame around the active tab, sliding like liquid from the old tab to the new one
      <div ref={track} role="tablist" className="relative flex items-center gap-1 overflow-x-auto py-1.5 border-b border-b-line">
        <LiquidPill track={track} active={active}
          style={{ top: 6, bottom: 6, borderRadius: 999, background: C.primaryBg, border: `1.5px solid ${C.primary}`, boxSizing: 'border-box', boxShadow: '0 1px 3px rgba(12,76,125,.15)' }} />
        {tabs.map(t => (
          <button key={t.id} type="button" role="tab" aria-selected={active === t.id} data-pill-key={t.id}
            className="press relative z-[1] font-sans text-[13px] py-1.5 px-3.5 rounded-full border-0 cursor-pointer flex items-center gap-[5px] whitespace-nowrap transition-colors hover:text-ink"
            onClick={() => onChange(t.id)}
            style={{ fontWeight: active === t.id ? 600 : 500, background: 'none', color: active === t.id ? C.primary : C.text2 }}>
            {t.icon && <span>{t.icon}</span>}
            {t.label}
            {t.count != null && <span className="text-[11px] font-bold py-px px-1.5 rounded-[10px]" style={{ background: active === t.id ? C.white : C.bg2, color: active === t.id ? C.primary : C.text3 }}>{t.count}</span>}
          </button>
        ))}
      </div>
    );
  }

  return (
    // KMS Theme: the underline stretches like liquid from the old tab to the new one
    <div ref={track} className="relative flex border-b border-b-line overflow-x-auto">
      <LiquidPill track={track} active={active} style={{ top: 'auto', bottom: 0, height: 2, borderRadius: 2, background: C.primary }} />
      {tabs.map(t => (
        <button key={t.id} data-pill-key={t.id} className="press font-sans text-[13px] py-2.5 px-2 border-0 cursor-pointer -mb-px flex items-center gap-[5px] whitespace-nowrap" onClick={() => onChange(t.id)}
           style={{ fontWeight: active === t.id ? 600 : 500, background: 'none', color: active === t.id ? C.primary : C.text2, borderBottom: '2px solid transparent' }}>
          {t.icon && <span>{t.icon}</span>}
          {t.label}
          {t.count != null && (
            <span className="text-[11px] font-bold py-px px-1.5 rounded-[10px]" style={{ background: active === t.id ? C.primaryBg : C.bg2, color: active === t.id ? C.primary : C.text3 }}>
              {t.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
};

function toDmyDateInputValue(raw: string): string {
  const text = String(raw || '').trim();
  const isoValue = /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : dmyToIso(text);
  return isoValue ? isoToDmy(isoValue) : '';
}

export const EditableCell: React.FC<{
  value: string; onSave: (v: string) => void;
  type?: string; placeholder?: string; style?: React.CSSProperties;
  alwaysSave?: boolean;
  /** Shown instead of the value when not editing (the full value stays in the tooltip). */
  display?: React.ReactNode;
}> = ({ value, onSave, type = 'text', placeholder = '—', style, alwaysSave = false, display }) => {
  const toDateInputValue = useCallback((raw: string) => {
    const text = String(raw || '').trim();
    if (!text) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    return dmyToIso(text);
  }, []);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState(value);
  const [dateValue, setDateValue] = useState(type === 'date' ? toDateInputValue(value) : value);
  const [dateDraft, setDateDraft] = useState(type === 'date' ? toDmyDateInputValue(value) : value);
  const inputRef = useRef<HTMLInputElement>(null);
  const datePickerRef = useRef<HTMLInputElement>(null);
  const calendarButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setDraft(value);
    if (type === 'date') {
      const isoValue = toDateInputValue(value);
      setDateValue(isoValue);
      setDateDraft(toDmyDateInputValue(isoValue));
    }
  }, [value, type, toDateInputValue]);
  useEffect(() => { if (editing) inputRef.current?.focus(); }, [editing]);

  const commit = useCallback(() => {
    let nextValue = draft;
    if (type === 'date') {
      const isoValue = dmyToIso(dateDraft);
      if (dateDraft && !isoValue) {
        setDateDraft(toDmyDateInputValue(dateValue));
        setEditing(false);
        return;
      }
      setDateValue(isoValue);
      nextValue = isoValue ? isoToDmy(isoValue) : '';
    }
    setEditing(false);
    if (nextValue !== value || type === 'date' || alwaysSave) onSave(nextValue);
  }, [draft, dateDraft, dateValue, value, onSave, type, alwaysSave]);

  const openDatePicker = () => {
    const datePicker = datePickerRef.current;
    if (!datePicker) return;
    try {
      if (datePicker.showPicker) datePicker.showPicker();
      else datePicker.click();
    } catch {
      datePicker.click();
    }
  };

  const handleDatePickerChange = (isoValue: string) => {
    const displayValue = isoValue ? isoToDmy(isoValue) : '';
    setDateValue(isoValue);
    setDateDraft(displayValue);
    setEditing(false);
    if (displayValue !== value || alwaysSave) onSave(displayValue);
  };

  if (editing && type === 'date') {
    return (
      <div className="relative flex items-center gap-1 w-full">
        <input ref={inputRef} type="text" value={dateDraft} placeholder="DD/MM/YYYY" inputMode="numeric"
          onChange={(event) => setDateDraft(event.target.value)}
          onBlur={(event) => { if (event.relatedTarget !== calendarButtonRef.current) commit(); }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit();
            if (event.key === 'Escape') {
              const isoValue = toDateInputValue(value);
              setEditing(false);
              setDraft(value);
              setDateValue(isoValue);
              setDateDraft(toDmyDateInputValue(isoValue));
            }
          }}
          className="flex-1 min-w-0 border-[1.5px] border-brand rounded py-0.5 px-1.5 text-[13px] font-sans outline-none bg-brand-light" style={{ ...style }}
        />
        <button ref={calendarButtonRef} type="button" aria-label="Choose task date" title="Choose date" onClick={openDatePicker} onBlur={commit}
          className="w-7 h-7 shrink-0 inline-flex items-center justify-center border border-line rounded-md bg-white text-ink-2 cursor-pointer">
          <Calendar size={14} />
        </button>
        <input ref={datePickerRef} type="date" aria-hidden="true" tabIndex={-1} value={dateValue || ''}
          onChange={(event) => handleDatePickerChange(event.target.value)}
          className="absolute right-[30px] bottom-0 w-px h-px opacity-[0] pointer-events-none"
        />
      </div>
    );
  }

  if (editing) {
    return (
      <input ref={inputRef} type={type} value={draft}
        placeholder={placeholder}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setEditing(false); setDraft(value); } }}
        className="w-full border-[1.5px] border-brand rounded py-0.5 px-1.5 text-[13px] font-sans outline-none bg-brand-light" style={{ ...style }}
      />
    );
  }
  return (
    <span onClick={() => setEditing(true)} title={display && value ? `${value} · Click to edit` : 'Click to edit'}
      className="block overflow-hidden text-ellipsis whitespace-nowrap cursor-text text-[13px] font-sans" style={{ color: value ? C.text : C.text3, fontStyle: value ? 'normal' : 'italic', ...style }}>
      {value ? (display ?? value) : placeholder}
    </span>
  );
};

export const TH: React.CSSProperties = {
  padding: '9px 12px', fontSize: 11, fontWeight: 700, color: C.text2,
  textAlign: 'left', textTransform: 'uppercase', letterSpacing: '0.05em',
  borderBottom: `1px solid ${C.border}`, whiteSpace: 'nowrap', fontFamily: 'Poppins, sans-serif',
};
export const TD: React.CSSProperties = {
  padding: '10px 12px', fontSize: 13, color: C.text,
  borderBottom: `1px solid ${C.border}`, fontFamily: 'Poppins, sans-serif',
};

export const PROJECT_STATUS: Record<string, { bg: string; color: string; label: string }> = {
  'Planning':     { bg: '#FEF3C7', color: '#92400E', label: 'Planning' },
  'Req & Design': { bg: '#DBEAFE', color: '#1E40AF', label: 'Req & Design' },
  'Setup':        { bg: '#FED7AA', color: '#9A3412', label: 'Setup' },
  'Testing':      { bg: '#E9D5FF', color: '#6B21A8', label: 'Testing' },
  'Go Live':      { bg: '#D1FAE5', color: '#065F46', label: 'Go Live' },
  'Hyper Care':   { bg: '#F1F5F9', color: '#475569', label: 'Hyper Care' },
};

export const MILESTONE_STATUS: Record<string, { bg: string; color: string; label: string }> = {
  pending: { bg: '#FEF3C7', color: '#92400E', label: 'Pending' },
  billed:  { bg: '#DBEAFE', color: '#1E40AF', label: 'Billed' },
  paid:    { bg: '#D1FAE5', color: '#065F46', label: 'Paid' },
};

export const ConfirmModal: React.FC<{ message: string; onConfirm: () => void; onCancel: () => void }> = ({ message, onConfirm, onCancel }) => (
  <Modal title="Confirm Delete" onClose={onCancel} width={400}>
    <p className="text-[13px] text-ink-2 mb-6">{message}</p>
    <div className="flex gap-2.5 justify-end">
      <Btn variant="ghost" onClick={onCancel}>Cancel</Btn>
      <Btn variant="danger" onClick={onConfirm}>Delete</Btn>
    </div>
  </Modal>
);
