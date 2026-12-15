import { changeRequests as crData, type CRWithItems as CRWithItemsRow } from '../../queries/projectData';
import React, { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, ChevronDown, ChevronUp, FileText } from 'lucide-react';
import CrFormModal from '../Documents/CrFormModal';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import toast from 'react-hot-toast';
import { useStore } from '../../store';
import { StatStrip, Card, Btn, Badge, Modal, FormRow, Input, Select, Textarea, ConfirmModal, C } from '../Common';
import { fmtDate, fmtMoney, PROCESS_STATUS_STYLE, todayISO } from '../../utils';
import type { ChangeRequest, CRItem } from '../../types';

const STATUSES = ['Draft', 'Submitted', 'Under Review', 'Approved', 'Rejected', 'Implemented', 'Close'] as const;

interface Props { projectId: string; }

type CRWithItems = ChangeRequest & { items: CRItem[] };

const EMPTY: CRWithItemsRow[] = [];

export default function ChangeRequestTab({ projectId }: Props) {
  const { members, activeProject, fetchMembers } = useStore();
  const changeRequests = crData.useList(projectId).data ?? EMPTY;
  const { create: createCR, update: updateCR, remove: deleteCR } = crData.useMutations(projectId);
  const permissions = useRolePermissions();
  const [formFor, setFormFor] = useState<CRWithItems | null>(null);
  const [modal, setModal]       = useState<Partial<CRWithItems> | null>(null);
  const [deleting, setDeleting] = useState<CRWithItems | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [windowWidth, setWindowWidth] = useState<number>(typeof window !== 'undefined' ? window.innerWidth : 1024);
  const isMobile = windowWidth < 768;

  useEffect(() => {
    fetchMembers(projectId);
  }, [projectId]);

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const toggle = (id: string) => setExpanded(p => { const s = new Set(p); s.has(id) ? s.delete(id) : s.add(id); return s; });

  const totalMD    = changeRequests.reduce((s, c) => s + (c.totalManday || 0), 0);
  const totalDisc  = changeRequests.reduce((s, c) => s + (c.discount || 0), 0);
  const openCount  = changeRequests.filter(c => c.status === 'Submitted' || c.status === 'Under Review').length;

  const handleSave = async (form: Partial<CRWithItems>) => {
    try {
      if (form.id) { await updateCR(form.id, { ...form, projectId }); toast.success('CR updated'); }
      else         { await createCR({ ...form, projectId }); toast.success('CR created'); }
      setModal(null);
    } catch { toast.error('Failed to save CR'); }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try { await deleteCR(deleting.id); toast.success('Deleted'); }
    catch { toast.error('Failed to delete'); }
    setDeleting(null);
  };

  return (
    <div className="p-6">
      {/* Summary */}
      <StatStrip items={[
        { label: 'Total CRs',      value: changeRequests.length, color: C.primary, icon: '📝' },
        { label: 'Total Manday',   value: `${totalMD} MD`,       color: C.amber,   icon: '⚡' },
        { label: 'Open / Pending', value: openCount,             color: openCount > 0 ? C.red : C.green, icon: '🔄' },
      ]} />

      <div className="flex justify-end mb-3.5">
        <Btn onClick={() => setModal({})} small><Plus size={14} /> Add CR</Btn>
      </div>

      {changeRequests.length === 0 && (
        <Card style={{ padding: 40, textAlign: 'center', color: C.text3 }}>No change requests yet.</Card>
      )}

      {changeRequests.map((cr, i) => {
        const ss  = PROCESS_STATUS_STYLE[cr.status] ?? PROCESS_STATUS_STYLE['N/A'];
        const isExp = expanded.has(cr.id);
        return (
          <Card key={cr.id} style={{ marginBottom: 14, overflow: 'hidden' }}>
            {/* CR Header */}
            <div className="flex py-3 px-4 gap-3 cursor-pointer" style={{ flexDirection: isMobile ? 'column' : 'row', alignItems: isMobile ? 'stretch' : 'center', background: i % 2 === 0 ? C.white : C.bg }}
              onClick={() => toggle(cr.id)}>
              <div className="w-7 h-7 rounded-lg bg-brand-light flex items-center justify-center text-[11px] font-bold text-brand shrink-0">
                {cr.crId || `CR${i + 1}`}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-bold text-ink">{cr.title || '—'}</div>
                <div className="text-[11px] text-ink-2 mt-0.5">
                  Requested by: {cr.requestedBy || '—'} · {fmtDate(cr.requestDate)} · {cr.totalManday} MD · Discount: {fmtMoney(cr.discount)}฿
                </div>
              </div>
              <Badge bg={ss.bg} color={ss.color}>{cr.status}</Badge>
              <div className="flex gap-1.5 shrink-0 items-center">
                <button onClick={e => { e.stopPropagation(); setFormFor(cr); }} title="Change Request Form (Word)"
                  className="inline-flex items-center gap-1 bg-white border border-line rounded-md py-[3px] px-2 text-[11px] text-brand cursor-pointer font-semibold">
                  <FileText size={11} />CR form
                </button>
                <button onClick={e => { e.stopPropagation(); setModal(cr); }}
                  className="bg-brand-light border-0 rounded-md py-1 px-2.5 text-[11px] text-brand cursor-pointer font-semibold">
                  <Pencil size={11} />
                </button>
                <button onClick={e => { e.stopPropagation(); setDeleting(cr); }}
                  className="bg-red-100 border-0 rounded-md py-1 px-2.5 text-[11px] text-red-500 cursor-pointer font-semibold">
                  <Trash2 size={11} />
                </button>
                {isExp ? <ChevronUp size={14} color={C.text3} /> : <ChevronDown size={14} color={C.text3} />}
              </div>
            </div>

            {/* CR Items — expanded */}
            {isExp && (
              <div className="border-t border-t-line pt-0 px-4 pb-3">
                <div className="text-[13px] font-semibold text-ink-2 pt-2.5 px-0 pb-1.5">CR Items</div>
                {cr.items?.length === 0 && <div className="text-[11px] text-ink-3">No items</div>}
                {cr.items?.map((item, j) => (
                  <div key={item.id} className="flex gap-3 py-1.5 px-2.5 rounded-md mb-1 text-[13px]" style={{ background: j % 2 === 0 ? C.bg : C.white }}>
                    <span className="font-semibold text-ink-2 min-w-5">{j + 1}.</span>
                    <span className="flex-1 text-ink">{item.detail}</span>
                    <span className="font-semibold text-amber-500 shrink-0">{item.manday} MD</span>
                  </div>
                ))}
                {cr.notes && <div className="text-[11px] text-ink-2 mt-2 py-2 px-2.5 bg-page rounded-md">📌 {cr.notes}</div>}
                <div className="flex gap-4 mt-2.5 text-[11px] text-ink-2">
                  <span>Approved by: <strong>{cr.approvedBy || '—'}</strong></span>
                  <span>Approval date: <strong>{fmtDate(cr.approvalDate)}</strong></span>
                </div>
              </div>
            )}
          </Card>
        );
      })}

      {modal !== null && <CRModal data={modal} onClose={() => setModal(null)} onSave={handleSave} />}
      {deleting && <ConfirmModal message={`Delete CR "${deleting.crId}"?`} onConfirm={handleDelete} onCancel={() => setDeleting(null)} />}
      {formFor && activeProject && (
        <CrFormModal cr={formFor} project={activeProject} members={members.filter((m) => m.projectId === projectId)}
          canEdit={permissions.getScreenAccess('cr') === 'full'} onClose={() => setFormFor(null)}
          onSaved={() => { void crData.fetch(projectId, true); }} />
      )}
    </div>
  );
}

