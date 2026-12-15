/**
 * Task Resource by person: avatars (photo, else the member's code in a circle), a picker that finds people
 * by code or name (several per task), and the table cell that opens the picker in place.
 * Stored value: codes joined by commas ("PS,AK,HMC") — see utils/resource.ts.
 */
import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { Member } from '../../types';
import { findMember, memberCode, resolveResource, resourceText, resourceTitle, type ResourceItem } from '../../utils/resource';
import { cx } from '../../utils/cx';

const INTERNAL = ['#0C4C7D', '#1D6FA8', '#0D7672', '#2B5F8F', '#3B6E9E', '#155E75'];
const CLIENT = ['#B5650F', '#C2410C', '#A16207', '#9A3412', '#BE185D', '#7C3AED'];
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/** One person (photo or initials) or a company label. */
export function ResourceAvatar({ item, size = 24, ring = true }: { item: ResourceItem; size?: number; ring?: boolean }) {
  const title = resourceTitle(item);
  if (item.kind === 'company') {
    return (
      <span title={title} className={cx('inline-flex items-center justify-center rounded-md bg-slate-100 text-slate-600 font-semibold whitespace-nowrap px-1.5 shrink-0', ring && 'ring-2 ring-white')}
        style={{ height: size, fontSize: Math.max(9, Math.round(size * 0.42)) }}>{item.code}</span>
    );
  }
  const m = item.member;
  if (m.photo) {
    return <img src={m.photo} alt={title} title={title} className={cx('rounded-full object-cover shrink-0 bg-slate-100', ring && 'ring-2 ring-white')} style={{ width: size, height: size }} />;
  }
  const palette = m.type === 'client' ? CLIENT : INTERNAL;
  return (
    <span title={title} aria-label={title} className={cx('inline-flex items-center justify-center rounded-full text-white font-semibold shrink-0 select-none', ring && 'ring-2 ring-white')}
      style={{ width: size, height: size, background: palette[hash(item.code) % palette.length], fontSize: Math.round(size * (item.code.length > 2 ? 0.34 : 0.42)), letterSpacing: '-0.02em' }}>
      {item.code}
    </span>
  );
}

/** The people (and companies) of a task, overlapping; "+N" when there are more than `max`. */
export function ResourceAvatars({ value, members, max = 4, size = 24, empty = null }: {
  value: string | null | undefined; members: Member[]; max?: number; size?: number; empty?: React.ReactNode;
}) {
  const items = resolveResource(value, members);
  if (!items.length) return <>{empty}</>;
  const shown = items.slice(0, max), more = items.slice(max);
  return (
    <span className="inline-flex items-center" title={items.map(resourceTitle).join('\n')}>
      {shown.map((it, k) => <span key={`${it.kind}-${it.code}`} style={{ marginLeft: k ? -Math.round(size * 0.28) : 0 }}><ResourceAvatar item={it} size={size} /></span>)}
      {more.length > 0 && (
        <span className="inline-flex items-center justify-center rounded-full bg-slate-200 text-slate-600 font-semibold ring-2 ring-white"
          style={{ width: size, height: size, marginLeft: -Math.round(size * 0.28), fontSize: Math.round(size * 0.38) }}>+{more.length}</span>
      )}
    </span>
  );
}

type Option = { item: ResourceItem; label: string; sub: string };

