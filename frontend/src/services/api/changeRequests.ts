import { supabase } from '../supabase';
import type { ChangeRequest, CRItem } from '../../types';
import { checkProjectPermission, objToRow, rowToObj, rowsToObjs } from './core';

export const crApi = {
  getByProject: async (
    pid?: string
  ): Promise<{ data: (ChangeRequest & { items: CRItem[] })[] }> => {
    let q = supabase.from('change_requests').select('*, cr_items(*)');
    if (pid) q = q.eq('project_id', pid);
    q = q.order('created_at', { ascending: true });
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return {
      data: (data || []).map((row) => {
        const cr = rowToObj<ChangeRequest>(row);
        const itemRows = (row as Record<string, unknown>).cr_items as
          | Array<Record<string, unknown>>
          | undefined;
        const items = itemRows ? rowsToObjs<CRItem>(itemRows) : [];
        return { ...cr, items };
      }),
    };
  },

  create: async (
    c: Partial<ChangeRequest> & { items?: Partial<CRItem>[] }
  ): Promise<{ data: ChangeRequest & { items: CRItem[] } }> => {
    const { items, ...rest } = c;
    const projectId = String(rest.projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'cr')) throw new Error('FORBIDDEN');
    const row = objToRow(rest as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('change_requests')
      .insert(row)
      .select()
      .single();
    if (error) throw new Error(error.message);
    const cr = rowToObj<ChangeRequest>(data);

    // Insert items
    let crItems: CRItem[] = [];
    if (items && items.length > 0) {
      const itemRows = items.map((item) => ({
        cr_id: cr.id,
        detail: item.detail || '',
        manday: item.manday || 0,
      }));
      const { data: itemData, error: itemErr } = await supabase
        .from('cr_items')
        .insert(itemRows)
        .select();
      if (itemErr) throw new Error(itemErr.message);
      crItems = rowsToObjs<CRItem>(itemData || []);
    }

    return { data: { ...cr, items: crItems } };
  },

  update: async (
    id: string,
    c: Partial<ChangeRequest> & { items?: Partial<CRItem>[] }
  ): Promise<{ data: ChangeRequest & { items: CRItem[] } }> => {
    const { items, ...rest } = c;
    const { data: existing, error: lookupError } = await supabase.from('change_requests').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || rest.projectId || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'cr')) throw new Error('FORBIDDEN');
    const row = objToRow(rest as Record<string, unknown>);
    delete row.id;
    delete row.created_at;
    const { data, error } = await supabase
      .from('change_requests')
      .update(row)
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    const cr = rowToObj<ChangeRequest>(data);

    // Replace items
    let crItems: CRItem[] = [];
    if (items) {
      await supabase.from('cr_items').delete().eq('cr_id', id);
      if (items.length > 0) {
        const itemRows = items.map((item) => ({
          cr_id: id,
          detail: item.detail || '',
          manday: item.manday || 0,
        }));
        const { data: itemData, error: itemErr } = await supabase
          .from('cr_items')
          .insert(itemRows)
          .select();
        if (itemErr) throw new Error(itemErr.message);
        crItems = rowsToObjs<CRItem>(itemData || []);
      }
    }

    return { data: { ...cr, items: crItems } };
  },

  remove: async (id: string): Promise<void> => {
    // cr_items cascades via FK
    const { data: existing, error: lookupError } = await supabase.from('change_requests').select('project_id').eq('id', id).maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    const projectId = String(existing?.project_id || '');
    if (!projectId) throw new Error('MISSING_PROJECT_ID');
    if (!await checkProjectPermission(projectId, 'write', 'cr')) throw new Error('FORBIDDEN');
    const { error } = await supabase.from('change_requests').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
};

// ── Issues ──────────────────────────────────────────────────────────────────
