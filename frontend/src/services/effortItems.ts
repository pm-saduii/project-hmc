/**
 * Effort items (Budget Control lines), maintained in Settings › Effort Items:
 * main headings (groups) and the items under them.
 */
import { supabase } from './supabase';
import type { StandardLine } from '../utils/budgetControl';

export interface EffortItemGroup { id: string; code: string; name: string; sortOrder: number; active: boolean }
export interface EffortItem { id: string; groupId: string; code: string; name: string; templateRow: number | null; sortOrder: number; active: boolean }
export interface EffortItemSetup { groups: EffortItemGroup[]; items: EffortItem[] }

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
export const groupLabel = (g: Pick<EffortItemGroup, 'code' | 'name'>) => `${g.code}. ${g.name}`;
export const itemLabel = (i: Pick<EffortItem, 'code' | 'name'>) => `${i.code} ${i.name}`;

export async function loadEffortItems(): Promise<EffortItemSetup> {
  const [g, i] = await Promise.all([
    supabase.from('effort_item_groups').select('*').order('sort_order'),
    supabase.from('effort_items').select('*').order('sort_order'),
  ]);
  if (g.error) throw new Error(g.error.message);
  if (i.error) throw new Error(i.error.message);
  return {
    groups: (g.data || []).map((r: Record<string, unknown>) => ({
      id: String(r.id), code: String(r.code), name: String(r.name), sortOrder: Number(r.sort_order) || 0, active: r.active !== false,
    })),
    items: (i.data || []).map((r: Record<string, unknown>) => ({
      id: String(r.id), groupId: String(r.group_id), code: String(r.code), name: String(r.name),
      templateRow: r.template_row == null ? null : Number(r.template_row), sortOrder: Number(r.sort_order) || 0, active: r.active !== false,
    })),
  };
}

/** Active groups and items, in order, as the lines the Effort tab and the Budget Control report use. */
export function toStandardLines({ groups, items }: EffortItemSetup): StandardLine[] {
  const byOrder = <T extends { sortOrder: number; code: string }>(a: T, b: T) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code, undefined, { numeric: true });
  return groups.filter((g) => g.active).sort(byOrder).flatMap((g) => items
    .filter((i) => i.active && i.groupId === g.id).sort(byOrder)
    .map((i) => ({ code: i.code, name: itemLabel(i), group: groupLabel(g), row: i.templateRow })));
}

const CODE = /^\d+$/;
const ITEM_CODE = /^\d+(?:\.\d+)+$/;

export async function saveEffortGroup(g: Partial<EffortItemGroup> & { code: string; name: string }): Promise<void> {
  const code = g.code.trim(); const name = g.name.trim();
  if (!CODE.test(code)) throw new Error('Group code must be a number, e.g. 5');
  if (!name) throw new Error('Enter the group name');
  const { error } = await supabase.from('effort_item_groups').upsert({
    id: g.id || newId(), code, name, sort_order: g.sortOrder ?? 0, active: g.active ?? true,
  }, { onConflict: 'id' });
  if (error) throw new Error(error.message);
}

export async function saveEffortItem(i: Partial<EffortItem> & { groupId: string; code: string; name: string }): Promise<void> {
  const code = i.code.trim(); const name = i.name.trim();
  if (!ITEM_CODE.test(code)) throw new Error('Item code must look like 2.7');
  if (!name) throw new Error('Enter the item name');
  const { error } = await supabase.from('effort_items').upsert({
    id: i.id || newId(), group_id: i.groupId, code, name, template_row: i.templateRow ?? null, sort_order: i.sortOrder ?? 0, active: i.active ?? true,
  }, { onConflict: 'id' });
  if (error) throw new Error(/effort_items_code_key/.test(error.message) ? `Code ${code} is already used by another item` : error.message);
}

export async function deleteEffortGroup(id: string): Promise<void> {
  const { error } = await supabase.from('effort_item_groups').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteEffortItem(id: string): Promise<void> {
  const { error } = await supabase.from('effort_items').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** Save a new order: ids in their new order get sort_order 1, 2, 3 … */
export async function saveEffortOrder(table: 'effort_item_groups' | 'effort_items', ids: string[]): Promise<void> {
  const results = await Promise.all(ids.map((id, i) => supabase.from(table).update({ sort_order: i + 1 }).eq('id', id)));
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);
}
