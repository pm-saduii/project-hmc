import { supabase } from '../supabase';
import type { Issue } from '../../types';
import { checkProjectPermission, objToRow, rowToObj, rowsToObjs } from './core';

export const issueApi = {
  getByProject: async (pid?: string): Promise<{ data: Issue[] }> => {
    let q = supabase.from('issues').select('*');
    if (pid) q = q.eq('project_id', pid);
    q = q.order('created_at', { ascending: true });
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<Issue>(data || []) };
  },

  create: async (i: Partial<Issue>): Promise<{ data: Issue }> => {
    const projectId = String(i.projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'issues')) throw new Error('FORBIDDEN');
    const row = objToRow(i as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('issues')
      .insert(row)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<Issue>(data) };
  },

  update: async (id: string, i: Partial<Issue>): Promise<{ data: Issue }> => {
    const { data: existing, error: lookupError } = await supabase.from('issues').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || i.projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'issues')) throw new Error('FORBIDDEN');
    const row = objToRow(i as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('issues')
      .update(row)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<Issue>(data) };
  },

  remove: async (id: string): Promise<void> => {
    const { data: existing, error: lookupError } = await supabase.from('issues').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'issues')) throw new Error('FORBIDDEN');
    const { error } = await supabase.from('issues').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};

// ── Activities ──────────────────────────────────────────────────────────────
