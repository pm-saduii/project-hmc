import { supabase } from '../supabase';
import type { Risk } from '../../types';
import { checkProjectPermission, objToRow, rowToObj, rowsToObjs } from './core';

export const riskApi = {
  getByProject: async (pid?: string): Promise<{ data: Risk[] }> => {
    let q = supabase.from('risks').select('*');
    if (pid) q = q.eq('project_id', pid);
    q = q.order('created_at', { ascending: true });
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<Risk>(data || []) };
  },

  create: async (r: Partial<Risk>): Promise<{ data: Risk }> => {
    const projectId = String(r.projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'risks')) throw new Error('FORBIDDEN');
    const row = objToRow(r as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('risks')
      .insert(row)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<Risk>(data) };
  },

  update: async (id: string, r: Partial<Risk>): Promise<{ data: Risk }> => {
    const { data: existing, error: lookupError } = await supabase.from('risks').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || r.projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'risks')) throw new Error('FORBIDDEN');
    const row = objToRow(r as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('risks')
      .update(row)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<Risk>(data) };
  },

  remove: async (id: string): Promise<void> => {
    const { data: existing, error: lookupError } = await supabase.from('risks').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'risks')) throw new Error('FORBIDDEN');
    const { error } = await supabase.from('risks').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },

  copyFromProject: async (sourceProjectId: string, targetProjectId: string): Promise<{ data: Risk[] }> => {
    const ok = await checkProjectPermission(targetProjectId, 'write', 'risks');
    if (!ok) throw new Error('FORBIDDEN');

    const src = await riskApi.getByProject(sourceProjectId);
    if (!src.data.length) return { data: [] };

    const rows = src.data.map((r) => {
      const row = objToRow({ ...r, projectId: targetProjectId } as Record<string, unknown>);
      delete row.id;
      delete row.created_at;
      return row;
    });

    const { data, error } = await supabase.from('risks').insert(rows).select();
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<Risk>(data || []) };
  },
};

