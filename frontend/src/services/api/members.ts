import { supabase } from '../supabase';
import type { Member } from '../../types';
import { checkProjectPermission, objToRow, rowToObj, rowsToObjs } from './core';

export const memberApi = {
  getByProject: async (pid?: string): Promise<{ data: Member[] }> => {
    if (pid) {
      const ok = await checkProjectPermission(pid, 'read', 'members');
      if (!ok) throw new Error('FORBIDDEN');
    }
    let q = supabase.from('members').select('*');
    if (pid) q = q.eq('project_id', pid);
    q = q.order('created_at', { ascending: true });
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<Member>(data || []) };
  },

  create: async (m: Partial<Member>): Promise<{ data: Member }> => {
    const projectId = String((m as any).projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    const ok = await checkProjectPermission(projectId, 'write', 'members');
    if (!ok) throw new Error('FORBIDDEN');

    const row = objToRow(m as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('members')
      .insert(row)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<Member>(data) };
  },

  update: async (id: string, m: Partial<Member>): Promise<{ data: Member }> => {
    // ensure write permission for the member's project
    const { data: orig } = await supabase.from('members').select('project_id').eq('id', id).maybeSingle();
    const pid = (orig as any)?.project_id || (m as any).projectId;
    if (!pid) throw new Error('MISSING_PROJECT_ID');
    const ok = await checkProjectPermission(pid, 'write', 'members');
    if (!ok) throw new Error('FORBIDDEN');

    const row = objToRow(m as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('members')
      .update(row)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<Member>(data) };
  },

  remove: async (id: string): Promise<void> => {
    const { data: orig } = await supabase.from('members').select('project_id').eq('id', id).maybeSingle();
    const pid = (orig as any)?.project_id;
    if (!pid) throw new Error('MISSING_PROJECT_ID');
    const ok = await checkProjectPermission(pid, 'write', 'members');
    if (!ok) throw new Error('FORBIDDEN');
    const { error } = await supabase.from('members').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },

  copyFromProject: async (sourceProjectId: string, targetProjectId: string): Promise<{ data: Member[] }> => {
    const ok = await checkProjectPermission(targetProjectId, 'write', 'members');
    if (!ok) throw new Error('FORBIDDEN');

    const src = await memberApi.getByProject(sourceProjectId);
    if (!src.data.length) return { data: [] };

    const rows = src.data.map((m) => {
      const row = objToRow({ ...m, projectId: targetProjectId } as Record<string, unknown>);
      delete row.id;
      delete row.created_at;
      return row;
    });

    const { data, error } = await supabase.from('members').insert(rows).select();
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<Member>(data || []) };
  },
};

// ── Milestones ──────────────────────────────────────────────────────────────
