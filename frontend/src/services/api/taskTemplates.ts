import { supabase } from '../supabase';
import type { Task, TaskTemplate, TaskTemplateItem } from '../../types';
import { checkProjectPermission, getCurrentUserRoleAndId, objToRow, rowToObj, rowsToObjs } from './core';
import { breakParentCycles, newTaskId, normalizeEffortManday, recalcAndPersistProject, replaceProjectTasks, taskApi } from './tasks';

// ── Task Templates (System-wide) ───────────────────────────────────────────

/** New task templates can no longer be created (the two company templates are maintained instead). */
const TEMPLATE_CREATE_ENABLED = false as boolean;

type UpsertTemplateItem = {
  wbs: string;
  parentWbs: string;
  level: number;
  sortOrder: number;
  taskName: string;
  duration: number;
  effortManday: number;
  resource?: string;
  isMilestone?: boolean;
  visibility?: 'external' | 'internal';
  methodologyPhaseId?: string | null;
  deliverableId?: string | null;
};
const templateExtras = (item: UpsertTemplateItem) => ({
  resource: String(item.resource || '').trim(),
  is_milestone: !!item.isMilestone,
  visibility: item.visibility === 'internal' ? 'internal' : 'external',
  methodology_phase_id: item.methodologyPhaseId || null,
  deliverable_id: item.deliverableId || null,
});
/** Template owner (HMC / Customer / Joint) → the task's resource in a project. */
function resourceForProject(owner: string, customerTag: string): string {
  const o = owner.trim().toLowerCase();
  const cust = customerTag || 'Customer';
  if (o === 'customer' || o === 'client') return cust;
  if (o === 'joint') return `HMC,${cust}`;
  return owner.trim();
}

async function ensureAdminRole(): Promise<string> {
  const { role, userId } = await getCurrentUserRoleAndId();
  if (role !== 'admin') throw new Error('FORBIDDEN');
  return userId;
}

