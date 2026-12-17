import { createClient } from '@supabase/supabase-js';

// Roles a person can hold: Super Admin (is_super_admin), Team Lead (team_leads), Project Sponsor (is_sponsor), Staff.
// profiles.role is the role they act as; the user switches it themselves (switch_role).
const INVITE_ROLES = ['admin', 'team_lead', 'sponsor', 'member'];
const isUuid = (v) => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const PROD_URL = 'https://project-hmc-kappa.vercel.app/';   // production (Vercel)
/** Where the invite's Accept link lands: the app the admin is using, else production. */
function appUrl(req) {
  const origin = String(req.headers.origin || '');
  if (/^https:\/\/[^/]+$/.test(origin)) return `${origin}/`;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) return `https://${host}/`;
  return PROD_URL;
}

export default async function handler(req, res) {
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const missingEnvironment = [];
  if (!supabaseUrl) missingEnvironment.push('SUPABASE_URL or VITE_SUPABASE_URL');
  if (!serviceKey) missingEnvironment.push('SUPABASE_SERVICE_KEY or SUPABASE_SERVICE_ROLE_KEY');
  if (missingEnvironment.length) {
    return res.status(500).json({ error: `Missing server environment variable(s): ${missingEnvironment.join(', ')}` });
  }

  const authHeader = req.headers.authorization || '';
  const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  if (!accessToken) return res.status(401).json({ error: 'MISSING_TOKEN' });

  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
  if (authError || !authData.user) return res.status(401).json({ error: 'INVALID_TOKEN' });

  const callerId = authData.user.id;
  const { data: caller, error: callerError } = await supabase.from('profiles').select('role,is_active,is_super_admin').eq('id', callerId).maybeSingle();
  if (callerError) return res.status(500).json({ error: callerError.message });
  if (!caller || caller.is_active === false) return res.status(403).json({ error: 'FORBIDDEN' });
  const isSuper = caller.role === 'admin' && caller.is_super_admin;
  // A Team Lead (acting) manages the Staff of their own team: add (invite), deactivate / activate, see sign-in dates.
  let leadTeam = null;
  if (!isSuper && caller.role === 'team_lead') {
    const { data: lead } = await supabase.from('team_leads').select('team_id').eq('user_id', callerId).maybeSingle();
    leadTeam = lead?.team_id || null;
  }
  const isLead = !!leadTeam;
  if (!isSuper && !isLead) return res.status(403).json({ error: 'FORBIDDEN' });
  if (isLead && req.method === 'DELETE') return res.status(403).json({ error: 'FORBIDDEN' });

  // GET: sign-in activity for the Users page (only the auth admin API can read it).
  if (req.method === 'GET') {
    const users = [];
    for (let page = 1; page <= 20; page += 1) {
      const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) return res.status(500).json({ error: error.message });
      const batch = data?.users || [];
      batch.forEach((u) => users.push({ id: u.id, lastSignInAt: u.last_sign_in_at || null, invitedAt: u.invited_at || null, confirmedAt: u.email_confirmed_at || null }));
      if (batch.length < 1000) break;
    }
    if (isLead) {
      const { data: mine } = await supabase.from('profiles').select('id').eq('team_id', leadTeam);
      const ids = new Set((mine || []).map((r) => r.id));
      return res.status(200).json({ users: users.filter((u) => ids.has(u.id)) });
    }
    return res.status(200).json({ users });
  }

  if (req.method === 'POST') {
    const email = String(req.body?.email || '').normalize('NFC').replace(/\p{Cf}/gu, '').trim().toLowerCase();
    const fullName = String(req.body?.fullName || '').trim();
    const role = req.body?.role;
    const leadTeamId = req.body?.leadTeamId || null;
    if (!email || !fullName || !INVITE_ROLES.includes(role)) return res.status(400).json({ error: 'INVALID_INVITE_DETAILS' });
    // A Team Lead adds Staff only, always into their own team.
    if (isLead && role !== 'member') return res.status(403).json({ error: 'TEAM_LEAD_STAFF_ONLY' });
    const teamId = isLead ? leadTeam : role === 'team_lead' ? leadTeamId : (isUuid(req.body?.teamId) ? req.body.teamId : null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'INVALID_EMAIL' });
    if (role === 'team_lead' && !isUuid(leadTeamId)) return res.status(400).json({ error: 'INVALID_TEAM' });
    // Customer contacts cannot become staff accounts.
    const { data: contact } = await supabase.from('members').select('type').ilike('email', email).eq('type', 'client').limit(1).maybeSingle();
    const { data: staffRow } = await supabase.from('members').select('type').ilike('email', email).eq('type', 'internal').limit(1).maybeSingle();
    if (contact && !staffRow) return res.status(400).json({ error: 'ROLE_TYPE_MISMATCH' });
    const { data: existing } = await supabase.from('profiles').select('id').ilike('email', email).maybeSingle();
    if (existing) return res.status(400).json({ error: 'USER_EXISTS' });
    // Always a full https:// address of this app: without it Supabase falls back to its Site URL
    // (set without "https://", the Accept link then opened <project>.supabase.co/<site> = "requested path is invalid").
    const { data, error } = await supabase.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName, role: 'member' },
      redirectTo: appUrl(req),
    });
    if (error) return res.status(400).json({ error: error.message });
    if (data.user) {
      const { error: profileError } = await supabase.from('profiles').upsert({
        id: data.user.id, email, full_name: fullName, is_active: true,
        role: role === 'admin' ? 'admin' : role === 'sponsor' ? 'sponsor' : role === 'team_lead' ? 'team_lead' : 'member',
        is_super_admin: role === 'admin', is_sponsor: role === 'sponsor', team_id: teamId,
        project_access_scope: 'member', screen_permissions: null,
      }, { onConflict: 'id' });
      const { error: leadError } = role === 'team_lead'
        ? await supabase.from('team_leads').upsert({ team_id: leadTeamId, user_id: data.user.id }, { onConflict: 'user_id' })
        : { error: null };
      if (profileError || leadError) {
        await supabase.auth.admin.deleteUser(data.user.id);
        return res.status(500).json({ error: (profileError || leadError).message });
      }
    }
    return res.status(200).json({ ok: true, userId: data.user?.id });
  }

  const userId = req.body?.userId;
  if (!userId || typeof userId !== 'string') return res.status(400).json({ error: 'INVALID_USER_ID' });

  const { data: target, error: targetError } = await supabase.from('profiles').select('id,role,is_active,is_super_admin,is_sponsor,team_id').eq('id', userId).maybeSingle();
  if (targetError) return res.status(500).json({ error: targetError.message });
  if (!target) return res.status(404).json({ error: 'USER_NOT_FOUND' });
  if (isLead) {
    // Team Lead: only Staff of their own team, and only deactivate / activate.
    const { data: targetLead } = await supabase.from('team_leads').select('user_id').eq('user_id', userId).maybeSingle();
    if (target.team_id !== leadTeam || target.is_super_admin || target.is_sponsor || targetLead || userId === callerId) return res.status(403).json({ error: 'NOT_IN_YOUR_TEAM' });
    const keys = Object.keys(req.body || {}).filter((k) => k !== 'userId');
    if (!keys.length || keys.some((k) => k !== 'is_active') || typeof req.body.is_active !== 'boolean') return res.status(403).json({ error: 'TEAM_LEAD_STATUS_ONLY' });
    const { error } = await supabase.from('profiles').update({ is_active: req.body.is_active }).eq('id', userId);
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ ok: true });
  }
  if (req.method === 'PATCH') {
    const updates = {};
    const authUpdates = {};
    if (target.is_super_admin && req.body?.is_active === false) return res.status(403).json({ error: 'ADMIN_ACCESS_IS_FIXED' });
    if (userId === callerId && req.body?.is_active === false) return res.status(400).json({ error: 'CANNOT_DEACTIVATE_SELF' });
    if (userId === callerId && req.body?.is_super_admin === false) return res.status(400).json({ error: 'CANNOT_REMOVE_OWN_SUPER_ADMIN' });
    if (req.body?.fullName !== undefined) {
      const fullName = String(req.body.fullName || '').trim();
      if (!fullName) return res.status(400).json({ error: 'FULL_NAME_REQUIRED' });
      updates.full_name = fullName;
    }
    if (typeof req.body?.is_super_admin === 'boolean') updates.is_super_admin = req.body.is_super_admin;
    if (typeof req.body?.is_sponsor === 'boolean') updates.is_sponsor = req.body.is_sponsor;
    if (req.body?.team_id !== undefined) {
      if (req.body.team_id !== null && !isUuid(req.body.team_id)) return res.status(400).json({ error: 'INVALID_TEAM' });
      updates.team_id = req.body.team_id;
    }
    let leadChange;   // undefined = unchanged, null = remove, uuid = lead of that team
    if (req.body?.lead_team_id !== undefined) {
      if (req.body.lead_team_id !== null && !isUuid(req.body.lead_team_id)) return res.status(400).json({ error: 'INVALID_TEAM' });
      leadChange = req.body.lead_team_id;
    }
    if (req.body?.email !== undefined) {
      const email = String(req.body.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'INVALID_EMAIL' });
      authUpdates.email = email;
      authUpdates.email_confirm = true;
      updates.email = email;
    }
    if (req.body?.password) {
      if (String(req.body.password).length < 6) return res.status(400).json({ error: 'PASSWORD_TOO_SHORT' });
      authUpdates.password = String(req.body.password);
    }
    if (Object.keys(authUpdates).length) {
      const { data: authTarget, error: authTargetError } = await supabase.auth.admin.getUserById(userId);
      if (authTargetError || !authTarget.user) return res.status(404).json({ error: 'AUTH_USER_NOT_FOUND' });
      if (req.body?.fullName !== undefined) {
        authUpdates.user_metadata = { ...(authTarget.user.user_metadata || {}), full_name: updates.full_name };
      }
      if (authUpdates.user_metadata_role) {
        authUpdates.user_metadata = { ...(authUpdates.user_metadata || authTarget.user.user_metadata || {}), role: authUpdates.user_metadata_role };
        delete authUpdates.user_metadata_role;
      }
      const { error } = await supabase.auth.admin.updateUserById(userId, authUpdates);
      if (error) return res.status(400).json({ error: error.message });
    }
    if (typeof req.body?.is_active === 'boolean') updates.is_active = req.body.is_active;
    if (!Object.keys(updates).length && !Object.keys(authUpdates).length && leadChange === undefined) return res.status(400).json({ error: 'NO_VALID_UPDATES' });
    if (leadChange !== undefined) {
      const { error } = leadChange === null
        ? await supabase.from('team_leads').delete().eq('user_id', userId)
        : await supabase.from('team_leads').upsert({ team_id: leadChange, user_id: userId }, { onConflict: 'user_id' });
      if (error) return res.status(500).json({ error: error.message });
    }
    // A role they no longer hold: act as Staff (the lowest) from now on.
    const stillHolds = (r) => r === 'member' || r === 'client'
      || (r === 'admin' && (updates.is_super_admin ?? target.is_super_admin))
      || (r === 'sponsor' && (updates.is_sponsor ?? target.is_sponsor))
      || (r === 'team_lead' && (leadChange === undefined ? true : leadChange !== null));
    if (!stillHolds(target.role)) updates.role = 'member';
    if (Object.keys(updates).length) {
      const { data: updated, error } = await supabase.from('profiles').update(updates).eq('id', userId).select('id').maybeSingle();
      if (error) return res.status(500).json({ error: error.message });
      if (!updated) return res.status(404).json({ error: 'USER_NOT_FOUND' });
    }
    return res.status(200).json({ ok: true });
  }

  if (target.is_super_admin) return res.status(403).json({ error: 'ADMIN_ACCESS_IS_FIXED' });
  if (userId === callerId) return res.status(400).json({ error: 'CANNOT_DELETE_SELF' });
  if (target.is_active !== false) return res.status(400).json({ error: 'ONLY_INACTIVE_USERS_CAN_BE_DELETED' });
  const { error } = await supabase.auth.admin.deleteUser(userId);
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ ok: true });
}