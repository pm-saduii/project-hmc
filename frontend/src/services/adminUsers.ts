/**
 * Admin user management. Reads profiles directly (admins can read all rows under RLS);
 * every change goes through /api/users/manage, which checks the caller is an active admin
 * and uses the service role for auth changes (email, password, invite, delete).
 */
import { supabase } from './supabase';
import type { Profile, UserRole } from '../types';

/** A held role (a person may hold several; they act as one at a time). */
export type HeldRole = 'admin' | 'team_lead' | 'sponsor' | 'member';

export interface AdminUser {
  id: string;
  email: string;
  fullName: string;
  /** Role acting as right now. */
  role: UserRole;
  isActive: boolean;
  isSuperAdmin: boolean;
  isSponsor: boolean;
  /** Main team this person leads ('' = none). */
  leadTeamId: string;
  /** Main team this person belongs to ('' = none). */
  teamId: string;
  isClient: boolean;
  createdAt: string;
}

export interface SignInInfo { lastSignInAt: string | null; invitedAt: string | null; confirmedAt: string | null }

export interface UserPatch {
  fullName?: string;
  email?: string;
  password?: string;
  /** With password: they must choose a new one at next sign-in (default true). */
  mustChange?: boolean;
  is_active?: boolean;
  is_super_admin?: boolean;
  is_sponsor?: boolean;
  /** Team the person leads; null = not a Team Lead. */
  lead_team_id?: string | null;
  /** Team the person belongs to. */
  team_id?: string | null;
}

export const ROLE_INFO: Record<HeldRole, { label: string; description: string; bg: string; fg: string }> = {
  admin: { label: 'Super Admin', description: 'Every team and project; settings, teams and users', bg: '#E8F1F8', fg: '#0A3F68' },
  team_lead: { label: 'Team Lead', description: 'Creates and runs the projects of their team; assigns people', bg: '#E0F2FE', fg: '#0369A1' },
  sponsor: { label: 'Project Sponsor', description: 'Sees every project and report; view only', bg: '#F3E8FF', fg: '#6B21A8' },
  member: { label: 'Staff', description: 'The projects they are assigned to, by their role in each', bg: '#F1F5F9', fg: '#334155' },
};
export const ROLE_ORDER: HeldRole[] = ['admin', 'team_lead', 'sponsor', 'member'];

/** Roles a user holds (Staff = every internal user). */
export const heldRoles = (u: AdminUser): HeldRole[] => [
  ...(u.isSuperAdmin ? ['admin' as const] : []),
  ...(u.leadTeamId ? ['team_lead' as const] : []),
  ...(u.isSponsor ? ['sponsor' as const] : []),
  ...(!u.isClient ? ['member' as const] : []),
];

async function token(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error('Your session has expired. Sign in again.');
  return accessToken;
}

const ERROR_TEXT: Record<string, string> = {
  FORBIDDEN: 'Only a Super Admin can do this.',
  CANNOT_REMOVE_OWN_SUPER_ADMIN: 'You cannot remove your own Super Admin role.',
  INVALID_TEAM: 'Pick a valid team.',
  EMAIL_NOT_ALLOWED: 'This email is not in any project member list. Add the person to a project first.',
  NOT_IN_YOUR_TEAM: 'This person is not Staff of your team.',
  TEAM_LEAD_STAFF_ONLY: 'A Team Lead can add Staff only.',
  TEAM_LEAD_STATUS_ONLY: 'A Team Lead can only deactivate or activate people of their team.',
  USER_EXISTS: 'This email already has an account.',
  ROLE_TYPE_MISMATCH: 'This role does not match the member type (customer contacts can only be clients).',
  ADMIN_ACCESS_IS_FIXED: 'Admins always have full access.',
  CANNOT_DEACTIVATE_SELF: 'You cannot deactivate your own account.',
  CANNOT_CHANGE_SELF_ROLE: 'You cannot change your own role.',
  CANNOT_DELETE_SELF: 'You cannot delete your own account.',
  ONLY_INACTIVE_USERS_CAN_BE_DELETED: 'Deactivate the user before deleting.',
  PASSWORD_TOO_SHORT: 'The password must be at least 6 characters.',
  USER_INACTIVE: 'Activate the user before resetting the password.',
  TEAM_LEAD_DELETE_NEW_ONLY: 'A Team Lead can delete only people who have never signed in. Deactivate this person instead.',
  INVALID_EMAIL: 'Enter a valid email address.',
  INVALID_SCREEN_PERMISSIONS: 'Some screen permissions are not valid.',
};

