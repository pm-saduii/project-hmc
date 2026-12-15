/**
 * Go-live Checklist: standard topics (Settings) and each project's checked items.
 * A project gets the topics for every project plus those of the modules and services the customer bought.
 */
import { supabase } from './supabase';
import { issueApi } from './api';
import type { Project } from '../types';

export type GoLiveSection = 'readiness' | 'module' | 'data' | 'service';
export type GoLiveResult = 'pending' | 'pass' | 'fail' | 'na';

export const SECTIONS: { key: GoLiveSection; label: string; hint: string }[] = [
  { key: 'readiness', label: 'Readiness (Go / No-Go)', hint: 'Sign-offs, defects, cut-over, users, training, support' },
  { key: 'module', label: 'Modules', hint: 'Each module the customer bought works correctly' },
  { key: 'data', label: 'Data reconciliation', hint: 'Production data matches the source' },
  { key: 'service', label: 'Services', hint: 'Customization, integration and outsourcing' },
];
export const RESULT_LOOK: Record<GoLiveResult, { label: string; bg: string; fg: string }> = {
  pending: { label: 'Not checked', bg: '#F1F5F9', fg: '#475569' },
  pass: { label: 'Pass', bg: '#D1FAE5', fg: '#047857' },
  fail: { label: 'Fail', bg: '#FEE2E2', fg: '#B91C1C' },
  na: { label: 'N/A', bg: '#E2E8F0', fg: '#64748B' },
};

export interface GoLiveTopic {
  id: string; section: GoLiveSection; scope: string; title: string; howToCheck: string; needsCustomer: boolean; sortOrder: number; active: boolean;
}
export interface GoLiveItem {
  id: string; projectId: string; topicId: string | null; section: GoLiveSection; scope: string; title: string; howToCheck: string;
  needsCustomer: boolean; sortOrder: number; result: GoLiveResult; checkedBy: string; checkedOn: string | null;
  customerName: string; customerOn: string | null; evidence: string; remark: string; issueId: string | null; updatedAt: string;
}

const fail = (error: { message: string } | null) => { if (error) throw new Error(/golive_/.test(error.message) ? 'Run the migration 2026-12-17-golive-checklist.sql first.' : error.message); };
const topicOf = (r: Record<string, unknown>): GoLiveTopic => ({
  id: String(r.id), section: r.section as GoLiveSection, scope: String(r.scope || ''), title: String(r.title || ''), howToCheck: String(r.how_to_check || ''),
  needsCustomer: !!r.needs_customer, sortOrder: Number(r.sort_order || 0), active: r.active !== false,
});
const itemOf = (r: Record<string, unknown>): GoLiveItem => ({
  id: String(r.id), projectId: String(r.project_id), topicId: (r.topic_id as string) || null, section: r.section as GoLiveSection, scope: String(r.scope || ''),
  title: String(r.title || ''), howToCheck: String(r.how_to_check || ''), needsCustomer: !!r.needs_customer, sortOrder: Number(r.sort_order || 0),
  result: (r.result as GoLiveResult) || 'pending', checkedBy: String(r.checked_by || ''), checkedOn: (r.checked_on as string) || null,
  customerName: String(r.customer_name || ''), customerOn: (r.customer_on as string) || null, evidence: String(r.evidence || ''), remark: String(r.remark || ''),
  issueId: (r.issue_id as string) || null, updatedAt: String(r.updated_at || ''),
});
const snake: Record<string, string> = {
  result: 'result', checkedBy: 'checked_by', checkedOn: 'checked_on', customerName: 'customer_name', customerOn: 'customer_on', evidence: 'evidence', remark: 'remark',
  issueId: 'issue_id', title: 'title', howToCheck: 'how_to_check', needsCustomer: 'needs_customer', section: 'section', scope: 'scope', sortOrder: 'sort_order', active: 'active',
};
const toRow = (patch: Record<string, unknown>) => Object.fromEntries(Object.entries(patch).filter(([k]) => snake[k]).map(([k, v]) => [snake[k], v === '' && /On$/.test(k) ? null : v]));