export const taskTemplateApi = {
  getAll: async (): Promise<{ data: TaskTemplate[] }> => {
    const { data, error } = await supabase
      .from('task_templates')
      .select('*')
      .order('template_no', { ascending: true });
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<TaskTemplate>(data || []) };
  },

  getItems: async (templateId: string): Promise<{ data: TaskTemplateItem[] }> => {
    const { data, error } = await supabase
      .from('task_template_items')
      .select('*')
      .eq('template_id', templateId)
      .order('sort_order', { ascending: true });
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<TaskTemplateItem>(data || []) };
  },

  createFromProject: async (name: string, sourceProjectId: string): Promise<{ data: TaskTemplate }> => {
    if (!TEMPLATE_CREATE_ENABLED) throw new Error('Creating new task templates is turned off. Edit the existing templates instead.');
    const createdBy = await ensureAdminRole();
    const source = await taskApi.getByProject(sourceProjectId);
    const sourceTasks = [...source.data].sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
    if (!sourceTasks.length) throw new Error('SOURCE_PROJECT_HAS_NO_TASKS');

    const { data: tplRow, error: tplErr } = await supabase
      .from('task_templates')
      .insert({ name: String(name || '').trim(), created_by: createdBy })
      .select()
      .single();
    if (tplErr) throw new Error(tplErr.message);

    const parentById = new Map<string, Task>(sourceTasks.map((t) => [t.id, t]));
    const items = sourceTasks.map((t) => ({
      template_id: (tplRow as any).id,
      wbs: t.wbs || '',
      parent_wbs: t.parentId ? (parentById.get(t.parentId)?.wbs || '') : '',
      level: Number(t.level || 0),
      sort_order: Number(t.sortOrder || 0),
      task_name: t.taskName || '',
      duration: Number(t.duration || 0),
      effort_manday: normalizeEffortManday(t.effortManday),
      is_milestone: !!t.isMilestone,
      visibility: t.visibility === 'internal' ? 'internal' : 'external',
    }));

    const { error: itemErr } = await supabase.from('task_template_items').insert(items);
    if (itemErr) throw new Error(itemErr.message);

    return { data: rowToObj<TaskTemplate>(tplRow as Record<string, unknown>) };
  },

  updateTemplate: async (templateId: string, updates: Partial<Pick<TaskTemplate, 'name'>>): Promise<{ data: TaskTemplate }> => {
    await ensureAdminRole();
    const row = objToRow(updates as Record<string, unknown>);
    const { data, error } = await supabase
      .from('task_templates')
      .update(row)
      .eq('id', templateId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { data: rowToObj<TaskTemplate>(data as Record<string, unknown>) };
  },

  replaceItems: async (templateId: string, items: UpsertTemplateItem[]): Promise<{ data: TaskTemplateItem[] }> => {
    await ensureAdminRole();
    const normalized = items
      .filter((item) => String(item.taskName || '').trim())
      .map((item) => ({
        template_id: templateId,
        wbs: String(item.wbs || '').trim(),
        parent_wbs: String(item.parentWbs || '').trim(),
        level: Math.max(0, Number(item.level || 0)),
        sort_order: Number(item.sortOrder || 0),
        task_name: String(item.taskName || '').trim(),
        duration: Math.max(0, Number(item.duration || 0)),
        effort_manday: normalizeEffortManday(item.effortManday),
        ...templateExtras(item),
      }));

    const { error: deleteErr } = await supabase
      .from('task_template_items')
      .delete()
      .eq('template_id', templateId);
    if (deleteErr) throw new Error(deleteErr.message);

    if (!normalized.length) return { data: [] };

    const { data, error } = await supabase
      .from('task_template_items')
      .insert(normalized)
      .select()
      .order('sort_order', { ascending: true });
    if (error) throw new Error(error.message);
    return { data: rowsToObjs<TaskTemplateItem>(data || []) };
  },

  removeTemplate: async (templateId: string): Promise<void> => {
    await ensureAdminRole();
    const { error } = await supabase.from('task_templates').delete().eq('id', templateId);
    if (error) throw new Error(error.message);
  },

  applyToProject: async (templateId: string, targetProjectId: string): Promise<{ data: Task[] }> => {
    const canWriteTarget = await checkProjectPermission(targetProjectId, 'write', 'tasks');
    if (!canWriteTarget) throw new Error('FORBIDDEN');

    const { data: itemRows, error: itemErr } = await supabase
      .from('task_template_items')
      .select('*')
      .eq('template_id', templateId)
      .order('sort_order', { ascending: true });
    if (itemErr) throw new Error(itemErr.message);

    const items = rowsToObjs<TaskTemplateItem>(itemRows || []);
    if (!items.length) throw new Error('TEMPLATE_HAS_NO_ITEMS');
    const { data: projRow } = await supabase.from('projects').select('customer_abbreviation').eq('id', targetProjectId).maybeSingle();
    const customerTag = String((projRow as { customer_abbreviation?: string } | null)?.customer_abbreviation || '');

    const sorted = [...items].sort((a, b) => {
      const levelDiff = Number(a.level || 0) - Number(b.level || 0);
      if (levelDiff !== 0) return levelDiff;
      return Number(a.sortOrder || 0) - Number(b.sortOrder || 0);
    });
    const idByWbs = new Map<string, string>();
    sorted.forEach((item) => { if (item.wbs && !idByWbs.has(item.wbs)) idByWbs.set(item.wbs, newTaskId()); });
    const payloadIds = new Set<string>();

    const payloads = sorted.map((item) => {
      const ownId = item.wbs && idByWbs.get(item.wbs);
      // Duplicate/blank WBS rows still get their own id.
      const id = ownId && !payloadIds.has(ownId) ? ownId : newTaskId();
      payloadIds.add(id);
      const parentId = item.parentWbs ? idByWbs.get(item.parentWbs) || '' : '';
      return objToRow({
        id,
        projectId: targetProjectId,
        wbs: item.wbs,
        taskName: item.taskName,
        effortManday: normalizeEffortManday(item.effortManday),
        startDate: '',
        endDate: '',
        actualFinish: '',
        phase: '',
        duration: Math.max(0, Number(item.duration || 0)),
        percentComplete: 0,
        status: 'Todo',
        resource: resourceForProject(String(item.resource || ''), customerTag),
        relatedTask: '',
        relatedTaskType: 'FS',
        relatedTaskLagDays: 0,
        parentId: parentId === id ? '' : parentId,
        level: Number(item.level || 0),
        sortOrder: Number(item.sortOrder || 0),
        isMilestone: !!item.isMilestone,
        visibility: item.visibility === 'internal' ? 'internal' : 'external',
      } as Record<string, unknown>);
    });

    breakParentCycles(payloads);
    await replaceProjectTasks(targetProjectId, payloads);

    // Methodology: link each deliverable to the task that produces it, and each phase gate to its phase task.
    const idOfItem = (item: TaskTemplateItem) => String(payloads[sorted.indexOf(item)]?.id || '');
    const delLinks = sorted.filter((i) => i.deliverableId).map((i) => ({ project_id: targetProjectId, deliverable_id: i.deliverableId, task_id: idOfItem(i) }));
    const gateLinks = sorted.filter((i) => i.methodologyPhaseId).map((i) => ({ project_id: targetProjectId, phase_id: i.methodologyPhaseId, task_id: idOfItem(i) }));
    if (delLinks.length) {
      const { error } = await supabase.from('project_deliverables').upsert(delLinks, { onConflict: 'project_id,deliverable_id' });
      if (error) console.warn('Template: could not link deliverables', error.message);
    }
    if (gateLinks.length) {
      const { error } = await supabase.from('project_phase_gates').upsert(gateLinks, { onConflict: 'project_id,phase_id' });
      if (error) console.warn('Template: could not link phase gates', error.message);
    }
    return { data: await recalcAndPersistProject(targetProjectId) };
  },
};

/** Detach any row whose parent chain loops back to itself (it would vanish from the tree). */
