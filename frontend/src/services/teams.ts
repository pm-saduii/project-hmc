/** Teams (main teams → sub-teams) and their Team Leads. Everyone reads; only a Super Admin changes them. */
import { supabase } from './supabase';
import type { SubTeam, Team } from '../types';

const team = (r: Record<string, unknown>): Team => ({
  id: String(r.id), code: String(r.code || ''), name: String(r.name || ''), sortOrder: Number(r.sort_order || 0), isActive: r.is_active !== false,
});
const subTeam = (r: Record<string, unknown>): SubTeam => ({
  id: String(r.id), teamId: String(r.team_id), code: String(r.code || ''), name: String(r.name || ''), sortOrder: Number(r.sort_order || 0), isActive: r.is_active !== false,
});
const fail = (error: { message: string } | null) => { if (error) throw new Error(error.message); };

export interface TeamsData { teams: Team[]; subTeams: SubTeam[]; leads: { teamId: string; userId: string }[] }

let cache: Promise<TeamsData> | null = null;

export const teamsApi = {
  /** Teams, sub-teams and leads (cached; pass fresh=true after a change). */
  load: (fresh = false): Promise<TeamsData> => {
    if (!cache || fresh) {
      cache = (async () => {
        const [t, s, l] = await Promise.all([
          supabase.from('teams').select('*').order('sort_order'),
          supabase.from('sub_teams').select('*').order('sort_order'),
          supabase.from('team_leads').select('team_id,user_id'),
        ]);
        if (t.error || s.error) { cache = null; return { teams: [], subTeams: [], leads: [] }; }
        return {
          teams: (t.data || []).map(team),
          subTeams: (s.data || []).map(subTeam),
          leads: ((l.data || []) as { team_id: string; user_id: string }[]).map((r) => ({ teamId: r.team_id, userId: r.user_id })),
        };
      })();
    }
    return cache;
  },
  saveTeam: async (t: Partial<Team> & { code: string; name: string }) => {
    const row = { code: t.code.trim(), name: t.name.trim(), sort_order: t.sortOrder ?? 0, is_active: t.isActive ?? true };
    const { error } = t.id ? await supabase.from('teams').update(row).eq('id', t.id) : await supabase.from('teams').insert(row);
    fail(error); cache = null;
  },
  saveSubTeam: async (s: Partial<SubTeam> & { teamId: string; code: string }) => {
    const row = { team_id: s.teamId, code: s.code.trim(), name: (s.name || s.code).trim(), sort_order: s.sortOrder ?? 0, is_active: s.isActive ?? true };
    const { error } = s.id ? await supabase.from('sub_teams').update(row).eq('id', s.id) : await supabase.from('sub_teams').insert(row);
    fail(error); cache = null;
  },
  removeSubTeam: async (id: string) => { const { error } = await supabase.from('sub_teams').delete().eq('id', id); fail(error); cache = null; },
  /** Make a person lead of a team (a person leads at most one team), or remove them. */
  setLead: async (userId: string, teamId: string | null) => {
    const { error } = teamId
      ? await supabase.from('team_leads').upsert({ team_id: teamId, user_id: userId }, { onConflict: 'user_id' })
      : await supabase.from('team_leads').delete().eq('user_id', userId);
    fail(error); cache = null;
  },
};

export const teamLabel = (data: TeamsData | null, teamId?: string | null, subTeamId?: string | null): string => {
  if (!data || !teamId) return '—';
  const t = data.teams.find((x) => x.id === teamId);
  const s = subTeamId ? data.subTeams.find((x) => x.id === subTeamId) : null;
  return `${t?.name || '—'}${s ? ` · ${s.code}` : ''}`;
};
