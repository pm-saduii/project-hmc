import { supabase } from '../supabase';
import type { Project, ProjectEnvironment, ProjectProgressSnapshot } from '../../types';
import { checkProjectPermission, getCurrentUserRoleAndId, objToRow, rowToObj, rowsToObjs } from './core';

export const projectApi = {
  /** Projects the user may see (the database decides: role, team, membership). */
  getAll: async (): Promise<{ data: Project[] }> => {
    const { data, error } = await supabase
      .from('projects')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<Project>(data || []) };
  },

  /** Super Admin anywhere; a Team Lead (acting) in their own team. */
  create: async (p: Partial<Project>): Promise<{ data: Project }> => {
    const { role, userId } = await getCurrentUserRoleAndId();
    if (role !== 'admin' && role !== 'team_lead') throw new Error('FORBIDDEN');
    const row = objToRow({ ...p, createdBy: userId } as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    delete row.updated_at;
    const { data, error } = await supabase
      .from('projects')
      .insert(row)
      .select()
      .single();
    if (error) throw new Error(/row-level security/i.test(error.message) ? 'You can create projects only in your own team.' : error.message);
    return { data: rowToObj<Project>(data) };
  },

  update: async (id: string, p: Partial<Project>): Promise<{ data: Project }> => {
    const can = await checkProjectPermission(id, 'write', 'portfolio-overview');
    if (!can) throw new Error('FORBIDDEN');
    const row = objToRow(p as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    delete row.updated_at;
    const { data, error } = await supabase
      .from('projects')
      .update(row)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<Project>(data) };
  },

  remove: async (id: string): Promise<void> => {
    const can = await checkProjectPermission(id, 'write', 'portfolio-overview');
    if (!can) throw new Error('FORBIDDEN');
    const { error } = await supabase.from('projects').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};

// ── Project Environments ───────────────────────────────────────────────────

export const projectEnvironmentApi = {
  getByProject: async (pid?: string): Promise<{ data: ProjectEnvironment[] }> => {
    let q = supabase.from('project_environments').select('*');
    if (pid) q = q.eq('project_id', pid);
    q = q.order('created_at', { ascending: true });
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<ProjectEnvironment>(data || []) };
  },

  create: async (env: Partial<ProjectEnvironment>): Promise<{ data: ProjectEnvironment }> => {
    const projectId = String(env.projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'env')) throw new Error('FORBIDDEN');
    const row = objToRow(env as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('project_environments')
      .insert(row)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<ProjectEnvironment>(data) };
  },

  update: async (id: string, env: Partial<ProjectEnvironment>): Promise<{ data: ProjectEnvironment }> => {
    const { data: existing, error: lookupError } = await supabase.from('project_environments').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || env.projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'env')) throw new Error('FORBIDDEN');
    const row = objToRow(env as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('project_environments')
      .update(row)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<ProjectEnvironment>(data) };
  },

  remove: async (id: string): Promise<void> => {
    const { data: existing, error: lookupError } = await supabase.from('project_environments').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'env')) throw new Error('FORBIDDEN');
    const { error } = await supabase.from('project_environments').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};

export const projectProgressApi = {
  getByProject: async (pid?: string): Promise<{ data: ProjectProgressSnapshot[] }> => {
    const q = supabase.from('project_progress_snapshots').select('*').order('snapshot_date', { ascending: true });
    const query = pid ? q.eq('project_id', pid) : q;
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<ProjectProgressSnapshot>(data || []) };
  },

  save: async (snapshot: Partial<ProjectProgressSnapshot>): Promise<{ data: ProjectProgressSnapshot }> => {
    if (!snapshot.projectId) throw new Error('MISSING_PROJECT_ID');
    const can = await checkProjectPermission(snapshot.projectId, 'write', 'summary');
    if (!can) throw new Error('FORBIDDEN');
    const row = objToRow(snapshot as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    delete row.updated_at;

    if (snapshot.id) {
      const { data, error } = await supabase
        .from('project_progress_snapshots')
        .update(row)
        .eq('id', snapshot.id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return { data: rowToObj<ProjectProgressSnapshot>(data) };
    }

    const { data, error } = await supabase
      .from('project_progress_snapshots')
      .insert(row)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<ProjectProgressSnapshot>(data) };
  },

  remove: async (id: string): Promise<void> => {
    const { data, error: fetchErr } = await supabase.from('project_progress_snapshots').select('project_id').eq('id', id).maybeSingle();
    if (fetchErr) throw new Error(fetchErr.message);
    const projectId = (data as any)?.project_id;
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    const can = await checkProjectPermission(projectId, 'write', 'summary');
    if (!can) throw new Error('FORBIDDEN');
    const { error } = await supabase.from('project_progress_snapshots').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};