// ── CR Modal ──────────────────────────────────────────────────────────────────
function CRModal({ data, onClose, onSave }: { data: Partial<CRWithItems>; onClose: () => void; onSave: (f: Partial<CRWithItems>) => void }) {
  const { members } = useStore();
  const [form, setForm] = useState<Partial<CRWithItems>>({
    crId: '', title: '', requestedBy: '', requestDate: todayISO(), approvedBy: '',
    approvalDate: '', totalManday: 0, discount: 0, status: 'Draft', notes: '', items: [],
    ...data,
  });
  const [items, setItems] = useState<Partial<CRItem>[]>(data.items ? [...data.items] : [{ detail: '', manday: 0 }]);
  const up = (k: string, v: string | number) => setForm(p => ({ ...p, [k]: v }));
  const memberNames = members.map(m => m.name).filter(Boolean);

  const addItem   = () => setItems(p => [...p, { detail: '', manday: 0 }]);
  const removeItem = (i: number) => setItems(p => p.filter((_, j) => j !== i));
  const updateItem = (i: number, k: string, v: string | number) =>
    setItems(p => p.map((item, j) => j === i ? { ...item, [k]: v } : item));

  const totalMD = items.reduce((s, i) => s + (Number(i.manday) || 0), 0);

  return (
    <Modal title={form.id ? 'Edit Change Request' : 'New Change Request'} onClose={onClose} width={640}>
      <div className="grid grid-cols-[repeat(auto-fit,_minmax(220px,_1fr))] gap-3">
        <FormRow label="CR ID" required><Input autoFocus value={form.crId ?? ''} onChange={v => up('crId', v)} placeholder="CR-001" /></FormRow>
        <FormRow label="Title" required><Input value={form.title ?? ''} onChange={v => up('title', v)} placeholder="Short description of the change" /></FormRow>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,_minmax(220px,_1fr))] gap-3">
        <FormRow label="Requested By"><>
          <Input value={form.requestedBy ?? ''} onChange={v => up('requestedBy', v)} placeholder="Requested by" list="cr-member-options" />
          <datalist id="cr-member-options">
            {memberNames.map(name => <option key={name} value={name} />)}
          </datalist>
        </></FormRow>
        <FormRow label="Request Date"><Input type="date" value={form.requestDate ?? ''} onChange={v => up('requestDate', v)} /></FormRow>
        <FormRow label="Status">
          <Select value={form.status ?? 'Draft'} onChange={v => up('status', v)} options={STATUSES.map(s => ({ value: s, label: s }))} />
        </FormRow>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,_minmax(220px,_1fr))] gap-3">
        <FormRow label="Approved By"><Input value={form.approvedBy ?? ''} onChange={v => up('approvedBy', v)} placeholder="Approved by" list="cr-member-options" /></FormRow>
        <FormRow label="Approval Date"><Input type="date" value={form.approvalDate ?? ''} onChange={v => up('approvalDate', v)} /></FormRow>
        <FormRow label="Discount (฿)"><Input type="number" value={form.discount ?? 0} onChange={v => up('discount', Number(v))} /></FormRow>
      </div>

      {/* Items */}
      <div className="mb-4">
        <div className="flex justify-between items-center mb-2">
          <label className="text-[11px] font-semibold text-ink-2 uppercase tracking-[0.05em]">
            CR Items (Total: <span className="text-amber-500">{totalMD} MD</span>)
          </label>
          <Btn onClick={addItem} small variant="outline"><Plus size={12} /> Add Item</Btn>
        </div>
        {items.map((item, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,_1fr)_80px_32px] gap-2 mb-2 items-center">
            <Input value={item.detail ?? ''} onChange={v => updateItem(i, 'detail', v)} placeholder={`Item ${i + 1} detail…`} />
            <Input type="number" value={item.manday ?? 0} onChange={v => updateItem(i, 'manday', Number(v))} />
            <button onClick={() => removeItem(i)}
              className="h-[34px] bg-red-100 border-0 rounded-lg text-red-500 cursor-pointer text-[13px]">✕</button>
          </div>
        ))}
        <input type="hidden" value={totalMD} onChange={() => up('totalManday', totalMD)} />
      </div>

      <FormRow label="Notes"><Textarea value={form.notes ?? ''} onChange={v => up('notes', v)} rows={2} placeholder="Additional notes…" /></FormRow>
      <div className="flex gap-2.5 justify-end mt-2">
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn onClick={() => { if (!form.crId?.trim() || !form.title?.trim()) return; onSave({ ...form, totalManday: totalMD, items: items as CRItem[] }); }}>Save</Btn>
      </div>
    </Modal>
  );
}
