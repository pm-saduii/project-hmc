import { randomInt } from 'node:crypto';
import nodemailer from 'nodemailer';
import { createClient } from '@supabase/supabase-js';

const GMAIL_USER = process.env.GMAIL_USER || process.env.GMAIL_USERNAME || process.env.EMAIL_USERNAME;
const GMAIL_APP_PASSWORD = process.env.GMAIL_APP_PASSWORD || process.env.GMAIL_PASSWORD;
const EMAIL_FROM = process.env.EMAIL_FROM || GMAIL_USER;
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** A temporary password: 10 characters, no look-alikes (0/O, 1/l/I), at least one upper, lower and digit. */
export function generatePassword() {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789'];
  const all = sets.join('');
  const chars = sets.map((set) => set[randomInt(set.length)]);
  while (chars.length < 10) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i -= 1) { const j = randomInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

const SUBJECT = 'Project Tracking: your sign-in details';
/** E-mail the temporary password (Gmail SMTP, as the reminders). Returns { error: '' when Gmail accepted it, detail }. */
async function sendPasswordEmail(to, name, password, url) {
  if (!GMAIL_USER || !GMAIL_APP_PASSWORD) return { error: 'Email is not set up on the server (GMAIL_USER / GMAIL_APP_PASSWORD)', detail: '' };
  try {
    const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD } });
    const info = await transporter.sendMail({
      from: EMAIL_FROM, to, subject: SUBJECT,
      text: `Hello ${name || ''}\n\nYour password was reset. Sign in at ${url} with:\n\nEmail: ${to}\nTemporary password: ${password}\n\nYou will be asked to choose a new password right after signing in.`,
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0F172A;line-height:1.6">
        <p>Hello ${esc(name)}</p><p>Your password for <b>Project Tracking</b> was reset. Sign in with:</p>
        <table style="border-collapse:collapse;margin:8px 0 14px"><tr><td style="padding:4px 12px 4px 0;color:#64748B">Email</td><td><b>${esc(to)}</b></td></tr>
        <tr><td style="padding:4px 12px 4px 0;color:#64748B">Temporary password</td><td><b style="font-family:Consolas,monospace;font-size:16px;letter-spacing:1px">${esc(password)}</b></td></tr></table>
        <p><a href="${esc(url)}" style="display:inline-block;background:#0C4C7D;color:#fff;text-decoration:none;padding:9px 18px;border-radius:8px">Sign in</a></p>
        <p style="color:#64748B">You will be asked to choose a new password right after signing in. If you did not ask for this, tell your Team Lead.</p></div>`,
    });
    const rejected = (info.rejected || []).map(String);
    const detail = `Gmail: ${String(info.response || '').slice(0, 200)}${rejected.length ? ` · rejected ${rejected.join(', ')}` : ''}`;
    return { error: rejected.length ? `Gmail refused the address (${rejected.join(', ')})` : '', detail };
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Could not send the email', detail: '' };
  }
}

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

  if (req.method === 'POST' && req.body?.action !== 'reset_password') {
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
        must_change_password: true,   // the Accept link signs them in: they choose their password first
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

  // Reset password: a generated temporary password, e-mailed to the user and shown once to the caller;
  // the user must change it right after signing in. Super Admin: anyone; Team Lead: Staff of their team.
  if (req.method === 'POST' && req.body?.action === 'reset_password') {
    if (isLead) {
      const { data: targetLead } = await supabase.from('team_leads').select('user_id').eq('user_id', userId).maybeSingle();
      if (target.team_id !== leadTeam || target.is_super_admin || target.is_sponsor || targetLead || userId === callerId) return res.status(403).json({ error: 'NOT_IN_YOUR_TEAM' });
    }
    if (target.is_active === false) return res.status(400).json({ error: 'USER_INACTIVE' });
    const { data: authTarget, error: authTargetError } = await supabase.auth.admin.getUserById(userId);
    if (authTargetError || !authTarget.user) return res.status(404).json({ error: 'AUTH_USER_NOT_FOUND' });
    const password = generatePassword();
    const { error: pwError } = await supabase.auth.admin.updateUserById(userId, { password, email_confirm: true });
    if (pwError) return res.status(400).json({ error: pwError.message });
    const { error: flagError } = await supabase.rpc('mark_password_temporary', { p_user_id: userId });
    if (flagError) return res.status(500).json({ error: flagError.message });
    const { data: prof } = await supabase.from('profiles').select('full_name,email').eq('id', userId).maybeSingle();
    const to = prof?.email || authTarget.user.email;
    if (req.body?.sendEmail === false) return res.status(200).json({ ok: true, password, email: to, emailed: false, emailError: 'not requested' });
    const mail = await sendPasswordEmail(to, prof?.full_name || '', password, appUrl(req));
    // Logged with the notifications (Notify › log), so a missing e-mail can be traced; the password is never logged.
    const day = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    await supabase.from('notification_log').insert({ rule_id: 'RESET', project_id: null, channel: 'email', recipient: to, subject: SUBJECT,
      item_count: 1, status: mail.error ? 'failed' : 'sent', error: (mail.error || mail.detail).slice(0, 500), trigger: 'manual', sent_on: day });
    return res.status(200).json({ ok: true, password, email: to, emailed: !mail.error, emailError: mail.error || null });
  }
  // Delete: an inactive account (Super Admin), or one that never signed in — e.g. an invitation to send again
  // (Super Admin; Team Lead for Staff of their team).
  if (req.method === 'DELETE') {
    if (target.is_super_admin) return res.status(403).json({ error: 'ADMIN_ACCESS_IS_FIXED' });
    if (userId === callerId) return res.status(400).json({ error: 'CANNOT_DELETE_SELF' });
    if (isLead) {
      const { data: targetLead } = await supabase.from('team_leads').select('user_id').eq('user_id', userId).maybeSingle();
      if (target.team_id !== leadTeam || target.is_sponsor || targetLead) return res.status(403).json({ error: 'NOT_IN_YOUR_TEAM' });
    }
    const { data: authTarget } = await supabase.auth.admin.getUserById(userId);
    const neverSignedIn = !authTarget?.user?.last_sign_in_at;
    if (isLead && !neverSignedIn) return res.status(403).json({ error: 'TEAM_LEAD_DELETE_NEW_ONLY' });
    if (target.is_active !== false && !neverSignedIn) return res.status(400).json({ error: 'ONLY_INACTIVE_USERS_CAN_BE_DELETED' });
    // project Members keep the person (by email), only the account link goes
    const { error: unlinkError } = await supabase.from('members').update({ user_id: null }).eq('user_id', userId);
    if (unlinkError) return res.status(500).json({ error: unlinkError.message });
    if (authTarget?.user) {
      const { error } = await supabase.auth.admin.deleteUser(userId);
      if (error) return res.status(500).json({ error: error.message });
    }
    await supabase.from('profiles').delete().eq('id', userId);   // already gone with the account (cascade); covers a profile without one
    return res.status(200).json({ ok: true });
  }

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
    // A password set by someone else is temporary (must be changed at next sign-in) unless they say otherwise.
    const markTemporary = !!authUpdates.password && userId !== callerId && req.body.mustChange !== false;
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
      if (markTemporary) {
        const { error: flagError } = await supabase.rpc('mark_password_temporary', { p_user_id: userId });
        if (flagError) return res.status(500).json({ error: flagError.message });
      }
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

  return res.status(405).json({ error: 'Method not allowed' });
}