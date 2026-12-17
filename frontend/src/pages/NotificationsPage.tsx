import React from 'react';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import { Mail, MessageSquare, RefreshCw, Send } from 'lucide-react';
import { Btn, C } from '../components/Common';
import { AdminHeader, Pill, tw } from '../components/Admin/AdminUi';
import { cx } from '../utils/cx';
import { useAuth } from '../contexts/AuthContext';
import { useProjects } from '../queries/projects';
import { notificationsApi, teamsHookProblem } from '../services/notifications';
import { useQueryClient } from '@tanstack/react-query';
import { errorText, qk, useMasterCodes, useNotifyHooks, useNotifyLog, useNotifyPreview } from '../queries';
import { isClosedStatus, isHyperCareStatus } from '../utils/projectHealth';
import { useProjectsAccess } from '../services/access';

/** /notifications — today's rule-based notifications, sending, history and each project's Teams channel. */
export default function NotificationsPage() {
  const { profile } = useAuth();
  const role = profile?.role || '';
  const accessMap = useProjectsAccess();
  const canSend = role === 'admin' || role === 'team_lead' || [...(accessMap?.values() || [])].some((a) => a.canManage);
  const projects = useProjects();
  const masterCodes = useMasterCodes();
  const qc = useQueryClient();
  const previewQ = useNotifyPreview();
  const log = useNotifyLog().data ?? [];
  const hooks = useNotifyHooks().data ?? {};
  const error = previewQ.error ? errorText(previewQ.error, 'Unable to load notifications') : '';
  const queue = previewQ.data?.messages ?? (previewQ.error ? [] : null);
  const date = previewQ.data?.date ?? '';
  const [busy, setBusy] = React.useState('');
  const [open, setOpen] = React.useState<Record<string, boolean>>({});
  const [tab, setTab] = React.useState<'queue' | 'history' | 'teams'>('queue');

  const load = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  const setHooks = (fn: (h: Record<string, string>) => Record<string, string>) => qc.setQueryData<Record<string, string>>(qk.notifyHooks, (h) => fn(h ?? {}));

  const send = async (keys?: string[]) => {
    setBusy(keys ? keys[0] : 'all');
    try {
      const { results } = await notificationsApi.send(keys);
      const sent = results.filter((r) => r.status === 'sent').length;
      const failed = results.filter((r) => r.status === 'failed');
      if (failed.length) toast.error(`${sent} sent, ${failed.length} failed: ${failed[0].error}`, { duration: 7000 });
      else toast.success(`${sent} message${sent === 1 ? '' : 's'} sent`);
      await qc.invalidateQueries({ queryKey: qk.notifyLog });
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not send'); }
    finally { setBusy(''); }
  };

  const projectName = (id: string | null) => { const p = projects.find((x) => x.id === id); return p ? `${p.code}${p.customerAbbreviation ? ` (${p.customerAbbreviation})` : ''}` : '—'; };
  const statusLabel = (status: string) => masterCodes.find((c) => c.codeType === 'project_status' && c.codeValue === status)?.label || '';
  const running = projects.filter((p) => !isClosedStatus(p.status, statusLabel(p.status)) && !isHyperCareStatus(p.status, statusLabel(p.status)));
  const sendable = (queue || []).filter((m) => !m.noRecipient);
  const missing = (queue || []).filter((m) => m.noRecipient);
  const migrationMissing = /relation|schema cache|notification_rules/i.test(error);

  const tabBtn = (key: typeof tab, label: string) => (
    <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}
      className={cx('h-8 cursor-pointer rounded-full border px-3.5 font-sans text-[13px]',
        tab === key ? 'border-[#B8D3EA] bg-brand-light font-semibold text-brand-hover' : 'border-line bg-white font-medium text-ink-2')}>{label}</button>
  );

  return (
    <div className="box-border flex h-full flex-col gap-4 overflow-y-auto px-8 py-6 font-sans [&>*]:shrink-0">
      <AdminHeader title="Notifications"
        description="Reminders worked out from the projects every morning (08:30) and sent by email and to each project's Microsoft Teams channel. Rules are set in Settings › Notifications."
        actions={<>
          <Btn variant="ghost" onClick={() => void load()} title="Refresh"><RefreshCw size={14} /></Btn>
          {canSend && <Btn onClick={() => void send()} disabled={!!busy || !sendable.length}><Send size={14} className="mr-1.5" />{busy === 'all' ? 'Sending…' : `Send all now (${sendable.length})`}</Btn>}
        </>} />

      <div className="flex flex-wrap gap-2">
        {tabBtn('queue', `Today${date ? ` · ${date.split('-').reverse().join('/')}` : ''}`)}{tabBtn('history', 'History')}{canSend && tabBtn('teams', 'Teams channels')}
      </div>

      {error && <div data-card="" className={cx(tw.panel, 'p-4 text-[13px] text-red-500')}>{migrationMissing ? 'Notifications are not set up yet: run the migration 2026-11-29-notifications.sql.' : error}</div>}

      {tab === 'queue' && (
        <section data-card="" className={cx(tw.panel, 'overflow-hidden')}>
          {queue === null ? <div className="p-4 text-[13px] text-ink-2">Working out today's notifications…</div>
            : queue.length === 0 ? <div className="p-4 text-[13px] text-ink-2">Nothing to send today.</div> : (
              <table className="w-full border-collapse">
                <thead><tr><th className={tw.th}>Rule</th><th className={tw.th}>Channel</th><th className={tw.th}>To</th><th className={tw.th}>Items</th>{canSend && <th className={cx(tw.th, 'w-[90px]')}><span className="sr-only">Send</span></th>}</tr></thead>
                <tbody>
                  {[...sendable, ...missing].map((m) => (
                    <React.Fragment key={m.key}>
                      <tr className={m.noRecipient ? 'bg-amber-50' : undefined}>
                        <td className={tw.td}><div className="font-semibold">{m.ruleName}</div><div className="text-[11px] text-ink-3">{m.ruleId}</div></td>
                        <td className={tw.td}>{m.channel === 'email' ? <Pill bg={C.blueBg} fg="#1D4ED8"><Mail size={11} className="mr-1" />Email</Pill> : <Pill bg="#EDE9FE" fg="#5B21B6"><MessageSquare size={11} className="mr-1" />Teams</Pill>}</td>
                        <td className={tw.td}>
                          {m.noRecipient
                            ? <span className="text-[13px] text-amber-700">{m.channel === 'teams' ? 'No Teams channel set for this project' : 'No email found — add the person\'s email in Members, or a Project Manager'}</span>
                            : <><div>{m.recipient}</div>{m.cc.length > 0 && <div className="text-[11px] text-ink-3">cc {m.cc.join(', ')}</div>}</>}
                        </td>
                        <td className={tw.td}>
                          <button type="button" onClick={() => setOpen((o) => ({ ...o, [m.key]: !o[m.key] }))} className="cursor-pointer border-0 bg-transparent p-0 font-sans text-[13px] font-semibold text-brand">
                            {m.items.length} item{m.items.length > 1 ? 's' : ''} · {[...new Set(m.items.map((i) => i.project))].join(', ')}
                          </button>
                        </td>
                        {canSend && <td className={cx(tw.td, 'text-right')}>{!m.noRecipient && <Btn small variant="outline" onClick={() => void send([m.key])} disabled={!!busy}>{busy === m.key ? '…' : 'Send'}</Btn>}</td>}
                      </tr>
                      {open[m.key] && (
                        <tr><td colSpan={canSend ? 5 : 4} className={cx(tw.td, 'bg-page')}>
                          <ul className="m-0 pl-[18px] text-[13px] leading-[1.7]">
                            {m.items.map((i, k) => <li key={k}><strong>{i.project}</strong> · {i.text}{i.when && <span className="text-ink-2"> — {i.when}</span>}</li>)}
                          </ul>
                        </td></tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            )}
        </section>
      )}

      {tab === 'history' && (
        <section data-card="" className={cx(tw.panel, 'overflow-x-auto')}>
          <table className="w-full min-w-[760px] border-collapse">
            <thead><tr><th className={tw.th}>When</th><th className={tw.th}>Rule</th><th className={tw.th}>Channel</th><th className={tw.th}>To</th><th className={tw.th}>Project</th><th className={tw.th}>Status</th></tr></thead>
            <tbody>
              {log.length === 0 ? <tr><td colSpan={6} className={cx(tw.td, 'text-ink-2')}>Nothing sent yet.</td></tr> : log.map((l) => (
                <tr key={l.id}>
                  <td className={cx(tw.td, 'whitespace-nowrap')}>{format(new Date(l.createdAt), 'dd/MM/yyyy HH:mm')}<div className="text-[11px] text-ink-3">{l.trigger}</div></td>
                  <td className={tw.td}>{l.ruleId}<div className="text-[11px] text-ink-3">{l.subject}</div></td>
                  <td className={tw.td}>{l.channel}</td>
                  <td className={tw.td}>{l.recipient}</td>
                  <td className={tw.td}>{projectName(l.projectId)}</td>
                  <td className={tw.td}>
                    <Pill bg={l.status === 'sent' ? C.greenBg : l.status === 'failed' ? C.redBg : C.bg2} fg={l.status === 'sent' ? '#047857' : l.status === 'failed' ? '#B91C1C' : C.text2}>{l.status}</Pill>
                    {l.error && <div className="mt-0.5 text-[11px] text-red-700">{l.error}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'teams' && (
        <section data-card="" className={cx(tw.panel, 'flex flex-col gap-3 p-[18px]')}>
          <div className="text-[13px] leading-relaxed text-ink-2">
            In the project's Teams channel or group chat: <strong>⋯ › Workflows</strong> › <strong>"Post to a channel when a webhook request is received"</strong> (channel) or <strong>"Post to a chat when a webhook request is received"</strong> (group chat), copy the link it gives and paste it here.
            Projects without a link use the default channel set by an admin in Settings › Notifications.
          </div>
          {running.map((p) => <HookRow key={p.id} projectId={p.id} label={projectName(p.id)} name={p.name} value={hooks[p.id] || ''} onSaved={(v) => setHooks((h) => ({ ...h, [p.id]: v }))} />)}
        </section>
      )}
    </div>
  );
}

function HookRow({ projectId, label, name, value, onSaved }: { projectId: string; label: string; name: string; value: string; onSaved: (v: string) => void }) {
  const [draft, setDraft] = React.useState(value);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { setDraft(value); }, [value]);
  const save = async () => {
    const url = draft.trim();
    const problem = teamsHookProblem(url);
    if (problem) { toast.error(problem, { duration: 8000 }); return; }
    setBusy(true);
    try { await notificationsApi.saveHook(projectId, url); onSaved(url); toast.success('Saved'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); }
    finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true);
    try { await notificationsApi.testTeams(projectId); toast.success('Test message posted to Teams'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Teams test failed'); }
    finally { setBusy(false); }
  };
  const savedProblem = teamsHookProblem(value);
  return (
    <div className="grid grid-cols-[minmax(180px,240px)_1fr_auto_auto] items-center gap-2">
      <div><div className="text-[13px] font-semibold text-ink">{label}</div><div className="truncate text-[11px] text-ink-3">{name}</div></div>
      <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="https://… (Teams workflow link)" aria-label={`${label} Teams link`} className={cx(tw.input, '!h-[34px]')} />
      <Btn small variant="outline" onClick={() => void save()} disabled={busy || draft.trim() === value}>Save</Btn>
      <Btn small variant="ghost" onClick={() => void test()} disabled={busy || !value}>Test</Btn>
      {savedProblem && <div role="alert" className="col-[2/-1] text-[11px] leading-normal text-amber-700">⚠ {savedProblem}</div>}
    </div>
  );
}