/** Choose people (by code or name) and companies; several allowed. Calls onChange with the stored text. */
export function ResourcePicker({ value, members, companies = [], onChange, autoFocus, onDone, placeholder = 'Type initials or a name…' }: {
  value: string; members: Member[]; companies?: string[]; onChange: (value: string) => void;
  autoFocus?: boolean; /** Enter on an empty box, or Escape */ onDone?: (cancel: boolean) => void; placeholder?: string;
}) {
  const selected = resolveResource(value, members);
  const [q, setQ] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const [hi, setHi] = React.useState(0);
  const input = React.useRef<HTMLInputElement>(null);
  const listId = React.useId();
  React.useEffect(() => { if (autoFocus) input.current?.focus(); }, [autoFocus]);

  const has = (it: ResourceItem) => selected.some((s) => (s.kind === 'person' && it.kind === 'person' ? s.member.id === it.member.id : s.code.toLowerCase() === it.code.toLowerCase()));
  const k = q.trim().toLowerCase();
  const people: Option[] = members
    .map((m) => ({ item: { kind: 'person', token: memberCode(m), code: memberCode(m), member: m } as ResourceItem, label: m.name, sub: [m.type === 'client' ? 'Client' : 'HMC', m.position || m.role].filter(Boolean).join(' · ') }))
    .filter((o) => !has(o.item));
  const comps: Option[] = [...new Set(companies.filter(Boolean))].map((c) => ({ item: { kind: 'company', token: c, code: c } as ResourceItem, label: c, sub: 'Company' })).filter((o) => !has(o.item));
  const score = (o: Option) => {
    if (!k) return 1;
    const code = o.item.code.toLowerCase();
    if (code === k) return 4;
    if (code.startsWith(k)) return 3;
    const m = o.item.kind === 'person' ? o.item.member : null;
    const words = [o.label, m?.nickname, m?.thaiName, m?.email].map((v) => String(v || '').toLowerCase());
    if (words.some((w) => w.split(/[\s.@_-]+/).some((p) => p.startsWith(k)))) return 2;
    if (words.some((w) => w.includes(k))) return 1;
    return 0;
  };
  const options = [...people, ...comps].map((o) => ({ o, s: score(o) })).filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.o.item.code.localeCompare(b.o.item.code)).slice(0, 8).map((x) => x.o);
  const exact = options.some((o) => o.item.code.toLowerCase() === k);
  const free = k && !exact && !findMember(q.trim(), members) ? q.trim() : '';
  const total = options.length + (free ? 1 : 0);

  const commit = (items: ResourceItem[]) => onChange(resourceText(items));
  const add = (it: ResourceItem) => { commit([...selected, it]); setQ(''); setHi(0); input.current?.focus(); };
  const remove = (idx: number) => commit(selected.filter((_, i) => i !== idx));
  const choose = (idx: number) => {
    if (idx < options.length) add(options[idx].item);
    else if (free) add({ kind: 'company', token: free, code: free });
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(total - 1, h + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === 'Enter' || e.key === ',' || e.key === 'Tab') {
      if (k && total) { e.preventDefault(); choose(Math.min(hi, total - 1)); }
      else if (e.key === 'Enter') { e.preventDefault(); onDone?.(false); }
    } else if (e.key === 'Backspace' && !q && selected.length) { remove(selected.length - 1); }
    else if (e.key === 'Escape') { e.preventDefault(); if (open && k) { setQ(''); } else onDone?.(true); }
  };

  return (
    <div className="relative">
      <div className="flex flex-wrap items-center gap-1 min-h-[38px] w-full rounded-lg border-[1.5px] border-line bg-white px-1.5 py-1 focus-within:border-brand cursor-text"
        onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); input.current?.focus(); } }}>
        {selected.map((it, i) => (
          <span key={`${it.kind}-${it.code}`} className="inline-flex items-center gap-1 rounded-full bg-slate-100 pl-0.5 pr-1.5 py-0.5 text-[12px] font-semibold text-ink" title={resourceTitle(it)}>
            <ResourceAvatar item={it} size={20} ring={false} />
            <span className={it.kind === 'person' ? '' : 'pl-0.5'}>{it.kind === 'person' ? it.code : ''}</span>
            <button type="button" aria-label={`Remove ${it.code}`} onClick={() => remove(i)} className="border-0 bg-transparent p-0 cursor-pointer text-ink-3 hover:text-ink grid place-items-center"><X size={12} /></button>
          </span>
        ))}
        <input ref={input} value={q} placeholder={selected.length ? '' : placeholder} aria-label="Resource" role="combobox" aria-expanded={open && total > 0} aria-controls={listId}
          onChange={(e) => { setQ(e.target.value.replace(/,/g, '')); setOpen(true); setHi(0); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)} onKeyDown={onKey}
          className="flex-1 min-w-[90px] border-0 outline-none bg-transparent font-sans text-[13px] text-ink h-7 px-1" />
      </div>
      {open && total > 0 && (
        <ul id={listId} role="listbox" className="absolute left-0 right-0 top-full mt-1 z-[60] max-h-[280px] overflow-auto rounded-lg border border-line bg-white shadow-lg py-1 list-none m-0">
          {options.map((o, i) => (
            <li key={`${o.item.kind}-${o.item.code}`} role="option" aria-selected={i === hi}
              onMouseDown={(e) => { e.preventDefault(); choose(i); }} onMouseEnter={() => setHi(i)}
              className="flex items-center gap-2.5 px-2.5 py-1.5 cursor-pointer" style={i === hi ? { background: '#E8F1F8' } : undefined}>
              <ResourceAvatar item={o.item} size={26} ring={false} />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] text-ink truncate"><b className="font-semibold">{o.item.kind === 'person' ? o.item.code : o.label}</b>{o.item.kind === 'person' ? ` — ${o.label}` : ''}</span>
                <span className="block text-[11px] text-ink-3 truncate">{o.sub}</span>
              </span>
            </li>
          ))}
          {free && (
            <li role="option" aria-selected={hi === options.length} onMouseDown={(e) => { e.preventDefault(); choose(options.length); }} onMouseEnter={() => setHi(options.length)}
              className="px-2.5 py-1.5 cursor-pointer text-[13px] text-ink-2" style={hi === options.length ? { background: '#E8F1F8' } : undefined}>
              Add “<b className="text-ink">{free}</b>” as a company / label
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Table cell: avatars; click to change in place (several people). Saves when the picker closes. */
export function ResourceCell({ value, members, companies, onSave, readOnly }: {
  value: string; members: Member[]; companies?: string[]; onSave: (value: string) => void; readOnly?: boolean;
}) {
  const [edit, setEdit] = React.useState<{ top: number; left: number; width: number } | null>(null);
  const [draft, setDraft] = React.useState(value);
  const cell = React.useRef<HTMLButtonElement>(null);
  const pop = React.useRef<HTMLDivElement>(null);
  const draftRef = React.useRef(draft); draftRef.current = draft;

  const close = React.useCallback((cancel: boolean) => {
    setEdit(null);
    if (!cancel && draftRef.current !== value) onSave(draftRef.current);
  }, [value, onSave]);
  React.useEffect(() => {
    if (!edit) return;
    const out = (e: MouseEvent) => { if (!pop.current?.contains(e.target as Node) && !cell.current?.contains(e.target as Node)) close(false); };
    document.addEventListener('mousedown', out);
    return () => document.removeEventListener('mousedown', out);
  }, [edit, close]);

  const open = () => {
    if (readOnly || !cell.current) return;
    const r = cell.current.getBoundingClientRect();
    const width = Math.max(280, r.width);
    setDraft(value);
    setEdit({ top: r.bottom + 4, left: Math.min(r.left, window.innerWidth - width - 8), width });
  };

  return (
    <>
      <button ref={cell} type="button" onClick={(e) => { e.stopPropagation(); open(); }} disabled={readOnly} title={readOnly ? undefined : 'Click to assign people'}
        className="w-full min-h-[28px] flex items-center border-0 bg-transparent p-0 text-left cursor-pointer disabled:cursor-default">
        <ResourceAvatars value={value} members={members} size={24} empty={<span className="text-ink-3 text-[12px]">—</span>} />
      </button>
      {edit && createPortal(
        <div ref={pop} className="fixed z-[1000] rounded-xl border border-line bg-white p-2 shadow-xl" style={{ top: edit.top, left: edit.left, width: edit.width }}
          onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
          <ResourcePicker value={draft} members={members} companies={companies} onChange={setDraft} autoFocus onDone={close} />
          <div className="mt-1.5 px-0.5 text-[11px] text-ink-3">Enter on an empty box to save · Esc to cancel</div>
        </div>,
        document.body,
      )}
    </>
  );
}
