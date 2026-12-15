import { supabase } from '../supabase';

// ── RBAC Utility ──────────────────────────────────────────────────────────
/**
 * Same rules as the database (row-level security): asks the database functions, so the app and the rules never disagree.
 * Screen "portfolio-overview" = the project itself (settings, dates, team).
 */
export async function checkProjectPermission(projectId: string, action: 'read' | 'write', screenId?: string): Promise<boolean> {
  if (!projectId) return false;
  const { data, error } = screenId === 'portfolio-overview' || !screenId
    ? await supabase.rpc(action === 'write' ? 'can_manage_project' : 'can_read_project', { p_project_id: projectId })
    : await supabase.rpc('can_access_project_screen', { p_project_id: projectId, p_screen: screenId, p_action: action });
  if (error) throw new Error(error.message);
  return data === true;
}

// helper: get current user id and role (with short-lived cache to avoid lock contention)
type CachedAuthInfo = { role: string; userId: string; email: string | null; projectAccessScope: 'member' | 'all'; screenPermissions: Record<string, 'hidden' | 'read' | 'full'> | string[] | null };
let _authCache: (CachedAuthInfo & { expiresAt: number }) | null = null;
const AUTH_CACHE_TTL_MS = 30_000;

export function clearAuthCache(): void {
  _authCache = null;
}

// Deduplicate concurrent calls: if a fetch is in-flight, queue behind it
let _authFetchPromise: Promise<CachedAuthInfo> | null = null;

export async function getCurrentUserRoleAndId(): Promise<CachedAuthInfo> {
  const now = Date.now();
  if (_authCache && _authCache.expiresAt > now) {
    return { role: _authCache.role, userId: _authCache.userId, email: _authCache.email, projectAccessScope: _authCache.projectAccessScope, screenPermissions: _authCache.screenPermissions };
  }
  if (_authFetchPromise) return _authFetchPromise;

  _authFetchPromise = (async () => {
    const { data: sessionData } = await supabase.auth.getSession();
    let role = 'member';
    let userId = '';
    let email: string | null = null;
    let projectAccessScope: 'member' | 'all' = 'member';
    let screenPermissions: CachedAuthInfo['screenPermissions'] = null;
    const user = sessionData?.session?.user;
    if (user?.id) {
      userId = user.id;
      const { data: profile, error } = await supabase.from('profiles').select('role,email,project_access_scope,screen_permissions').eq('id', userId).maybeSingle();
      if (error) throw new Error(error.message);
      if ((profile as any)?.role) role = (profile as any).role;
      if ((profile as any)?.email) email = (profile as any).email;
      if ((profile as any)?.project_access_scope === 'all') projectAccessScope = 'all';
      if (Array.isArray((profile as any)?.screen_permissions)) screenPermissions = (profile as any).screen_permissions;
      else if ((profile as any)?.screen_permissions && typeof (profile as any).screen_permissions === 'object') screenPermissions = (profile as any).screen_permissions;
      if (!email && user.email) {
        email = user.email;
      }
    }
    _authCache = { role, userId, email, projectAccessScope, screenPermissions, expiresAt: Date.now() + AUTH_CACHE_TTL_MS };
    return { role, userId, email, projectAccessScope, screenPermissions };
  })().finally(() => { _authFetchPromise = null; });

  return _authFetchPromise;
}

// ===== SUPABASE API SERVICE =====
// All data operations go through Supabase PostgreSQL directly.
// No custom backend needed.


export const TASK_DEPENDENCY_TYPES = new Set(['FS', 'SS', 'FF', 'SF']);

// ── Snake ↔ Camel conversion helpers ────────────────────────────────────────

function snakeToCamel(s: string): string {
  return s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}

function camelToSnake(s: string): string {
  return s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

export function rowToObj<T>(row: Record<string, unknown>): T {
  const obj: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    obj[snakeToCamel(k)] = v;
  }
  return obj as T;
}

export function objToRow(obj: Record<string, unknown>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'monthly' || k === 'items') continue; // skip virtual fields
    row[camelToSnake(k)] = v;
  }
  return row;
}

export function rowsToObjs<T>(rows: Record<string, unknown>[]): T[] {
  return rows.map((r) => rowToObj<T>(r));
}

// ── Projects ────────────────────────────────────────────────────────────────
