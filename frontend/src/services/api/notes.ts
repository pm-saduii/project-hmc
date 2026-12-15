import { supabase } from '../supabase';
import type { Note, TimesheetEntry } from '../../types';
import { getCurrentUserRoleAndId, objToRow, rowToObj, rowsToObjs } from './core';

export const noteApi = {
  getAll: async (): Promise<{ data: Note[] }> => {
    const user = await getCurrentUserRoleAndId();
    if (user.role !== 'admin') throw new Error('FORBIDDEN');
    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .order('id', { ascending: true });
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<Note>(data || []) };
  },

  create: async (note: Partial<Note>): Promise<{ data: Note }> => {
    const user = await getCurrentUserRoleAndId();
    if (user.role !== 'admin') throw new Error('FORBIDDEN');
    const row = objToRow(note as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    delete row.updated_at;
    if (row.start_date === '') row.start_date = null;
    if (row.end_date === '') row.end_date = null;
    const { data, error } = await supabase.from('notes').insert(row).select().single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<Note>(data) };
  },

  update: async (id: string, note: Partial<Note>): Promise<{ data: Note }> => {
    const user = await getCurrentUserRoleAndId();
    if (user.role !== 'admin') throw new Error('FORBIDDEN');
    const row = objToRow(note as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    delete row.updated_at;
    if (row.start_date === '') row.start_date = null;
    if (row.end_date === '') row.end_date = null;
    const { data, error } = await supabase.from('notes').update(row).eq('id', id).select().single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<Note>(data) };
  },

  remove: async (id: string): Promise<void> => {
    const user = await getCurrentUserRoleAndId();
    if (user.role !== 'admin') throw new Error('FORBIDDEN');
    const { error } = await supabase.from('notes').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};

// ── Personal Timesheets ─────────────────────────────────────────────────────

export type TimesheetInput = Pick<TimesheetEntry, 'workDate' | 'projectKey' | 'description' | 'hours'>;
