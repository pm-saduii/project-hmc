import { supabase } from '../supabase';
import type { ProjectChecklistCategoryId, ProjectChecklistProgress, ProjectChecklistTopic } from '../../utils/projectChecklist';
import { checkProjectPermission, getCurrentUserRoleAndId } from './core';

export const projectChecklistApi = {
  getTopics: async (): Promise<ProjectChecklistTopic[]> => {
    const { userId } = await getCurrentUserRoleAndId();
    if (!userId) throw new Error('UNAUTHENTICATED');
    const { data, error } = await supabase
      .from('project_checklist_topics')
      .select('*')
      .order('category', { ascending: true })
      .order('work_system', { ascending: true })
      .order('stage', { ascending: true })
      .order('order_no', { ascending: true });
    if (error) throw new Error(error.message);
    return (data || []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      category: row.category as ProjectChecklistCategoryId,
      ...(row.work_system ? { workSystem: String(row.work_system) } : {}),
      ...(row.stage ? { stage: String(row.stage) as ProjectChecklistTopic['stage'] } : {}),
      orderNo: Number(row.order_no || 10),
      title: String(row.title || ''),
    }));
  },

  replaceTopics: async (topics: ProjectChecklistTopic[]): Promise<ProjectChecklistTopic[]> => {
    const user = await getCurrentUserRoleAndId();
    if (user.role !== 'admin') throw new Error('FORBIDDEN');

    const rows = topics.map((topic) => {
      const workSystem = topic.category === 'project' ? '' : String(topic.workSystem || '').trim();
      const stage = topic.category === 'project' ? String(topic.stage || '').trim() : '';
      if (topic.category !== 'project' && !workSystem) throw new Error('WORK_SYSTEM_REQUIRED');
      if (topic.category === 'project' && !stage) throw new Error('STAGE_REQUIRED');
      const orderNo = Number(topic.orderNo);
      if (!Number.isFinite(orderNo) || orderNo < 1) throw new Error('INVALID_ORDER_NO');
      return {
        id: topic.id,
        category: topic.category,
        work_system: workSystem,
        stage,
        order_no: orderNo,
        title: topic.title.trim(),
      };
    });

    const { data: existingRows, error: listError } = await supabase.from('project_checklist_topics').select('id');
    if (listError) throw new Error(listError.message);
    if (rows.length) {
      const { error } = await supabase.from('project_checklist_topics').upsert(rows, { onConflict: 'id' });
      if (error) throw new Error(error.message);
    }

    const retainedIds = new Set(rows.map((row) => row.id));
    const removedIds = (existingRows || [])
      .map((row: { id: string }) => row.id)
      .filter((id: string) => !retainedIds.has(id));
    if (removedIds.length) {
      const { error } = await supabase.from('project_checklist_topics').delete().in('id', removedIds);
      if (error) throw new Error(error.message);
    }

    return projectChecklistApi.getTopics();
  },

  /** Create or update one topic (admin). */
  saveTopic: async (topic: ProjectChecklistTopic): Promise<void> => {
    const user = await getCurrentUserRoleAndId();
    if (user.role !== 'admin') throw new Error('FORBIDDEN');
    const title = topic.title.trim();
    if (!title) throw new Error('Enter the topic');
    const workSystem = topic.category === 'project' ? '' : String(topic.workSystem || '').trim();
    const stage = topic.category === 'project' ? String(topic.stage || '').trim() : '';
    if (topic.category !== 'project' && !workSystem) throw new Error('Choose a work system');
    if (topic.category === 'project' && !stage) throw new Error('Choose a stage');
    const { error } = await supabase.from('project_checklist_topics').upsert({
      id: topic.id, category: topic.category, work_system: workSystem, stage, order_no: Math.max(1, Math.round(Number(topic.orderNo) || 1)), title,
    }, { onConflict: 'id' });
    if (error) throw new Error(error.message);
  },

  /** Renumber topics (admin): order_no 1..n in the given order. */
  saveTopicOrder: async (ids: string[]): Promise<void> => {
    const user = await getCurrentUserRoleAndId();
    if (user.role !== 'admin') throw new Error('FORBIDDEN');
    for (let i = 0; i < ids.length; i += 1) {
      const { error } = await supabase.from('project_checklist_topics').update({ order_no: i + 1 }).eq('id', ids[i]);
      if (error) throw new Error(error.message);
    }
  },

  deleteTopic: async (id: string): Promise<void> => {
    const user = await getCurrentUserRoleAndId();
    if (user.role !== 'admin') throw new Error('FORBIDDEN');
    const { error } = await supabase.from('project_checklist_topics').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },

  getProgress: async (projectId: string): Promise<ProjectChecklistProgress> => {
    const canRead = await checkProjectPermission(projectId, 'read', 'checklists');
    if (!canRead) throw new Error('FORBIDDEN');
    const { data, error } = await supabase
      .from('project_checklist_progress')
      .select('topic_id, not_required, done, completion_date, completed_by, jira_id, notes, uat_customer, uat_hmc, production_customer, production_hmc')
      .eq('project_id', projectId);
    if (error) throw new Error(error.message);

    return (data || []).reduce<ProjectChecklistProgress>((progress, row: Record<string, unknown>) => {
      progress[String(row.topic_id)] = {
        notRequired: Boolean(row.not_required),
        done: Boolean(row.done),
        completionDate: String(row.completion_date || ''),
        completedBy: String(row.completed_by || ''),
        jiraId: String(row.jira_id || ''),
        notes: String(row.notes || ''),
        uatCustomer: row.uat_customer == null ? '' : String(row.uat_customer),
        uatHmc: row.uat_hmc == null ? '' : String(row.uat_hmc),
        productionCustomer: row.production_customer == null ? '' : String(row.production_customer),
        productionHmc: row.production_hmc == null ? '' : String(row.production_hmc),
      };
      return progress;
    }, {});
  },

  saveProgress: async (projectId: string, progress: ProjectChecklistProgress): Promise<void> => {
    const canWrite = await checkProjectPermission(projectId, 'write', 'checklists');
    if (!canWrite) throw new Error('FORBIDDEN');
    const { userId } = await getCurrentUserRoleAndId();
    const numberOrNull = (value?: string) => {
      if (value == null || value.trim() === '') return null;
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    };
    const rows = Object.entries(progress).map(([topicId, item]) => ({
      project_id: projectId,
      topic_id: topicId,
      not_required: Boolean(item.notRequired),
      done: Boolean(item.done),
      completion_date: item.completionDate || null,
      completed_by: item.completedBy || '',
      jira_id: item.jiraId || '',
      notes: item.notes || '',
      uat_customer: numberOrNull(item.uatCustomer),
      uat_hmc: numberOrNull(item.uatHmc),
      production_customer: numberOrNull(item.productionCustomer),
      production_hmc: numberOrNull(item.productionHmc),
      updated_by: userId || null,
    }));
    if (!rows.length) return;
    const { error } = await supabase
      .from('project_checklist_progress')
      .upsert(rows, { onConflict: 'project_id,topic_id' });
    if (error) throw new Error(error.message);
  },
};
// ── Tasks ───────────────────────────────────────────────────────────────────
