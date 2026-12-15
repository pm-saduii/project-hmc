import React from 'react';
import toast from 'react-hot-toast';
import { Plus, X } from 'lucide-react';
import { Btn, C } from '../../../components/Common';
import { AdminHeader, Pill, input, panel } from '../../../components/Admin/AdminUi';
import { useStore } from '../../../store';
import { teamsApi, type TeamsData } from '../../../services/teams';
import { adminUsersApi, type AdminUser } from '../../../services/adminUsers';

/**
 * Settings › Teams (Super Admin): main teams, their sub-teams and Team Leads.
 * A project belongs to a main team and a sub-team; access follows the main team. A person leads at most one team.
 */
export default function TeamsPage({ eyebrow, description }: { eyebrow: string; description: string }) {
  const projects = useStore((s) => s.projects);
  const [data, setData] = React.useState<TeamsData | null>(null);
  const [users, setUsers] = React.useState<AdminUser[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [newSub, setNewSub] = React.useState<Record<string, string>>({});
  const [newLead, setNewLead] = React.useState<Record<string, string>>({});
  const [newTeam, setNewTeam] = React.useState('');

  const load = React.useCallback(async () => {
    const [d, u] = await Promise.all([teamsApi.load(true), adminUsersApi.list().catch(() => [])]);
    setData(d); setUsers(u.filter((x) => x.isActive && !x.isClient));
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); await load(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); }
    finally { setBusy(false); }
  };

  if (!data) return <div style={{ padding: 24, fontSize: 13, color: C.text2 }}>Loading teams…</div>;
  const nameOf = (id: string) => { const u = users.find((x) => x.id === id); return u ? (u.fullName || u.email) : 'Unknown user'; };
  const leadTeamOf = new Map(data.leads.map((l) => [l.userId, l.teamId]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <AdminHeader eyebrow={eyebrow} title="Teams" description={description}
        actions={<span style={{ display: 'flex', gap: 8 }}>
          <input value={newTeam} onChange={(e) => setNewTeam(e.target.value)} placeholder="New team name" aria-label="New team name" style={{ ...input, width: 180 }} />
          <Btn disabled={busy || !newTeam.trim()} onClick={() => void run(async () => {
            const n = data.teams.length + 1;
            await teamsApi.saveTeam({ code: `TEAM${n}`, name: newTeam.trim(), sortOrder: n }); setNewTeam('');
          }, 'Team added')}><Plus size={14} style={{ marginRight: 4 }} />Add team</Btn>
        </span>} />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 14 }}>
        {data.teams.map((t) => {
          const subs = data.subTeams.filter((s) => s.teamId === t.id);
          const leads = data.leads.filter((l) => l.teamId === t.id);
          const nProjects = projects.filter((p) => p.teamId === t.id).length;
          const free = users.filter((u) => !leadTeamOf.has(u.id));
          return (
            <section data-card="" key={t.id} style={{ ...panel, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input defaultValue={t.name} aria-label={`${t.code} name`} style={{ ...input, fontWeight: 700, fontSize: 15 }}
                  onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== t.name) void run(() => teamsApi.saveTeam({ ...t, name: v }), 'Team renamed'); }} />
                <span style={{ fontSize: 11, color: C.text2, whiteSpace: 'nowrap' }}>{nProjects} project{nProjects === 1 ? '' : 's'}</span>
              </div>

              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: C.text2, marginBottom: 6 }}>SUB-TEAMS</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  {subs.map((s) => {
                    const used = projects.some((p) => p.subTeamId === s.id);
                    return (
                      <span key={s.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 4px 2px 10px', borderRadius: 999, background: C.bg2, fontSize: 12, fontWeight: 600 }}>
                        {s.code}
                        <button type="button" title={used ? 'Used by a project' : `Remove ${s.code}`} disabled={busy || used}
                          onClick={() => void run(() => teamsApi.removeSubTeam(s.id), 'Sub-team removed')}
                          style={{ border: 0, background: 'transparent', cursor: used ? 'not-allowed' : 'pointer', color: used ? C.text3 : C.text2, display: 'grid', padding: 2, opacity: used ? 0.4 : 1 }}><X size={12} /></button>
                      </span>
                    );
                  })}
                  <input value={newSub[t.id] || ''} onChange={(e) => setNewSub((m) => ({ ...m, [t.id]: e.target.value.toUpperCase() }))} placeholder="e.g. TPS09"
                    aria-label={`New sub-team for ${t.name}`} style={{ ...input, width: 100, height: 30 }} />
                  <Btn small variant="ghost" disabled={busy || !(newSub[t.id] || '').trim()} onClick={() => void run(async () => {
                    await teamsApi.saveSubTeam({ teamId: t.id, code: newSub[t.id], sortOrder: subs.length + 1 }); setNewSub((m) => ({ ...m, [t.id]: '' }));
                  }, 'Sub-team added')}><Plus size={13} /></Btn>
                </div>
              </div>

              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: C.text2, marginBottom: 6 }}>TEAM LEADS</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {leads.length === 0 && <span style={{ fontSize: 12, color: C.text3 }}>No Team Lead yet.</span>}
                  {leads.map((l) => (
                    <span key={l.userId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                      <Pill bg="#E0F2FE" fg="#0369A1">{nameOf(l.userId)}</Pill>
                      <button type="button" disabled={busy} onClick={() => void run(() => teamsApi.setLead(l.userId, null), 'Team Lead removed')}
                        style={{ border: 0, background: 'transparent', color: C.red, fontSize: 12, cursor: 'pointer' }}>Remove</button>
                    </span>
                  ))}
                  <span style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                    <select value={newLead[t.id] || ''} onChange={(e) => setNewLead((m) => ({ ...m, [t.id]: e.target.value }))} aria-label={`Add Team Lead to ${t.name}`} style={{ ...input, height: 32 }}>
                      <option value="">Add a Team Lead…</option>
                      {free.map((u) => <option key={u.id} value={u.id}>{u.fullName || u.email}</option>)}
                    </select>
                    <Btn small disabled={busy || !newLead[t.id]} onClick={() => void run(async () => {
                      await teamsApi.setLead(newLead[t.id], t.id); setNewLead((m) => ({ ...m, [t.id]: '' }));
                    }, 'Team Lead added')}>Add</Btn>
                  </span>
                  <span style={{ fontSize: 11, color: C.text3 }}>A person leads one team only; people already leading a team are not listed.</span>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
