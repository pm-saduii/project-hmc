import { supabase } from '../supabase';
import type { Effort } from '../../types';
import { checkProjectPermission, rowToObj } from './core';

export const effortApi = {
  getByProject: async (pid?: string): Promise<{ data: Effort[] }> => {
    let q = supabase.from('efforts').select('*, effort_monthly(*)');
    if (pid) q = q.eq('project_id', pid);
    q = q.order('created_at', { ascending: true });
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    // Transform effort_monthly rows into a monthly Record
    return {
      data: (data || []).map((row) => {
        const effort = rowToObj<Effort>(row);
        const monthly: Record<string, number> = {};
        const monthlyRows = (row as Record<string, unknown>).effort_monthly as
          | Array<{ month: string; manday: number }>
          | undefined;
        if (monthlyRows) {
          for (const em of monthlyRows) {
            monthly[em.month] = Number(em.manday) || 0;
          }
        }
        effort.monthly = monthly;
        return effort;
      }),
    };
  },

  create: async (e: Partial<Effort>): Promise<{ data: Effort }> => {
    const projectId = String(e.projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'effort')) throw new Error('FORBIDDEN');
    const base: Record<string, unknown> = {
      project_id: e.projectId,
      module: e.module ?? '',
      budget_amount: e.budgetAmount ?? 0,
      budget_manday: e.budgetManday ?? 0,
    };
    // Try with phase; fall back without it if DB column is absent
    let { data, error } = await supabase.from('efforts').insert({ ...base, phase: e.phase ?? '' }).select().single();
    if (error) {
      const retry = await supabase.from('efforts').insert(base).select().single();
      data = retry.data;
      error = retry.error;
    }
    if (error) throw new Error(error.message);
    const effort = rowToObj<Effort>(data);
    effort.monthly = {};
    return { data: effort };
  },

  update: async (id: string, e: Partial<Effort>): Promise<{ data: Effort }> => {
    const { data: existing, error: lookupError } = await supabase.from('efforts').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || e.projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'effort')) throw new Error('FORBIDDEN');
    // Only the fields given are changed; a partial update (e.g. just the budget man-days) must not
    // blank the line's name, amount or phase.
    const base: Record<string, unknown> = {};
    if (e.module !== undefined) base.module = e.module ?? '';
    if (e.budgetAmount !== undefined) base.budget_amount = e.budgetAmount ?? 0;
    if (e.budgetManday !== undefined) base.budget_manday = e.budgetManday ?? 0;
    const withPhase = e.phase !== undefined ? { ...base, phase: e.phase ?? '' } : base;
    // Try with phase; fall back without it if DB column is absent
    let { data, error } = await supabase.from('efforts').update(withPhase).eq('id', id).select().single();
    if (error && withPhase !== base) {
      const retry = await supabase.from('efforts').update(base).eq('id', id).select().single();
      data = retry.data;
      error = retry.error;
    }
    if (error) throw new Error(error.message);
    const effort = rowToObj<Effort>(data);
    effort.monthly = {};
    return { data: effort };
  },

  updateMonthly: async (id: string, month: string, manday: number): Promise<void> => {
    const { data: existing, error: lookupError } = await supabase.from('efforts').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'effort')) throw new Error('FORBIDDEN');
    // Upsert monthly record
    const { error } = await supabase
      .from('effort_monthly')
      .upsert(
        { effort_id: id, month, manday },
        { onConflict: 'effort_id,month' }
      );
    if (error) throw new Error(error.message);
  },

  remove: async (id: string): Promise<void> => {
    const { data: existing, error: lookupError } = await supabase.from('efforts').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'effort')) throw new Error('FORBIDDEN');
    // effort_monthly cascades via FK
    const { error } = await supabase.from('efforts').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },

  copyFromProject: async (sourceProjectId: string, targetProjectId: string): Promise<{ data: Effort[] }> => {
    const ok = await checkProjectPermission(targetProjectId, 'write', 'effort');
    if (!ok) throw new Error('FORBIDDEN');

    const src = await effortApi.getByProject(sourceProjectId);
    if (!src.data.length) return { data: [] };

    const copied: Effort[] = [];
    for (const e of src.data) {
      const created = await effortApi.create({
        projectId: targetProjectId,
        module: e.module,
        phase: e.phase,
        budgetAmount: e.budgetAmount,
        budgetManday: e.budgetManday,
      });
      const monthlyEntries = Object.entries(e.monthly || {});
      if (monthlyEntries.length) {
        await Promise.all(monthlyEntries.map(([month, manday]) => effortApi.updateMonthly(created.data.id, month, Number(manday || 0))));
      }
      copied.push({ ...created.data, monthly: { ...(e.monthly || {}) } });
    }

    return { data: copied };
  },
};

// ── Change Requests ─────────────────────────────────────────────────────────
