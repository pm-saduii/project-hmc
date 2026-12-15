import React, { useState } from 'react';
import { FileCheck2, Flag } from 'lucide-react';
import { STATUS_INFO } from '../../services/methodology';
import { C } from '../Common';

export function PctCell({ value, isParent, onSave }: { value: number; isParent: boolean; onSave: (n: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState(String(value));
  const color = value >= 100 ? C.green : value >= 60 ? C.blue : C.primary;
  const commit = () => {
    setEditing(false);
    const n = Math.min(100, Math.max(0, parseInt(draft) || 0));
    if (n !== value) onSave(n);
    setDraft(String(n));
  };
  return (
    <div className="flex items-center gap-1.5 w-full">
      <div className="flex-1 h-[5px] bg-page-2 rounded-[3px] overflow-hidden">
        <div className="h-full rounded-[3px]" style={{ width: `${value}%`, background: color }} />
      </div>
      {editing && !isParent ? (
        <input autoFocus type="number" min={0} max={100} value={draft}
          onChange={e => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEditing(false); }}
          className="w-11 text-right border-[1.5px] border-brand rounded-[5px] py-px px-1 text-[13px] font-sans outline-none bg-brand-light"
        />
      ) : (
        <span onClick={() => !isParent && setEditing(true)}
          title={isParent ? 'Auto-calculated' : 'Click to edit'}
          className="text-[11px] font-bold w-9 text-right shrink-0" style={{ color: isParent ? C.text3 : color, cursor: isParent ? 'default' : 'pointer' }}>
          {value}%
        </span>
      )}
    </div>
  );
}

export function MilestoneMark() {
  return (
    <span title="Key milestone (External Status · Key Milestone Tracker)" aria-label="Key milestone"
      className="shrink-0 w-4 h-4 inline-grid place-items-center">
      <Flag size={13} color="#D97706" fill="#FCD34D" strokeWidth={2.2} aria-hidden="true" />
    </span>
  );
}

/** Deliverables produced by the task: one icon (with a count); hover or click lists what has to be delivered. */
export function DeliverablesMark({ list }: { list: { deliverableId: string; name: string; status: string }[] }) {
  const ref = React.useRef<HTMLButtonElement | null>(null);
  const [pos, setPos] = React.useState<{ x: number; y: number } | null>(null);
  const [pinned, setPinned] = React.useState(false);
  const show = () => { const r = ref.current?.getBoundingClientRect(); if (r) setPos({ x: Math.min(r.left, window.innerWidth - 280), y: r.bottom + 6 }); };
  const hide = () => { if (!pinned) setPos(null); };
  React.useEffect(() => {
    if (!pinned) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) { setPinned(false); setPos(null); } };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [pinned]);
  const done = list.filter((d) => ['signed', 'final', 'not_required'].includes(d.status)).length;
  return (
    <>
      <button ref={ref} type="button" aria-label={`${list.length} deliverable${list.length > 1 ? 's' : ''} to send`}
        onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
        onClick={(e) => { e.stopPropagation(); setPinned((p) => !p); show(); }}
        className="shrink-0 inline-flex items-center gap-0.5 h-5 py-0 px-[5px] border-0 rounded-full cursor-pointer text-[10.5px] font-bold font-sans" style={{ background: done === list.length ? '#D1FAE5' : '#E8F1F8', color: done === list.length ? '#047857' : '#0A3F68' }}>
        <FileCheck2 size={12} />{list.length > 1 ? list.length : ''}
      </button>
      {pos && (
        <div role="tooltip" className="fixed z-[1000] w-[270px] bg-[#fff] border border-line rounded-[10px] shadow-[0_10px_30px_rgba(15,23,42,0.15)] py-2.5 px-3 font-sans" style={{ left: pos.x, top: pos.y }}>
          <div className="text-[11px] font-bold tracking-[0.05em] text-ink-2 mb-1.5">TO DELIVER ({done}/{list.length} done)</div>
          {list.map((d) => (
            <div key={d.deliverableId} className="flex justify-between gap-2 items-center py-1 px-0 border-t border-t-page-2 text-[12px]">
              <span className="flex items-center gap-1.5 text-ink min-w-0"><FileCheck2 size={12} className="shrink-0 text-ink-3" />{d.name}</span>
              <span className="shrink-0 text-[10.5px] font-semibold py-0 px-[7px] rounded-full" style={{ background: STATUS_INFO[d.status as keyof typeof STATUS_INFO]?.bg || C.bg2, color: STATUS_INFO[d.status as keyof typeof STATUS_INFO]?.fg || C.text2 }}>
                {STATUS_INFO[d.status as keyof typeof STATUS_INFO]?.label || d.status}
              </span>
            </div>
          ))}
          <div className="text-[10.5px] text-ink-3 mt-1.5">From the Methodology · manage them in Methodology › Deliverables</div>
        </div>
      )}
    </>
  );
}