async function call(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', body?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch('/api/users/manage', {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let result: Record<string, unknown> = {};
  try { result = text ? JSON.parse(text) : {}; } catch { result = { error: `User service unavailable (HTTP ${response.status})` }; }
  if (!response.ok) {
    const code = String(result.error || `HTTP ${response.status}`);
    throw new Error(ERROR_TEXT[code] || code);
  }
  return result;
}

export const adminUsersApi = {
  list: async (): Promise<AdminUser[]> => {
    const [{ data, error }, leads] = await Promise.all([
      supabase.from('profiles').select('id,email,full_name,role,is_active,is_super_admin,is_sponsor,team_id,created_at').order('created_at', { ascending: false }),
      supabase.from('team_leads').select('team_id,user_id'),
    ]);
    if (error) throw new Error(error.message);
    const leadOf = new Map(((leads.data || []) as { team_id: string; user_id: string }[]).map((r) => [r.user_id, r.team_id]));
    return (data || []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      email: String(row.email || ''),
      fullName: String(row.full_name || ''),
      role: String(row.role || 'member') as UserRole,
      isActive: row.is_active !== false,
      isSuperAdmin: !!row.is_super_admin,
      isSponsor: !!row.is_sponsor,
      leadTeamId: leadOf.get(String(row.id)) || '',
      teamId: String(row.team_id || ''),
      isClient: row.role === 'client',
      createdAt: String(row.created_at || ''),
    }));
  },

  /** Last sign-in per user id; empty when the server API is not reachable (e.g. local dev). */
  signIns: async (): Promise<Record<string, SignInInfo>> => {
    try {
      const result = await call('GET');
      const users = (result.users as ({ id: string } & SignInInfo)[]) || [];
      return Object.fromEntries(users.map((u) => [u.id, { lastSignInAt: u.lastSignInAt, invitedAt: u.invitedAt, confirmedAt: u.confirmedAt }]));
    } catch {
      return {};
    }
  },

  /** Projects each user can see through the member lists: user id or email → project ids. */
  memberships: async (): Promise<{ byUserId: Map<string, Set<string>>; byEmail: Map<string, Set<string>> }> => {
    const byUserId = new Map<string, Set<string>>();
    const byEmail = new Map<string, Set<string>>();
    const add = (map: Map<string, Set<string>>, key: string, projectId: string) => {
      if (!key || !projectId) return;
      if (!map.has(key)) map.set(key, new Set());
      map.get(key)!.add(projectId);
    };
    const [members, links] = await Promise.all([
      supabase.from('members').select('project_id,email,user_id,role'),
      supabase.from('project_members').select('project_id,user_id'),
    ]);
    (members.data || []).forEach((m: Record<string, unknown>) => {
      add(byUserId, String(m.user_id || ''), String(m.project_id || ''));
      add(byEmail, String(m.email || '').trim().toLowerCase(), String(m.project_id || ''));
    });
    (links.data || []).forEach((m: Record<string, unknown>) => add(byUserId, String(m.user_id || ''), String(m.project_id || '')));
    return { byUserId, byEmail };
  },

  update: (userId: string, patch: UserPatch) => call('PATCH', { userId, ...patch }),
  /** New generated password (e-mailed to the user, returned once here); they must change it at next sign-in. */
  resetPassword: async (userId: string, sendEmail = true) => {
    const r = await call('POST', { action: 'reset_password', userId, sendEmail });
    return { password: String(r.password || ''), email: String(r.email || ''), emailed: !!r.emailed, emailError: r.emailError ? String(r.emailError) : '' };
  },
  invite: (email: string, fullName: string, role: HeldRole, leadTeamId?: string, teamId?: string) => call('POST', { email, fullName, role, leadTeamId, teamId }),
  /** Deletes a user and their sign-in account: inactive ones (Super Admin), or ones who never signed in (also a Team Lead, for their Staff). */
  remove: async (userId: string) => { await call('DELETE', { userId }); },
};

export const projectIdsFor = (
  user: Pick<AdminUser, 'id' | 'email'>,
  memberships: { byUserId: Map<string, Set<string>>; byEmail: Map<string, Set<string>> },
): Set<string> => new Set([
  ...(memberships.byUserId.get(user.id) || []),
  ...(memberships.byEmail.get(user.email.trim().toLowerCase()) || []),
]);

export type { Profile };
