import { supabase } from '../supabase';
import type { Employee } from '../../types';

/* Team employee list (table "employees"). The database shows each manager only their teams' people. */
const COLS = 'id, team_id, full_name, thai_name, nickname, email, tel, position, status, updated_at, has_user';
const fromRow = (r: Record<string, unknown>): Employee => ({
  id: String(r.id), teamId: String(r.team_id), fullName: String(r.full_name ?? ''), thaiName: String(r.thai_name ?? ''), nickname: String(r.nickname ?? ''),
  email: String(r.email ?? ''), tel: String(r.tel ?? ''), position: String(r.position ?? ''),
  status: r.status === 'Inactive' ? 'Inactive' : 'Active', hasUser: !!r.has_user, updatedAt: r.updated_at ? String(r.updated_at) : undefined,
});
const toRow = (e: Partial<Employee>) => {
  const row: Record<string, unknown> = {};
  if (e.teamId !== undefined) row.team_id = e.teamId;
  if (e.fullName !== undefined) row.full_name = e.fullName;
  if (e.thaiName !== undefined) row.thai_name = e.thaiName;
  if (e.nickname !== undefined) row.nickname = e.nickname;
  if (e.email !== undefined) row.email = e.email;
  if (e.tel !== undefined) row.tel = e.tel;
  if (e.position !== undefined) row.position = e.position;
  if (e.status !== undefined) row.status = e.status;
  return row;
};
const friendly = (m: string) => (/employees_email_key|duplicate key/i.test(m) ? 'This email is already in the employee list'
  : /row-level security/i.test(m) ? 'You can only manage employees of your own team' : m);

export const employeeApi = {
  list: async (): Promise<Employee[]> => {
    const { data, error } = await supabase.from('employees').select(COLS).order('full_name');
    if (error) throw new Error(error.message);
    return (data || []).map((r) => fromRow(r as Record<string, unknown>));
  },
  myTeams: async (): Promise<string[]> => {
    const { data, error } = await supabase.rpc('my_employee_teams');
    if (error) return [];   // not migrated yet / no rights: nothing to manage
    return ((data || []) as unknown[]).map((v) => String(typeof v === 'object' && v ? Object.values(v as object)[0] : v));
  },
  create: async (e: Partial<Employee>): Promise<Employee> => {
    const { data, error } = await supabase.from('employees').insert(toRow(e)).select(COLS).single();
    if (error) throw new Error(friendly(error.message));
    return fromRow(data as Record<string, unknown>);
  },
  update: async (id: string, e: Partial<Employee>): Promise<Employee> => {
    const { data, error } = await supabase.from('employees').update(toRow(e)).eq('id', id).select(COLS).single();
    if (error) throw new Error(friendly(error.message));
    return fromRow(data as Record<string, unknown>);
  },
};
