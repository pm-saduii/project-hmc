import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useStore } from '../../store';
import type { Note } from '../../types';
import { Btn, Card, C, ConfirmModal, FormRow, Input, Modal, Select, TD, TH, Textarea } from '../Common';
import { fmtDate } from '../../utils';

const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

function emptyNote(): Partial<Note> {
  return {
    title: '',
    details: '',
    startDate: '',
    endDate: '',
    status: 'active',
  };
}

export default function SystemNotesModal({ onClose, inline = false }: { onClose: () => void; inline?: boolean }) {
  const notes = useStore((s) => s.notes);
  const createNote = useStore((s) => s.createNote);
  const updateNote = useStore((s) => s.updateNote);
  const deleteNote = useStore((s) => s.deleteNote);
  const fetchNotes = useStore((s) => s.fetchNotes);
  // As a page there is no opener that loads the notes first.
  useEffect(() => { if (inline) void fetchNotes(); }, [inline, fetchNotes]);
  const [editing, setEditing] = useState<Partial<Note> | null>(null);
  const [deleting, setDeleting] = useState<Note | null>(null);

  const sortedNotes = useMemo(() => {
    return [...notes].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  }, [notes]);

  const openCreate = () => setEditing(emptyNote());

  const saveNote = async (form: Partial<Note>) => {
    const payload = {
      ...form,
      title: String(form.title || '').trim(),
      details: String(form.details || '').trim(),
      startDate: String(form.startDate || '').trim(),
      endDate: String(form.endDate || '').trim(),
      status: (form.status || 'active') as Note['status'],
    };

    if (!payload.title) {
      toast.error('Title is required');
      return;
    }

    try {
      if (payload.id) {
        await updateNote(payload.id, payload);
        toast.success('Note updated');
      } else {
        await createNote(payload);
        toast.success('Note created');
      }
      setEditing(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save note');
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await deleteNote(deleting.id);
      toast.success('Note deleted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete note');
    }
    setDeleting(null);
  };

  return (
    <Modal title="System Notes" onClose={onClose} width={1450} closeOnBackdrop={false} inline={inline}>
      <div className="flex justify-between items-center gap-2.5 mb-3.5 flex-wrap">
        <div className="text-[13px] text-ink-2">Admin-only records for system-level announcements and internal notes.</div>
        <Btn small onClick={openCreate}><Plus size={14} /> Add Note</Btn>
      </div>

      <Card style={{ overflow: 'hidden' }}>
        <table className="w-full" style={{ borderCollapse: 'collapse' }}>
          <thead>
            <tr className="bg-page">
              <th className="w-[70px]" style={{ ...TH }}>No.</th>
              <th className="w-[320px]" style={{ ...TH }}>Title</th>
              <th style={TH}>Details</th>
              <th className="w-[100px]" style={{ ...TH }}>Status</th>
              <th className="w-[110px]" style={{ ...TH }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {sortedNotes.map((note, index) => (
              <tr key={note.id} style={{ background: index % 2 === 0 ? C.white : C.bg }}>
                <td className="text-[11px] text-ink-3 whitespace-nowrap text-center" style={{ ...TD }}>{index + 1}</td>
                <td className="font-bold min-w-[320px]" style={{ ...TD }}>{note.title}</td>
                <td className="text-ink-2" style={{ ...TD }}>{note.details || '-'}</td>
                <td style={TD}>
                  <span className="inline-flex py-[3px] px-2 rounded-full text-[11px] font-bold" style={{ background: note.status === 'active' ? C.greenBg : C.bg2, color: note.status === 'active' ? C.green : C.text2 }}>
                    {note.status}
                  </span>
                </td>
                <td style={TD}>
                  <div className="flex gap-1.5 justify-center">
                    <button onClick={() => setEditing(note)} className="bg-brand-light border-0 rounded-md py-1 px-2.5 text-brand cursor-pointer">
                      <Pencil size={11} />
                    </button>
                    <button onClick={() => setDeleting(note)} className="bg-red-100 border-0 rounded-md py-1 px-2.5 text-red-500 cursor-pointer">
                      <Trash2 size={11} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {sortedNotes.length === 0 && (
              <tr>
                <td colSpan={5} className="p-[30px] text-center text-ink-3">No notes yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      {editing !== null && (
        <NoteModal
          data={editing}
          onClose={() => setEditing(null)}
          onSave={saveNote}
        />
      )}

      {deleting && (
        <ConfirmModal
          message={`Delete note "${deleting.title}"?`}
          onConfirm={confirmDelete}
          onCancel={() => setDeleting(null)}
        />
      )}
    </Modal>
  );
}

function NoteModal({
  data,
  onClose,
  onSave,
}: {
  data: Partial<Note>;
  onClose: () => void;
  onSave: (note: Partial<Note>) => void;
}) {
  const [form, setForm] = useState<Partial<Note>>({
    ...emptyNote(),
    ...data,
  });

  useEffect(() => {
    setForm({
      ...emptyNote(),
      ...data,
    });
  }, [data]);

  const up = (key: keyof Note, value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  return (
    <Modal title={form.id ? 'Edit Note' : 'Add Note'} onClose={onClose} width={920} closeOnBackdrop={false}>
      <FormRow label="Title" required>
        <Input autoFocus value={form.title ?? ''} onChange={(v) => up('title', v)} placeholder="Topic" />
      </FormRow>
      <FormRow label="Details">
        <Textarea value={form.details ?? ''} onChange={(v) => up('details', v)} rows={5} placeholder="Details" />
      </FormRow>
      <div className="grid grid-cols-[1fr_1fr_1fr] gap-3">
        <FormRow label="Start Date">
          <Input type="date" value={form.startDate ?? ''} onChange={(v) => up('startDate', v)} />
        </FormRow>
        <FormRow label="End Date">
          <Input type="date" value={form.endDate ?? ''} onChange={(v) => up('endDate', v)} />
        </FormRow>
        <FormRow label="Status">
          <Select value={form.status ?? 'active'} onChange={(v) => up('status', v)} options={STATUS_OPTIONS} />
        </FormRow>
      </div>
      <div className="flex gap-2.5 justify-end mt-2">
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn onClick={() => onSave(form)}>Save</Btn>
      </div>
    </Modal>
  );
}