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
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
      <div style={{ flex: 1, height: 5, background: C.bg2, borderRadius: 3, overflow: 'hidden' }}>
        <div style={{ width: `${value}%`, height: '100%', background: color, borderRadius: 3 }} />
      </div>
      {editing && !isParent ? (
        <input autoFocus type="number" min={0} max={100} value={draft}
          onChange={e => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEditing(false); }}
          style={{ width: 44, textAlign: 'right', border: `1.5px solid ${C.primary}`, borderRadius: 5, padding: '1px 4px', fontSize: 13, fontFamily: 'Poppins, sans-serif', outline: 'none', background: C.primaryBg }}
        />
      ) : (
        <span onClick={() => !isParent && setEditing(true)}
          title={isParent ? 'Auto-calculated' : 'Click to edit'}
          style={{ fontSize: 11, fontWeight: 700, color: isParent ? C.text3 : color, width: 36, textAlign: 'right', cursor: isParent ? 'default' : 'pointer', flexShrink: 0 }}>
          {value}%
        </span>
      )}
    </div>
  );
}

export function MilestoneMark() {
  return (
    <span title="Key milestone (External Status · Key Milestone Tracker)" aria-label="Key milestone"
      style={{ flexShrink: 0, width: 16, height: 16, display: 'inline-grid', placeItems: 'center' }}>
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
        style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 2, height: 20, padding: '0 5px', border: 0, borderRadius: 999, cursor: 'pointer',
          background: done === list.length ? '#D1FAE5' : '#E8F1F8', color: done === list.length ? '#047857' : '#0A3F68', fontSize: 10.5, fontWeight: 700, fontFamily: 'Poppins, sans-serif' }}>
        <FileCheck2 size={12} />{list.length > 1 ? list.length : ''}
      </button>
      {pos && (
        <div role="tooltip" style={{ position: 'fixed', left: pos.x, top: pos.y, zIndex: 1000, width: 270, background: '#fff', border: `1px solid ${C.border}`, borderRadius: 10,
          boxShadow: '0 10px 30px rgba(15,23,42,0.15)', padding: '10px 12px', fontFamily: 'Poppins, sans-serif' }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', color: C.text2, marginBottom: 6 }}>TO DELIVER ({done}/{list.length} done)</div>
          {list.map((d) => (
            <div key={d.deliverableId} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', padding: '4px 0', borderTop: `1px solid ${C.bg2}`, fontSize: 12 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: C.text, minWidth: 0 }}><FileCheck2 size={12} style={{ flexShrink: 0, color: C.text3 }} />{d.name}</span>
              <span style={{ flexShrink: 0, fontSize: 10.5, fontWeight: 600, padding: '0 7px', borderRadius: 999, background: STATUS_INFO[d.status as keyof typeof STATUS_INFO]?.bg || C.bg2, color: STATUS_INFO[d.status as keyof typeof STATUS_INFO]?.fg || C.text2 }}>
                {STATUS_INFO[d.status as keyof typeof STATUS_INFO]?.label || d.status}
              </span>
            </div>
          ))}
          <div style={{ fontSize: 10.5, color: C.text3, marginTop: 6 }}>From the Methodology · manage them in Methodology › Deliverables</div>
        </div>
      )}
    </>
  );
}