/** Topics a project needs: every-project topics plus those of the modules and services bought. */
export function topicsFor(topics: GoLiveTopic[], project: Pick<Project, 'purchase'>): GoLiveTopic[] {
  const bought = new Set([...(project.purchase?.modules || []), ...(project.purchase?.services || [])]);
  return topics.filter((t) => t.active && (!t.scope || bought.has(t.scope)));
}

export const goLiveApi = {
  topics: async (): Promise<GoLiveTopic[]> => {
    const { data, error } = await supabase.from('golive_topics').select('*').order('section').order('sort_order');
    fail(error); return (data || []).map(topicOf);
  },
  saveTopic: async (t: Partial<GoLiveTopic> & { title: string; section: GoLiveSection }) => {
    const row = toRow(t as Record<string, unknown>);
    const { error } = t.id ? await supabase.from('golive_topics').update(row).eq('id', t.id) : await supabase.from('golive_topics').insert(row);
    fail(error);
  },
  removeTopic: async (id: string) => { const { error } = await supabase.from('golive_topics').delete().eq('id', id); fail(error); },

  items: async (projectId: string): Promise<GoLiveItem[]> => {
    const { data, error } = await supabase.from('golive_items').select('*').eq('project_id', projectId).order('section').order('sort_order');
    fail(error); return (data || []).map(itemOf);
  },
  /** Add the standard topics the project needs and does not have yet. Returns how many were added. */
  addStandard: async (project: Project, existing: GoLiveItem[]): Promise<number> => {
    const have = new Set(existing.map((i) => i.topicId).filter(Boolean));
    const add = topicsFor(await goLiveApi.topics(), project).filter((t) => !have.has(t.id));
    if (!add.length) return 0;
    const { error } = await supabase.from('golive_items').insert(add.map((t) => ({
      project_id: project.id, topic_id: t.id, section: t.section, scope: t.scope, title: t.title, how_to_check: t.howToCheck, needs_customer: t.needsCustomer, sort_order: t.sortOrder,
    })));
    fail(error); return add.length;
  },
  addCustom: async (projectId: string, section: GoLiveSection, title: string, scope = '') => {
    const { error } = await supabase.from('golive_items').insert({ project_id: projectId, section, scope, title, sort_order: 900 });
    fail(error);
  },
  update: async (id: string, patch: Partial<GoLiveItem>) => {
    const { error } = await supabase.from('golive_items').update(toRow(patch as Record<string, unknown>)).eq('id', id);
    fail(error);
  },
  remove: async (id: string) => { const { error } = await supabase.from('golive_items').delete().eq('id', id); fail(error); },
  /** Raise an Issue for a failed item and link it. */
  raiseIssue: async (item: GoLiveItem, reportedBy: string): Promise<string> => {
    const today = new Date().toISOString().slice(0, 10);
    const { data } = await issueApi.create({
      projectId: item.projectId, issueDate: today, title: `Go-live check failed: ${item.title}`,
      description: [item.howToCheck && `Check: ${item.howToCheck}`, item.remark && `Finding: ${item.remark}`, item.evidence && `Evidence: ${item.evidence}`].filter(Boolean).join('\n'),
      reportedBy, assignedTo: '', status: 'Open', resolvedDate: '', notes: 'From the Go-live Checklist',
    });
    await goLiveApi.update(item.id, { issueId: data.id });
    return data.id;
  },
};

/** Summary: per section pass / checked counts, and whether the project is ready for go-live. */
export function readiness(items: GoLiveItem[]) {
  const counted = (list: GoLiveItem[]) => list.filter((i) => i.result !== 'na');
  const sections = SECTIONS.map((s) => {
    const list = items.filter((i) => i.section === s.key);
    const c = counted(list);
    return { ...s, total: c.length, pass: c.filter((i) => i.result === 'pass').length, fail: c.filter((i) => i.result === 'fail').length, items: list.length };
  });
  const fails = items.filter((i) => i.result === 'fail').length;
  const readinessOpen = items.filter((i) => i.section === 'readiness' && (i.result === 'pending' || i.result === 'fail')).length;
  const all = counted(items);
  const pct = all.length ? Math.round((all.filter((i) => i.result === 'pass').length / all.length) * 100) : 0;
  return { sections, fails, readinessOpen, pct, ready: items.length > 0 && fails === 0 && readinessOpen === 0 };
}
