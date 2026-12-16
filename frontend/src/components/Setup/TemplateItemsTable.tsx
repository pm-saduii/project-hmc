import React from 'react';
import toast from 'react-hot-toast';
import { Plus, Trash2 } from 'lucide-react';
import { compareWbs } from '../../utils';
import type { TaskTemplateItem } from '../../types';
import { Btn, C } from '../Common';

type MethodLists = { phases: { id: string; name: string }[]; deliverables: { id: string; phaseId: string; name: string }[] };
type MethodNames = { phases: Record<string, string>; deliverables: Record<string, string> };

/** The rows of a task template (Settings › Task templates): WBS, name, owner, milestone, internal, methodology link, days, MD. */
export default function TemplateItemsTable({ items, setItems, templateId, isAdmin, inline, methodLists, methodNames, saving }: {
  items: TaskTemplateItem[];
  setItems: React.Dispatch<React.SetStateAction<TaskTemplateItem[]>>;
  templateId: string;
  isAdmin: boolean;
  /** In Settings the whole template shows and the page scrolls; in the dialog the list scrolls. */
  inline?: boolean;
  methodLists: MethodLists;
  methodNames: MethodNames;
  saving: boolean;
}) {
  const updateItemFlag = (index: number, patch: Partial<TaskTemplateItem>) => setItems((prev) => prev.map((it, i) => (i === index ? { ...it, ...patch } : it)));
  const updateItemField = (index: number, field: keyof TaskTemplateItem, value: string) => {
    setItems((prev) => {
      const next = [...prev];
      const current = next[index];
      if (!current) return prev;
      if (field === 'duration' || field === 'effortManday' || field === 'sortOrder' || field === 'level') {
        next[index] = { ...current, [field]: Number(value || 0) } as TaskTemplateItem;
      } else {
        next[index] = { ...current, [field]: value } as TaskTemplateItem;
      }
      return next;
    });
  };

  /** Parent and level follow the WBS ("4.2.3" → parent "4.2", level 2); rows always stay in WBS order. */
  const withWbs = (it: TaskTemplateItem, wbs: string): TaskTemplateItem => {
    const clean = wbs.trim().replace(/\.+$/, '');
    const parts = clean ? clean.split('.') : [];
    return { ...it, wbs: clean, parentWbs: parts.slice(0, -1).join('.'), level: Math.max(0, parts.length - 1) };
  };
  const sortByWbs = (rows: TaskTemplateItem[]) => [...rows].sort((a, b) => (!a.wbs ? 1 : !b.wbs ? -1 : compareWbs(a.wbs, b.wbs)));
  const nextChildWbs = (rows: TaskTemplateItem[], parent: string) => {
    const kids = rows.filter((r) => (r.parentWbs || '') === parent).map((r) => Number(r.wbs.split('.').pop()) || 0);
    return `${parent ? `${parent}.` : ''}${(kids.length ? Math.max(...kids) : 0) + 1}`;
  };
  const blankItem = (): TaskTemplateItem => ({
    id: '', templateId: templateId, wbs: '', parentWbs: '', level: 0, sortOrder: 0, taskName: '', duration: 0, effortManday: 0,
    createdAt: new Date().toISOString(), resource: '', isMilestone: false, visibility: 'external',
  });
  /** Add a row: under `parent` (as its next sub-task) or as the next top-level item; it lands in WBS order. */
  const addItem = (parent = '') => {
    setItems((prev) => sortByWbs([...prev, withWbs(blankItem(), nextChildWbs(prev, parent))]));
  };
  const commitWbs = (index: number) => setItems((prev) => sortByWbs(prev.map((it, i) => (i === index ? withWbs(it, it.wbs) : it))));

  const removeItem = (index: number) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const cellInput: React.CSSProperties = {
    width: '100%', height: '100%', border: 'none', outline: 'none',
    background: 'transparent', fontSize: 11, color: C.text, padding: '0 6px',
    fontFamily: 'inherit',
  };

  return (
    <>
  {/* Compact items table */}
  <div className="border border-line rounded-lg overflow-hidden mt-0.5">
    {/* Header */}
    <div className="grid grid-cols-[64px_64px_1fr_92px_34px_58px_190px_60px_70px_56px] bg-page-2 h-8 border-b border-b-line">
      {['WBS', 'Parent', 'Task Name', 'Owner', '◆', 'Internal', 'Methodology', 'Days', 'MD', ''].map((label) => (
        <div key={label} className="flex items-center py-0 px-1.5 text-[11px] font-bold text-ink-2">
          {label}
        </div>
      ))}
    </div>
    {/* Rows */}
    {/* In Settings (inline) the whole template shows and the page scrolls; in the dialog the list scrolls. */}
    <div style={inline ? undefined : { maxHeight: 340, overflowY: 'auto' }}>
      {items.length === 0 && (
        <div className="h-9 flex items-center justify-center text-[11px] text-ink-3">
          No items — click + Add Row below
        </div>
      )}
      {items.map((item, index) => (
        <div
          key={item.id || `draft-${index}`}
          className="grid grid-cols-[64px_64px_1fr_92px_34px_58px_190px_60px_70px_56px] h-9 border-b border-b-line" style={{ background: index % 2 === 1 ? C.bg2 : C.white }}
        >
          <input style={cellInput} value={item.wbs} onChange={(e) => updateItemField(index, 'wbs', e.target.value)} onBlur={() => commitWbs(index)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} title="Parent and order follow the WBS" />
          <input className="border-l border-l-line" style={{ ...cellInput }} value={item.parentWbs || ''} onChange={(e) => updateItemField(index, 'parentWbs', e.target.value)} />
          <input className="border-l border-l-line" style={{ ...cellInput, fontWeight: Number(item.level || 0) < 2 ? 700 : 400, paddingLeft: 6 + Number(item.level || 0) * 12 }} value={item.taskName} onChange={(e) => updateItemField(index, 'taskName', e.target.value)} />
          <select aria-label="Owner" value={item.resource || ''} onChange={(e) => updateItemFlag(index, { resource: e.target.value })} disabled={!isAdmin}
            className="border-l border-l-line py-0 px-0.5" style={{ ...cellInput }}>
            <option value="">—</option><option value="HMC">HMC</option><option value="Customer">Customer</option><option value="Joint">Joint</option>
          </select>
          <label title="Key milestone" className="flex items-center justify-center border-l border-l-line">
            <input type="checkbox" checked={!!item.isMilestone} disabled={!isAdmin} onChange={(e) => updateItemFlag(index, { isMilestone: e.target.checked })} className="accent-brand" />
          </label>
          <label title="Internal: never shown to the customer" className="flex items-center justify-center gap-[3px] border-l border-l-line text-[11px]">
            <input type="checkbox" checked={item.visibility === 'internal'} disabled={!isAdmin} onChange={(e) => updateItemFlag(index, { visibility: e.target.checked ? 'internal' : 'external' })} className="accent-[#B45309]" />
            {item.visibility === 'internal' ? '🔒' : ''}
          </label>
          {Number(item.level || 0) === 0 ? (
            // Top-level row = a methodology phase: its phase gate links to this task
            <select aria-label={`Methodology phase of ${item.taskName || 'row'}`} title="Methodology phase (the phase gate links to this task)"
              value={item.methodologyPhaseId || ''} disabled={!isAdmin}
              onChange={(e) => {
                const id = e.target.value || null;
                // One top-level row per phase: picking it here clears it from any other row.
                setItems((prev) => prev.map((x, k) => (k === index ? { ...x, methodologyPhaseId: id, deliverableId: null } : id && x.methodologyPhaseId === id ? { ...x, methodologyPhaseId: null } : x)));
              }}
              className="border-l border-l-line py-0 px-0.5" style={{ ...cellInput, color: item.methodologyPhaseId ? C.primary : C.text3, fontWeight: item.methodologyPhaseId ? 600 : 400 }}>
              <option value="">— no phase —</option>
              {methodLists.phases.map((p) => <option key={p.id} value={p.id}>Phase · {p.name}</option>)}
              {item.methodologyPhaseId && !methodLists.phases.some((p) => p.id === item.methodologyPhaseId) && <option value={item.methodologyPhaseId}>{methodNames.phases[item.methodologyPhaseId] || 'Inactive phase'}</option>}
            </select>
          ) : (
            // Task row: the deliverable this task produces (linked to the task when the template is applied)
            <select aria-label={`Deliverable of ${item.taskName || 'row'}`} title="Deliverable produced by this task"
              value={item.deliverableId || ''} disabled={!isAdmin}
              onChange={(e) => {
                const id = e.target.value || null;
                // One task produces a deliverable: picking it here moves it from any other row.
                const other = id ? items.find((x, k) => k !== index && x.deliverableId === id) : undefined;
                setItems((prev) => prev.map((x, k) => (k === index ? { ...x, deliverableId: id, methodologyPhaseId: null } : id && x.deliverableId === id ? { ...x, deliverableId: null } : x)));
                if (other) toast(`Moved from ${other.wbs || 'another row'} ${other.taskName}`.trim());
              }}
              className="border-l border-l-line py-0 px-0.5" style={{ ...cellInput, color: item.deliverableId ? '#047857' : C.text3, fontWeight: item.deliverableId ? 600 : 400 }}>
              <option value="">— no deliverable —</option>
              {methodLists.phases.map((p) => {
                const list = methodLists.deliverables.filter((d) => d.phaseId === p.id);
                return list.length ? (
                  <optgroup key={p.id} label={p.name}>
                    {list.map((d) => {
                      const usedBy = items.find((x, k) => k !== index && x.deliverableId === d.id);
                      return <option key={d.id} value={d.id}>📄 {d.name}{usedBy ? ` (used by ${usedBy.wbs || 'another row'})` : ''}</option>;
                    })}
                  </optgroup>
                ) : null;
              })}
              {item.deliverableId && !methodLists.deliverables.some((d) => d.id === item.deliverableId) && <option value={item.deliverableId}>{methodNames.deliverables[item.deliverableId] || 'Inactive deliverable'}</option>}
            </select>
          )}
          <input className="border-l border-l-line text-right" style={{ ...cellInput }} type="number" value={item.duration || 0} onChange={(e) => updateItemField(index, 'duration', e.target.value)} />
          <input className="border-l border-l-line text-right" style={{ ...cellInput }} type="number" value={item.effortManday || 0} onChange={(e) => updateItemField(index, 'effortManday', e.target.value)} />
          <div className="flex items-center justify-center border-l border-l-line">
            <button type="button" onClick={() => addItem(item.wbs)} disabled={!isAdmin || !item.wbs || Number(item.level || 0) >= 2}
              title={`Add a sub-task under ${item.wbs}`}
              className="border-0 text-brand p-1 flex items-center" style={{ background: 'none', cursor: isAdmin ? 'pointer' : 'default', opacity: isAdmin && item.wbs && Number(item.level || 0) < 2 ? 1 : 0.25 }}>
              <Plus size={13} />
            </button>
            <button
              type="button"
              onClick={() => removeItem(index)}
              disabled={!isAdmin}
              className="border-0 text-red-500 p-1 flex items-center" style={{ background: 'none', cursor: isAdmin ? 'pointer' : 'default', opacity: isAdmin ? 1 : 0.3 }}
              title="Delete row"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>
      ))}
    </div>
  </div>

  {/* Add row */}
  <div className="flex justify-between items-center gap-2 mt-0.5">
    <Btn small variant="ghost" onClick={() => addItem()} disabled={!isAdmin} title="Add the next top-level item (use + on a row to add a sub-task under it)">
      <Plus size={13} /> Add Row
    </Btn>
    {saving && <span role="status" className="text-ink-3 text-[11px]">Saving…</span>}
  </div>
    </>
  );
}
