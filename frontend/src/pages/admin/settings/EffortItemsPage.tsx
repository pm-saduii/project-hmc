import React from 'react';
import toast from 'react-hot-toast';
import { GripVertical, Plus } from 'lucide-react';
import { Btn, C, Modal } from '../../../components/Common';
import { AdminHeader, FormModal, fieldLabel, hint, input, panel } from '../../../components/Admin/AdminUi';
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
        actions={<Btn onClick={newGroup} disabled={!!loadError}><Plus size={14} style={{ marginRight: 6 }} />Add main heading</Btn>} />

      {loadError && (
        <div style={{ padding: '10px 12px', border: `1px solid ${C.red}`, background: C.redBg, color: C.red, fontSize: 13, borderRadius: 8 }}>
          Effort items could not be loaded — run the database migration <code>2026-12-10-effort-items-setup.sql</code> (npm run db:migrate). Until then the Effort tab uses the built-in list. ({loadError})
        </div>
      )}

      {data === null ? <div style={{ fontSize: 13, color: C.text2 }}>Loading…</div> : !loadError && (
        <section data-card="" style={{ ...panel, overflow: 'hidden' }}>
          {groups.length === 0 && <div style={{ padding: 14, fontSize: 13, color: C.text3 }}>No main headings yet.</div>}
          {groups.map((g) => {
            const list = itemsOf(g.id);
            return (
              <div key={g.id}>
                <div draggable
                  onDragStart={() => setDrag({ kind: 'group', id: g.id })}
                  onDragOver={(e) => { if (drag?.kind === 'group') { e.preventDefault(); setOverId(g.id); } }}
                  onDragEnd={() => { setDrag(null); setOverId(''); }}
                  onDrop={() => void drop('group', g.id)}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', background: overId === g.id && drag?.id !== g.id ? C.primaryBg : '#F1F5F9', borderBottom: `1px solid ${C.border}`, borderTop: `1px solid ${C.border}`, marginTop: -1 }}>
                  <span style={{ color: C.text3, cursor: 'grab', display: 'inline-flex' }} title="Drag to reorder main headings"><GripVertical size={14} /></span>
                  <span style={{ flex: 1, fontSize: 13, fontWeight: 700, color: g.active ? C.text : C.text3 }}>
                    {groupLabel(g)}{!g.active && ' (inactive)'}
                  </span>
                  <span style={{ fontSize: 11, color: C.text3 }}>{list.length} item{list.length === 1 ? '' : 's'}</span>
                  <button type="button" onClick={() => newItem(g)} style={{ ...linkBtn(C.primary), fontSize: 11 }}>+ Add item</button>
                  <button type="button" onClick={() => setEditing({ kind: 'group', isNew: false, value: { ...g } })} style={linkBtn(C.primary)}>Edit</button>
                </div>
                {list.length === 0 && <div style={{ padding: '10px 14px 10px 46px', fontSize: 13, color: C.text3, borderBottom: `1px solid ${C.border}` }}>No items.</div>}
                {list.map((i) => (
                  <div key={i.id} draggable
                    onDragStart={(e) => { e.stopPropagation(); setDrag({ kind: 'item', id: i.id, groupId: g.id }); }}
                    onDragOver={(e) => { if (drag?.kind === 'item' && drag.groupId === g.id) { e.preventDefault(); setOverId(i.id); } }}
                    onDragEnd={() => { setDrag(null); setOverId(''); }}
                    onDrop={() => void drop('item', i.id, g.id)}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px 8px 30px', borderBottom: `1px solid ${C.border}`,
                      background: overId === i.id && drag?.id !== i.id ? C.primaryBg : drag?.id === i.id ? C.bg : C.white }}>
                    <span style={{ color: C.text3, cursor: 'grab', display: 'inline-flex' }} title="Drag to reorder within this heading"><GripVertical size={14} /></span>
                    <span style={{ width: 36, fontSize: 12, fontWeight: 600, color: C.text2 }}>{i.code}</span>
                    <span style={{ flex: 1, fontSize: 13, color: i.active && g.active ? C.text : C.text3, minWidth: 0 }}>{i.name}{!i.active && ' (inactive)'}</span>
                    {i.templateRow == null && <span style={{ fontSize: 11, color: '#B45309', whiteSpace: 'nowrap' }} title="Not written to the Excel Budget Control template">not in Excel</span>}
                    <span style={{ fontSize: 11, color: C.text3, whiteSpace: 'nowrap' }}>{usage[i.code] ? `${usage[i.code]} effort line${usage[i.code] > 1 ? 's' : ''}` : ''}</span>
                    <button type="button" onClick={() => setEditing({ kind: 'item', isNew: false, value: { ...i } })} style={linkBtn(C.primary)}>Edit</button>
                  </div>
                ))}
              </div>
            );
          })}
        </section>
      )}
      <div style={hint}>
        Drag to reorder. Projects add the items on Effort › "Set up missing lines". An Effort line is matched to its item by the code, so keep a code unchanged once projects use it.
      </div>

      {editing && (
        <FormModal title={`${editing.isNew ? 'Add' : 'Edit'} ${editing.kind === 'group' ? 'main heading' : 'item'}`} subtitle="Effort Items"
          onClose={() => setEditing(null)} busy={busy}
          footer={<>
            {!editing.isNew && <button type="button" onClick={() => setDeleting(editing)} style={linkBtn('#B91C1C')}>Delete</button>}
            <span style={{ marginLeft: 'auto' }} />
            <Btn variant="ghost" onClick={() => setEditing(null)} disabled={busy}>Cancel</Btn>
            <Btn onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn>
          </>}>
          {editing.kind === 'group' ? <>
            <label style={fieldLabel}>Code
              <input value={editing.value.code} onChange={(e) => setEditing({ ...editing, value: { ...editing.value, code: e.target.value } })} style={{ ...input, width: 100 }} placeholder="5" />
            </label>
            <label style={fieldLabel}>Main heading
              <input value={editing.value.name} autoFocus onChange={(e) => setEditing({ ...editing, value: { ...editing.value, name: e.target.value } })} style={input} placeholder="e.g. Go-live Support" />
            </label>
          </> : <>
            <label style={fieldLabel}>Main heading
              <select value={editing.value.groupId} onChange={(e) => setEditing({ ...editing, value: { ...editing.value, groupId: e.target.value } })} style={{ ...input, padding: '0 10px' }}>
                {groups.map((g) => <option key={g.id} value={g.id}>{groupLabel(g)}</option>)}
              </select>
            </label>
            <label style={fieldLabel}>Code
              <input value={editing.value.code} onChange={(e) => setEditing({ ...editing, value: { ...editing.value, code: e.target.value } })} style={{ ...input, width: 100 }} placeholder="2.7" />
              {inUse > 0 && <span style={{ ...hint, color: '#B45309' }}>{inUse} effort line(s) use code {data?.items.find((i) => i.id === editing.value.id)?.code}; changing it leaves them under "Previous effort lines".</span>}
            </label>
            <label style={fieldLabel}>Item
              <input value={editing.value.name} autoFocus onChange={(e) => setEditing({ ...editing, value: { ...editing.value, name: e.target.value } })} style={input} placeholder="e.g. Report Customization" />
              <span style={hint}>Shown on the Effort tab as "{itemLabel({ code: editing.value.code || '?', name: editing.value.name || '…' })}".</span>
            </label>
            <label style={fieldLabel}>Row in the Excel template
              <select value={editing.value.templateRow ?? ''} onChange={(e) => setEditing({ ...editing, value: { ...editing.value, templateRow: e.target.value ? Number(e.target.value) : null } })} style={{ ...input, padding: '0 10px' }}>
                <option value="">Not in the Excel template</option>
                {TEMPLATE_ROWS.map((r) => <option key={r.row} value={r.row}>Row {r.row} · {r.label}</option>)}
              </select>
              <span style={hint}>The Excel export fills this row of the company template. PDF reports show every item.</span>
            </label>
          </>}
          <label style={{ ...fieldLabel, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={editing.value.active} onChange={(e) => setEditing({ ...editing, value: { ...editing.value, active: e.target.checked } } as Editing)} />
            Active (inactive ones are hidden from projects)
          </label>
        </FormModal>
      )}

      {deleting && (
        <Modal title={`Delete ${deleting.kind === 'group' ? 'main heading' : 'item'}`} onClose={() => !busy && setDeleting(null)} width={460} closeOnBackdrop={false}>
          <p style={{ fontSize: 13, color: C.text2, margin: '0 0 20px', lineHeight: 1.6 }}>
            {deleting.kind === 'group'
              ? <>Delete "{groupLabel(deleting.value)}" and its {itemsOf(deleting.value.id).length} item(s)?{groupUsage(deleting.value) ? ` ${groupUsage(deleting.value)} effort line(s) in projects use them; their man-days are kept and move to "Previous effort lines".` : ''}</>
              : <>Delete "{itemLabel(deleting.value)}"?{usage[deleting.value.code] ? ` ${usage[deleting.value.code]} effort line(s) in projects use it; their man-days are kept and move to "Previous effort lines".` : ''}</>}
            {' '}To hide it without deleting, untick Active instead.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <Btn variant="ghost" onClick={() => setDeleting(null)} disabled={busy}>Cancel</Btn>
            <Btn variant="danger" onClick={() => void remove()} disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</Btn>
          </div>
        </Modal>
      )}
    </>
  );
}
