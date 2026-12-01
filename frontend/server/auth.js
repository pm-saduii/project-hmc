// Shared server-side helpers for Vercel API functions.
// Kept outside /api so it is not deployed as its own endpoint.
import { createClient } from '@supabase/supabase-js';

export function getServiceClient() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Escape LIKE wildcards so an email can be matched case-insensitively but literally. */
export function escapeLike(value) {
  return String(value || '').replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function getBearerToken(req) {
  const header = String(req.headers.authorization || req.headers.Authorization || '');
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

/**
 * Resolve the signed-in caller from the request's Bearer token.
 * Returns null when the token is missing/invalid or the account is inactive.
 */
export async function getCaller(supabase, req) {
  const token = getBearerToken(req);
  if (!token) return null;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return null;
  const { data: profile } = await supabase
    .from('profiles')
    .select('id,email,role,is_active,project_access_scope')
    .eq('id', data.user.id)
    .maybeSingle();
  if (profile?.is_active === false) return null;
  return {
    token,
    id: data.user.id,
    email: String(profile?.email || data.user.email || '').trim().toLowerCase(),
    role: profile?.role || 'member',
    projectAccessScope: profile?.project_access_scope === 'all' ? 'all' : 'member',
  };
}

/** A client acting as the caller (their JWT), so the database rules (auth.uid(), acting role) apply. */
export function userClient(token) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anon || !token) return null;
  return createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
}

/** Can the caller read the project? Same rule as the database (role, team, membership). */
export async function canAccessProject(_supabase, caller, projectId) {
  if (!caller || !projectId) return false;
  const client = userClient(caller.token);
  if (!client) return false;
  const { data, error } = await client.rpc('can_read_project', { p_project_id: projectId });
  return !error && data === true;
}

/** Access of the caller to every project they can read: [{ project_id, project_role, can_manage, ... }]. */
export async function callerProjectsAccess(caller) {
  const client = userClient(caller?.token);
  if (!client) return [];
  const { data, error } = await client.rpc('my_projects_access');
  return error ? [] : data || [];
}
