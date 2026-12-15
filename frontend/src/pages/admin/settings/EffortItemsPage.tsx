import { cx } from '../../../utils/cx';
import React from 'react';
import toast from 'react-hot-toast';
import { GripVertical, Plus } from 'lucide-react';
import { Btn, C, Modal } from '../../../components/Common';
import { AdminHeader, FormModal, tw } from '../../../components/Admin/AdminUi';
import { useStore } from '../../../store';
import { supabase } from '../../../services/supabase';
import {
  deleteEffortGroup, deleteEffortItem, groupLabel, itemLabel, loadEffortItems, saveEffortGroup, saveEffortItem, saveEffortOrder,
  type EffortItem, type EffortItemGroup, type EffortItemSetup,
} from '../../../services/effortItems';
import { standardLineOf, DEFAULT_STANDARD_LINES } from '../../../utils/budgetControl';
import { linkBtn } from './LookupListPage';

type Editing =
  | { kind: 'group'; isNew: boolean; value: EffortItemGroup }
  | { kind: 'item'; isNew: boolean; value: EffortItem };

const TEMPLATE_ROWS = DEFAULT_STANDARD_LINES.map((l) => ({ row: l.row as number, label: l.name }));
const byOrder = <T extends { sortOrder: number; code: string }>(a: T, b: T) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code, undefined, { numeric: true });

