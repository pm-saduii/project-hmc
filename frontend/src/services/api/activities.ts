import { supabase } from '../supabase';
import type { Activity } from '../../types';
import { checkProjectPermission, objToRow, rowToObj, rowsToObjs } from './core';

export const activityApi = {
  getByProject: async (pid?: string): Promise<{ data: Activity[] }> => {
    if (pid) {
      const ok = await checkProjectPermission(pid, 'read', 'activities');
      if (!ok) throw new Error('FORBIDDEN');
    }
    let q = supabase.from('activities').select('*');
    if (pid) q = q.eq('project_id', pid);
    q = q.order('activity_date', { ascending: false }).order('created_at', { ascending: false });
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<Activity>(data || []) };
  },

  create: async (a: Partial<Activity>): Promise<{ data: Activity }> => {
    const projectId = String((a as any).projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    const ok = await checkProjectPermission(projectId, 'write', 'activities');
    if (!ok) throw new Error('FORBIDDEN');

    const row = objToRow(a as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('activities')
      .insert(row)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<Activity>(data) };
  },

  update: async (id: string, a: Partial<Activity>): Promise<{ data: Activity }> => {
    const { data: orig } = await supabase.from('activities').select('project_id').eq('id', id).maybeSingle();
    const projectId = (orig as any)?.project_id || (a as any).projectId;
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    const ok = await checkProjectPermission(projectId, 'write', 'activities');
    if (!ok) throw new Error('FORBIDDEN');

    const row = objToRow(a as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('activities')
      .update(row)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<Activity>(data) };
  },

  remove: async (id: string): Promise<void> => {
    const { data: orig } = await supabase.from('activities').select('project_id').eq('id', id).maybeSingle();
    const projectId = (orig as any)?.project_id;
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    const ok = await checkProjectPermission(projectId, 'write', 'activities');
    if (!ok) throw new Error('FORBIDDEN');

    const { error } = await supabase.from('activities').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};

// ── Lessons Learned ────────────────────────────────────────────────────────
