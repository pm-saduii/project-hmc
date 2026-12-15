import { supabase } from '../supabase';
import type { Milestone } from '../../types';
import { checkProjectPermission, objToRow, rowToObj, rowsToObjs } from './core';

export const milestoneApi = {
  getByProject: async (pid?: string): Promise<{ data: Milestone[] }> => {
    let q = supabase.from('milestones').select('*');
    if (pid) q = q.eq('project_id', pid);
    q = q.order('due_date', { ascending: true, nullsFirst: false }).order('name', { ascending: true });
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<Milestone>(data || []) };
  },

  create: async (m: Partial<Milestone>): Promise<{ data: Milestone }> => {
    const projectId = String(m.projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'ms')) throw new Error('FORBIDDEN');
    const row = objToRow(m as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('milestones')
      .insert(row)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<Milestone>(data) };
  },

  update: async (id: string, m: Partial<Milestone>): Promise<{ data: Milestone }> => {
    const { data: existing, error: lookupError } = await supabase.from('milestones').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || m.projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'ms')) throw new Error('FORBIDDEN');
    const row = objToRow(m as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('milestones')
      .update(row)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<Milestone>(data) };
  },

  remove: async (id: string): Promise<void> => {
    const { data: existing, error: lookupError } = await supabase.from('milestones').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'ms')) throw new Error('FORBIDDEN');
    const { error } = await supabase.from('milestones').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },

  copyFromProject: async (sourceProjectId: string, targetProjectId: string): Promise<{ data: Milestone[] }> => {
    const ok = await checkProjectPermission(targetProjectId, 'write', 'ms');
    if (!ok) throw new Error('FORBIDDEN');

    const src = await milestoneApi.getByProject(sourceProjectId);
    if (!src.data.length) return { data: [] };

    const rows = src.data.map((m) => {
      const row = objToRow({ ...m, projectId: targetProjectId } as Record<string, unknown>);
      delete row.id;
      delete row.created_at;
      return row;
    });

    const { data, error } = await supabase.from('milestones').insert(rows).select();
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<Milestone>(data || []) };
  },
};

// ── Efforts ─────────────────────────────────────────────────────────────────