/** Settings › Effort Items: main headings and their items (the Budget Control lines on the Effort tab). */
export default function EffortItemsPage({ eyebrow, description }: { eyebrow: string; description: string }) {
  const fetchEffortLines = useStore((s) => s.fetchEffortLines);
  const [data, setData] = React.useState<EffortItemSetup | null>(null);
  const [loadError, setLoadError] = React.useState('');
  const [usage, setUsage] = React.useState<Record<string, number>>({});
  const [editing, setEditing] = React.useState<Editing | null>(null);
  const [deleting, setDeleting] = React.useState<Editing | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [drag, setDrag] = React.useState<{ kind: 'group' | 'item'; id: string; groupId?: string } | null>(null);
  const [overId, setOverId] = React.useState('');

  const reload = React.useCallback(async () => {
    try { setData(await loadEffortItems()); setLoadError(''); }
    catch (e) { setData({ groups: [], items: [] }); setLoadError(e instanceof Error ? e.message : 'Could not load'); }
    await fetchEffortLines(); // the Effort tab and reports pick up the change
  }, [fetchEffortLines]);
  React.useEffect(() => { void reload(); }, [reload]);

  // Effort lines per item code, across all projects (warns before a code change or delete).
  React.useEffect(() => {
    if (!data) return;
    let alive = true;
    void supabase.from('efforts').select('module').then(({ data: rows }) => {
      if (!alive) return;
      const counts: Record<string, number> = {};
      (rows || []).forEach((r: { module: string }) => { const l = standardLineOf(r.module); if (l) counts[l.code] = (counts[l.code] || 0) + 1; });
      setUsage(counts);
    });
    return () => { alive = false; };
  }, [data]);

  const groups = (data?.groups || []).slice().sort(byOrder);
  const itemsOf = (groupId: string) => (data?.items || []).filter((i) => i.groupId === groupId).sort(byOrder);
  const groupUsage = (g: EffortItemGroup) => itemsOf(g.id).reduce((a, i) => a + (usage[i.code] || 0), 0);

  const newGroup = () => {
    const next = Math.max(0, ...groups.map((g) => Number(g.code) || 0)) + 1;
    setEditing({ kind: 'group', isNew: true, value: { id: '', code: String(next), name: '', sortOrder: groups.length + 1, active: true } });
  };
  const newItem = (g: EffortItemGroup) => {
    const list = itemsOf(g.id);
    const next = Math.max(0, ...list.map((i) => Number(i.code.split('.').pop()) || 0)) + 1;
    setEditing({ kind: 'item', isNew: true, value: { id: '', groupId: g.id, code: `${g.code}.${next}`, name: '', templateRow: null, sortOrder: list.length + 1, active: true } });
  };

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      if (editing.kind === 'group') await saveEffortGroup(editing.value);
      else {
        const original = data?.items.find((i) => i.id === editing.value.id);
        const moved = original && original.groupId !== editing.value.groupId;
        await saveEffortItem(moved ? { ...editing.value, sortOrder: itemsOf(editing.value.groupId).length + 1 } : editing.value);
      }
      toast.success(editing.isNew ? 'Added' : 'Saved');
      setEditing(null);
      await reload();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      if (deleting.kind === 'group') await deleteEffortGroup(deleting.value.id);
      else await deleteEffortItem(deleting.value.id);
      toast.success('Deleted');
      setDeleting(null); setEditing(null);
      await reload();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not delete'); }
    finally { setBusy(false); }
  };

  const drop = async (kind: 'group' | 'item', targetId: string, groupId?: string) => {
    const d = drag;
    setDrag(null); setOverId('');
    if (!d || d.kind !== kind || d.id === targetId || (kind === 'item' && d.groupId !== groupId)) return;
    const ids = (kind === 'group' ? groups : itemsOf(groupId!)).map((x) => x.id);
    ids.splice(ids.indexOf(targetId), 0, ids.splice(ids.indexOf(d.id), 1)[0]);
    try { await saveEffortOrder(kind === 'group' ? 'effort_item_groups' : 'effort_items', ids); await reload(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save the order'); }
  };

  const inUse = editing?.kind === 'item' && !editing.isNew ? usage[data?.items.find((i) => i.id === editing.value.id)?.code || ''] || 0 : 0;

  return (
    <>
      <AdminHeader eyebrow={eyebrow} title="Effort Items" description={description}
        actions={<Btn onClick={newGroup} disabled={!!loadError}><Plus size={14} className="mr-1.5" />Add main heading</Btn>} />

      {loadError && (
        <div className="py-2.5 px-3 border border-red-500 bg-red-100 text-red-500 text-[13px] rounded-lg">
          Effort items could not be loaded — run the database migration <code>2026-12-10-effort-items-setup.sql</code> (npm run db:migrate). Until then the Effort tab uses the built-in list. ({loadError})
        </div>
      )}

      {data === null ? <div className="text-[13px] text-ink-2">Loading…</div> : !loadError && (
        <section data-card="" className={cx(tw.panel, '!overflow-hidden')}>
          {groups.length === 0 && <div className="p-3.5 text-[13px] text-ink-3">No main headings yet.</div>}
          {groups.map((g) => {
            const list = itemsOf(g.id);
            return (
              <div key={g.id}>
                <div draggable
                  onDragStart={() => setDrag({ kind: 'group', id: g.id })}
                  onDragOver={(e) => { if (drag?.kind === 'group') { e.preventDefault(); setOverId(g.id); } }}
                  onDragEnd={() => { setDrag(null); setOverId(''); }}
                  onDrop={() => void drop('group', g.id)}
                  className="flex items-center gap-2 py-2 px-3.5 border-b border-b-line border-t border-t-line -mt-px" style={{ background: overId === g.id && drag?.id !== g.id ? C.primaryBg : '#F1F5F9' }}>
                  <span className="text-ink-3 cursor-grab inline-flex" title="Drag to reorder main headings"><GripVertical size={14} /></span>
                  <span className="flex-1 text-[13px] font-bold" style={{ color: g.active ? C.text : C.text3 }}>
                    {groupLabel(g)}{!g.active && ' (inactive)'}
                  </span>
                  <span className="text-[11px] text-ink-3">{list.length} item{list.length === 1 ? '' : 's'}</span>
                  <button type="button" onClick={() => newItem(g)} className="text-[11px]" style={{ ...linkBtn(C.primary) }}>+ Add item</button>
                  <button type="button" onClick={() => setEditing({ kind: 'group', isNew: false, value: { ...g } })} style={linkBtn(C.primary)}>Edit</button>
                </div>
                {list.length === 0 && <div className="pt-2.5 pr-3.5 pb-2.5 pl-[46px] text-[13px] text-ink-3 border-b border-b-line">No items.</div>}
                {list.map((i) => (
                  <div key={i.id} draggable
                    onDragStart={(e) => { e.stopPropagation(); setDrag({ kind: 'item', id: i.id, groupId: g.id }); }}
                    onDragOver={(e) => { if (drag?.kind === 'item' && drag.groupId === g.id) { e.preventDefault(); setOverId(i.id); } }}
                    onDragEnd={() => { setDrag(null); setOverId(''); }}
                    onDrop={() => void drop('item', i.id, g.id)}
                    className="flex items-center gap-2.5 pt-2 pr-3.5 pb-2 pl-[30px] border-b border-b-line" style={{ background: overId === i.id && drag?.id !== i.id ? C.primaryBg : drag?.id === i.id ? C.bg : C.white }}>
                    <span className="text-ink-3 cursor-grab inline-flex" title="Drag to reorder within this heading"><GripVertical size={14} /></span>
                    <span className="w-9 text-[12px] font-semibold text-ink-2">{i.code}</span>
                    <span className="flex-1 text-[13px] min-w-0" style={{ color: i.active && g.active ? C.text : C.text3 }}>{i.name}{!i.active && ' (inactive)'}</span>
                    {i.templateRow == null && <span className="text-[11px] text-[#B45309] whitespace-nowrap" title="Not written to the Excel Budget Control template">not in Excel</span>}
                    <span className="text-[11px] text-ink-3 whitespace-nowrap">{usage[i.code] ? `${usage[i.code]} effort line${usage[i.code] > 1 ? 's' : ''}` : ''}</span>
                    <button type="button" onClick={() => setEditing({ kind: 'item', isNew: false, value: { ...i } })} style={linkBtn(C.primary)}>Edit</button>
                  </div>
                ))}
              </div>
            );
          })}
        </section>
      )}
      <div className={tw.hint}>
        Drag to reorder. Projects add the items on Effort › "Set up missing lines". An Effort line is matched to its item by the code, so keep a code unchanged once projects use it.
      </div>

      {editing && (
        <FormModal title={`${editing.isNew ? 'Add' : 'Edit'} ${editing.kind === 'group' ? 'main heading' : 'item'}`} subtitle="Effort Items"
          onClose={() => setEditing(null)} busy={busy}
          footer={<>
            {!editing.isNew && <button type="button" onClick={() => setDeleting(editing)} style={linkBtn('#B91C1C')}>Delete</button>}
            <span className="ml-auto" />
            <Btn variant="ghost" onClick={() => setEditing(null)} disabled={busy}>Cancel</Btn>
            <Btn onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn>
          </>}>
          {editing.kind === 'group' ? <>
            <label className={tw.fieldLabel}>Code
              <input value={editing.value.code} onChange={(e) => setEditing({ ...editing, value: { ...editing.value, code: e.target.value } })} className={cx(tw.input, '!w-[100px]')} placeholder="5" />
            </label>
            <label className={tw.fieldLabel}>Main heading
              <input value={editing.value.name} autoFocus onChange={(e) => setEditing({ ...editing, value: { ...editing.value, name: e.target.value } })} className={tw.input} placeholder="e.g. Go-live Support" />
            </label>
          </> : <>
            <label className={tw.fieldLabel}>Main heading
              <select value={editing.value.groupId} onChange={(e) => setEditing({ ...editing, value: { ...editing.value, groupId: e.target.value } })} className={cx(tw.input, '!py-0 !px-2.5')}>
                {groups.map((g) => <option key={g.id} value={g.id}>{groupLabel(g)}</option>)}
              </select>
            </label>
            <label className={tw.fieldLabel}>Code
              <input value={editing.value.code} onChange={(e) => setEditing({ ...editing, value: { ...editing.value, code: e.target.value } })} className={cx(tw.input, '!w-[100px]')} placeholder="2.7" />
              {inUse > 0 && <span className={cx(tw.hint, '!text-[#B45309]')}>{inUse} effort line(s) use code {data?.items.find((i) => i.id === editing.value.id)?.code}; changing it leaves them under "Previous effort lines".</span>}
            </label>
            <label className={tw.fieldLabel}>Item
              <input value={editing.value.name} autoFocus onChange={(e) => setEditing({ ...editing, value: { ...editing.value, name: e.target.value } })} className={tw.input} placeholder="e.g. Report Customization" />
              <span className={tw.hint}>Shown on the Effort tab as "{itemLabel({ code: editing.value.code || '?', name: editing.value.name || '…' })}".</span>
            </label>
            <label className={tw.fieldLabel}>Row in the Excel template
              <select value={editing.value.templateRow ?? ''} onChange={(e) => setEditing({ ...editing, value: { ...editing.value, templateRow: e.target.value ? Number(e.target.value) : null } })} className={cx(tw.input, '!py-0 !px-2.5')}>
                <option value="">Not in the Excel template</option>
                {TEMPLATE_ROWS.map((r) => <option key={r.row} value={r.row}>Row {r.row} · {r.label}</option>)}
              </select>
              <span className={tw.hint}>The Excel export fills this row of the company template. PDF reports show every item.</span>
            </label>
          </>}
          <label className={cx(tw.fieldLabel, '!flex-row !items-center !gap-2')}>
            <input type="checkbox" checked={editing.value.active} onChange={(e) => setEditing({ ...editing, value: { ...editing.value, active: e.target.checked } } as Editing)} />
            Active (inactive ones are hidden from projects)
          </label>
        </FormModal>
      )}

      {deleting && (
        <Modal title={`Delete ${deleting.kind === 'group' ? 'main heading' : 'item'}`} onClose={() => !busy && setDeleting(null)} width={460} closeOnBackdrop={false}>
          <p className="text-[13px] text-ink-2 mt-0 mx-0 mb-5 leading-[1.6]">
            {deleting.kind === 'group'
              ? <>Delete "{groupLabel(deleting.value)}" and its {itemsOf(deleting.value.id).length} item(s)?{groupUsage(deleting.value) ? ` ${groupUsage(deleting.value)} effort line(s) in projects use them; their man-days are kept and move to "Previous effort lines".` : ''}</>
              : <>Delete "{itemLabel(deleting.value)}"?{usage[deleting.value.code] ? ` ${usage[deleting.value.code]} effort line(s) in projects use it; their man-days are kept and move to "Previous effort lines".` : ''}</>}
            {' '}To hide it without deleting, untick Active instead.
          </p>
          <div className="flex gap-2.5 justify-end">
            <Btn variant="ghost" onClick={() => setDeleting(null)} disabled={busy}>Cancel</Btn>
            <Btn variant="danger" onClick={() => void remove()} disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</Btn>
          </div>
        </Modal>
      )}
    </>
  );
}
