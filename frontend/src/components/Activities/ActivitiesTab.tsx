import React, { useEffect, useMemo, useState } from 'react';
import { Download, Pencil, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useStore } from '../../store';
import { useMasterCodes } from '../../queries';
import { useAuth } from '../../contexts/AuthContext';
import { Btn, Card, C, ConfirmModal, FormRow, Input, Modal, Select, TD, TH, Textarea } from '../Common';
import { fmtDate, todayISO } from '../../utils';
import { ensureThaiFont } from '../../utils/pdfFont';
import type { Activity } from '../../types';
import { activities as activitiesData } from '../../queries/projectData';

interface Props {
  projectId: string;
}

const CHANNEL_OPTIONS: Array<{ value: Activity['channel']; label: Activity['channel'] }> = [
  { value: 'Online', label: 'Online' },
  { value: 'Onsite', label: 'Onsite' },
  { value: 'Email', label: 'Email' },
  { value: 'MS Teams', label: 'MS Teams' },
  { value: 'Line', label: 'Line' },
  { value: 'Other', label: 'Other' },
];

const DEFAULT_ACTIVITY_TYPES = [
  { value: 'Document Delivery', label: 'Document Delivery' },
  { value: 'Onsite Visit', label: 'Onsite Visit' },
  { value: 'Training', label: 'Training' },
];

function formatDateDMYDash(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = String(date.getFullYear());
  return `${dd}/${mm}/${yyyy}`; // app standard dd/mm/yyyy
}

const EMPTY: Activity[] = [];

