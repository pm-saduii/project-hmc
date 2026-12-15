import React from 'react';
import toast from 'react-hot-toast';
import { Plus, X } from 'lucide-react';
import { Btn } from '../../../components/Common';
import { AdminHeader, Pill, tw } from '../../../components/Admin/AdminUi';
import { cx } from '../../../utils/cx';
import { useProjects } from '../../../queries/projects';
import { teamsApi } from '../../../services/teams';
import { useQueryClient } from '@tanstack/react-query';
import { qk, useActiveStaff, useTeams } from '../../../queries';

/**
 * Settings › Teams (Super Admin): main teams, their sub-teams and Team Leads.
 * A project belongs to a main team and a sub-team; access follows the main team. A person leads at most one team.
 */
export default function TeamsPage({ eyebrow, description }: { eyebrow: string; description: string }) {
  const projects = useProjects();
  const qc = useQueryClient();
  const data = useTeams().data ?? null;
  const users = useActiveStaff().data ?? [];
  const [busy, setBusy] = React.useState(false);
  const [newSub, setNewSub] = React.useState<Record<string, string>>({});
  const [newLead, setNewLead] = React.useState<Record<string, string>>({});
  const [newTeam, setNewTeam] = React.useState('');

  const load = () => qc.invalidateQueries({ queryKey: qk.teams });

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); await load(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); }
    finally { setBusy(false); }
  };

  if (!data) return <div className="p-6 text-[13px] text-ink-2">Loading teams…</div>;
  const nameOf = (id: string) => { const u = users.find((x) => x.id === id); return u ? (u.fullName || u.email) : 'Unknown user'; };
  const leadTeamOf = new Map(data.leads.map((l) => [l.userId, l.teamId]));

  return (
    <div className="flex flex-col gap-4">
      <AdminHeader eyebrow={eyebrow} title="Teams" description={description}
        actions={<span className="flex gap-2">
          <input value={newTeam} onChange={(e) => setNewTeam(e.target.value)} placeholder="New team name" aria-label="New team name" className={cx(tw.input, '!w-[180px]')} />
          <Btn disabled={busy || !newTeam.trim()} onClick={() => void run(async () => {
            const n = data.teams.length + 1;
            await teamsApi.saveTeam({ code: `TEAM${n}`, name: newTeam.trim(), sortOrder: n }); setNewTeam('');
          }, 'Team added')}><Plus size={14} className="mr-1" />Add team</Btn>
        </span>} />

      <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-3.5">
        {data.teams.map((t) => {
          const subs = data.subTeams.filter((s) => s.teamId === t.id);
          const leads = data.leads.filter((l) => l.teamId === t.id);
          const nProjects = projects.filter((p) => p.teamId === t.id).length;
          const free = users.filter((u) => !leadTeamOf.has(u.id));
          return (
            <section data-card="" key={t.id} className={cx(tw.panel, 'flex flex-col gap-3 p-4')}>
              <div className="flex items-center gap-2">
                <input defaultValue={t.name} aria-label={`${t.code} name`} className={cx(tw.input, '!text-[15px] !font-bold')}
                  onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== t.name) void run(() => teamsApi.saveTeam({ ...t, name: v }), 'Team renamed'); }} />
                <span className="whitespace-nowrap text-[11px] text-ink-2">{nProjects} project{nProjects === 1 ? '' : 's'}</span>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-bold text-ink-2">SUB-TEAMS</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {subs.map((s) => {
                    const used = projects.some((p) => p.subTeamId === s.id);
                    return (
                      <span key={s.id} className="inline-flex items-center gap-1 rounded-full bg-page-2 py-0.5 pl-2.5 pr-1 text-[12px] font-semibold">
                        {s.code}
                        <button type="button" title={used ? 'Used by a project' : `Remove ${s.code}`} disabled={busy || used}
                          onClick={() => void run(() => teamsApi.removeSubTeam(s.id), 'Sub-team removed')}
                          className={cx('grid border-0 bg-transparent p-0.5', used ? 'cursor-not-allowed text-ink-3 opacity-40' : 'cursor-pointer text-ink-2')}><X size={12} /></button>
                      </span>
                    );
                  })}
                  <input value={newSub[t.id] || ''} onChange={(e) => setNewSub((m) => ({ ...m, [t.id]: e.target.value.toUpperCase() }))} placeholder="e.g. TPS09"
                    aria-label={`New sub-team for ${t.name}`} className={cx(tw.input, '!h-[30px] !w-[100px]')} />
                  <Btn small variant="ghost" disabled={busy || !(newSub[t.id] || '').trim()} onClick={() => void run(async () => {
                    await teamsApi.saveSubTeam({ teamId: t.id, code: newSub[t.id], sortOrder: subs.length + 1 }); setNewSub((m) => ({ ...m, [t.id]: '' }));
                  }, 'Sub-team added')}><Plus size={13} /></Btn>
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-bold text-ink-2">TEAM LEADS</div>
                <div className="flex flex-col gap-1">
                  {leads.length === 0 && <span className="text-[12px] text-ink-3">No Team Lead yet.</span>}
                  {leads.map((l) => (
                    <span key={l.userId} className="flex items-center justify-between gap-2 text-[13px]">
                      <Pill bg="#E0F2FE" fg="#0369A1">{nameOf(l.userId)}</Pill>
                      <button type="button" disabled={busy} onClick={() => void run(() => teamsApi.setLead(l.userId, null), 'Team Lead removed')}
                        className="cursor-pointer border-0 bg-transparent text-[12px] text-red-500">Remove</button>
                    </span>
                  ))}
                  <span className="mt-1 flex gap-1.5">
                    <select value={newLead[t.id] || ''} onChange={(e) => setNewLead((m) => ({ ...m, [t.id]: e.target.value }))} aria-label={`Add Team Lead to ${t.name}`} className={cx(tw.input, '!h-8')}>
                      <option value="">Add a Team Lead…</option>
                      {free.map((u) => <option key={u.id} value={u.id}>{u.fullName || u.email}</option>)}
                    </select>
                    <Btn small disabled={busy || !newLead[t.id]} onClick={() => void run(async () => {
                      await teamsApi.setLead(newLead[t.id], t.id); setNewLead((m) => ({ ...m, [t.id]: '' }));
                    }, 'Team Lead added')}>Add</Btn>
                  </span>
                  <span className="text-[11px] text-ink-3">A person leads one team only; people already leading a team are not listed.</span>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