export default function ActivitiesTab({ projectId }: Props) {
  const { activeProject } = useStore();
  const masterCodes = useMasterCodes();
  const activities = activitiesData.useList(projectId).data ?? EMPTY;
  const { create: createActivity, update: updateActivity, remove: deleteActivity } = activitiesData.useMutations(projectId);
  const { profile } = useAuth();

  const [modal, setModal] = useState<Partial<Activity> | null>(null);
  const [deleting, setDeleting] = useState<Activity | null>(null);
  const [windowWidth, setWindowWidth] = useState<number>(typeof window !== 'undefined' ? window.innerWidth : 1024);
  const isMobile = windowWidth < 768;
  const canEdit = profile?.role !== 'client';

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const typeOptions = useMemo(() => {
    const fromMaster = masterCodes
      .filter((code) => code.codeType === 'activity_type' && code.active)
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0))
      .map((code) => ({ value: code.codeValue, label: code.label || code.codeValue }));
    return fromMaster.length ? fromMaster : DEFAULT_ACTIVITY_TYPES;
  }, [masterCodes]);

  const shown = useMemo(() => {
    const rows = activities.filter((row) => row.projectId === projectId);
    return [...rows].sort((a, b) => {
      const ta = a.activityDate ? new Date(a.activityDate).getTime() : 0;
      const tb = b.activityDate ? new Date(b.activityDate).getTime() : 0;
      return tb - ta;
    });
  }, [activities, projectId]);

  const handleSave = async (form: Partial<Activity>) => {
    try {
      if (form.id) {
        await updateActivity(form.id, { ...form, projectId });
        toast.success('Activity updated');
      } else {
        await createActivity({ ...form, projectId });
        toast.success('Activity added');
      }
      setModal(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save activity');
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try {
      await deleteActivity(deleting.id);
      toast.success('Deleted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete activity');
    }
    setDeleting(null);
  };

  const exportPDF = async () => {
    const rows = [...shown].sort((a, b) => {
      const ta = a.activityDate ? new Date(a.activityDate).getTime() : 0;
      const tb = b.activityDate ? new Date(b.activityDate).getTime() : 0;
      return ta - tb;
    });
    if (!rows.length) {
      toast.error('No activities to export');
      return;
    }

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const reportDate = formatDateDMYDash(new Date());

    // Thai-capable font (Sarabun); falls back to Helvetica if it cannot load.
    const pdfFont = await ensureThaiFont(doc);
    const setPdfFont = (style: 'normal' | 'bold' = 'normal') => doc.setFont(pdfFont, style);

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(10, 6, 277, 22, 3, 3, 'FD');

    setPdfFont('bold');
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(15);
    doc.text('Project Activities Report', 14, 15);

    setPdfFont('normal');
    doc.setTextColor(71, 85, 105);
    doc.setFontSize(10);
    doc.text(`Project: ${activeProject?.code || projectId} - ${activeProject?.name || ''}`, 14, 22);
    doc.text(`Print Date: ${reportDate}`, 283, 22, { align: 'right' });

    autoTable(doc, {
      startY: 34,
      head: [['Date', 'Type', 'Channel', 'Title', 'Description']],
      body: rows.map((row) => [
        row.activityDate ? formatDateDMYDash(row.activityDate) : '-',
        row.activityType || '-',
        row.channel || '-',
        row.title || '-',
        row.description || '-',
      ]),
      theme: 'grid',
      styles: { font: pdfFont, fontSize: 9, cellPadding: 2.5, textColor: [30, 41, 59], lineColor: [226, 232, 240] },
      headStyles: { fillColor: [241, 245, 249], textColor: [30, 41, 59], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 26 },
        1: { cellWidth: 48 },
        2: { cellWidth: 28 },
        3: { cellWidth: 74 },
        4: { cellWidth: 106 },
      },
      margin: { left: 10, right: 10 },
    });

    doc.save(`activities-${projectId}.pdf`);
    toast.success('Exported activities PDF');
  };

  return (
    <div style={{ padding: isMobile ? 16 : 24 }}>
      <div className="flex justify-between items-center gap-2.5 mb-3.5 flex-wrap">
        <div className="text-[13px] text-ink-2">
          Sorted by latest date first. PDF report exports oldest to latest.
        </div>
        <div className="flex gap-2">
          <Btn variant="ghost" small onClick={exportPDF}><Download size={13} /> Export PDF</Btn>
          {canEdit && (
            <Btn small onClick={() => setModal({})}><Plus size={14} /> Add Activity</Btn>
          )}
        </div>
      </div>

      <Card>
        {isMobile ? (
          <div className="grid gap-2.5">
            {shown.map((row) => (
              <Card key={row.id} style={{ padding: 12, borderRadius: 12, border: `1px solid ${C.border}`, boxShadow: 'rgba(0,0,0,0.06) 0px 1px 3px' }}>
                <div className="flex justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-[13px] font-bold text-ink">{row.title}</div>
                    <div className="text-[11px] text-ink-2 mt-1">{fmtDate(row.activityDate)} · {row.activityType}</div>
                  </div>
                  <span className="text-[11px] py-[3px] px-2 rounded-full bg-brand-light text-brand font-bold">{row.channel}</span>
                </div>
                <div className="mt-2 text-[11px] text-ink-2">{row.description || '-'}</div>
                {canEdit && (
                  <div className="flex justify-end gap-2 mt-2.5">
                    <button onClick={() => setModal(row)} className="bg-brand-light border-0 rounded-lg py-1.5 px-2.5 text-brand cursor-pointer"><Pencil size={14} /></button>
                    <button onClick={() => setDeleting(row)} className="bg-red-100 border-0 rounded-lg py-1.5 px-2.5 text-red-500 cursor-pointer"><Trash2 size={14} /></button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        ) : (
          <table className="w-full" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr className="bg-page">
                {['Date', 'Type', 'Channel', 'Title', 'Description', ''].map((h) => <th key={h} style={TH}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.map((row, index) => (
                <tr key={row.id} style={{ background: index % 2 === 0 ? C.white : C.bg }}>
                  <td className="whitespace-nowrap text-[11px]" style={{ ...TD }}>{fmtDate(row.activityDate)}</td>
                  <td className="text-[11px]" style={{ ...TD }}>{row.activityType}</td>
                  <td className="text-[11px]" style={{ ...TD }}>
                    <span className="text-[11px] py-[3px] px-2 rounded-full bg-brand-light text-brand font-bold">{row.channel}</span>
                  </td>
                  <td className="text-[11px] font-semibold" style={{ ...TD }}>{row.title}</td>
                  <td className="text-[11px] text-ink-2" style={{ ...TD }}>{row.description || '-'}</td>
                  <td style={TD}>
                    {canEdit && (
                      <div className="flex gap-[5px] justify-center">
                        <button onClick={() => setModal(row)} className="bg-brand-light border-0 rounded-md py-1 px-2.5 text-brand cursor-pointer"><Pencil size={11} /></button>
                        <button onClick={() => setDeleting(row)} className="bg-red-100 border-0 rounded-md py-1 px-2.5 text-red-500 cursor-pointer"><Trash2 size={11} /></button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {shown.length === 0 && <div className="p-10 text-center text-ink-3">No activities.</div>}
      </Card>

      {modal !== null && canEdit && (
        <ActivityModal
          data={modal}
          onClose={() => setModal(null)}
          onSave={handleSave}
          typeOptions={typeOptions}
        />
      )}
      {deleting && canEdit && (
        <ConfirmModal message={`Delete activity "${deleting.title}"?`} onConfirm={handleDelete} onCancel={() => setDeleting(null)} />
      )}
    </div>
  );
}

function ActivityModal({
  data,
  onClose,
  onSave,
  typeOptions,
}: {
  data: Partial<Activity>;
  onClose: () => void;
  onSave: (f: Partial<Activity>) => void;
  typeOptions: Array<{ value: string; label: string }>;
}) {
  const [form, setForm] = useState<Partial<Activity>>({
    activityDate: todayISO(),
    activityType: typeOptions[0]?.value || 'Document Delivery',
    channel: 'Online',
    title: '',
    description: '',
    ...data,
  });

  const up = (key: keyof Activity, value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  return (
    <Modal title={form.id ? 'Edit Activity' : 'Add Activity'} onClose={onClose} width={620}>
      <div className="grid grid-cols-[1fr_1fr_1fr] gap-3">
        <FormRow label="Date" required>
          <Input autoFocus type="date" value={form.activityDate ?? ''} onChange={(v) => up('activityDate', v)} />
        </FormRow>
        <FormRow label="Activity Type" required>
          <Select
            value={form.activityType ?? typeOptions[0]?.value ?? ''}
            onChange={(v) => up('activityType', v)}
            options={typeOptions}
          />
        </FormRow>
        <FormRow label="Channel" required>
          <Select
            value={form.channel ?? 'Online'}
            onChange={(v) => up('channel', v)}
            options={CHANNEL_OPTIONS}
          />
        </FormRow>
      </div>
      <FormRow label="Title" required>
        <Input value={form.title ?? ''} onChange={(v) => up('title', v)} placeholder="e.g. UAT Training Session" />
      </FormRow>
      <FormRow label="Description">
        <Textarea value={form.description ?? ''} onChange={(v) => up('description', v)} rows={3} placeholder="Additional details..." />
      </FormRow>
      <div className="flex gap-2.5 justify-end mt-2">
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn
          onClick={() => {
            if (!form.activityDate || !form.activityType || !form.channel || !form.title?.trim()) return;
            onSave({
              ...form,
              title: form.title.trim(),
              description: (form.description || '').trim(),
            });
          }}
        >
          Save
        </Btn>
      </div>
    </Modal>
  );
}
