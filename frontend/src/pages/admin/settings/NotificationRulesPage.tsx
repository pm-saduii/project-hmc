import React from 'react';
import toast from 'react-hot-toast';
import { Btn } from '../../../components/Common';
import { AdminHeader, Switch, tw } from '../../../components/Admin/AdminUi';
import { cx } from '../../../utils/cx';
import { notificationsApi, teamsHookProblem, type NotifyRule } from '../../../services/notifications';
import { useQueryClient } from '@tanstack/react-query';
import { errorText, qk, useNotifyGlobalHook, useNotifyRules } from '../../../queries';

/** Settings › Notifications: switch rules on/off, choose email / Teams, tune days, default Teams channel. */
export default function NotificationRulesPage({ eyebrow }: { eyebrow: string }) {
  const qc = useQueryClient();
  const rulesQ = useNotifyRules();
  const hookQ = useNotifyGlobalHook();
  const rules = rulesQ.data ?? null;
  const error = rulesQ.error ? errorText(rulesQ.error) : '';
  const savedHook = hookQ.data ?? '';
  const [hook, setHook] = React.useState('');
  React.useEffect(() => { setHook(savedHook); }, [savedHook]);

  const setRules = (fn: (list: NotifyRule[]) => NotifyRule[]) => qc.setQueryData<NotifyRule[]>(qk.notifyRules, (list) => (list ? fn(list) : list));
  const patch = async (r: NotifyRule, p: Partial<NotifyRule>) => {
    setRules((list) => list.map((x) => (x.id === r.id ? { ...x, ...p } : x))); // show the change at once
    try { await notificationsApi.saveRule(r.id, p); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); setRules((list) => list.map((x) => (x.id === r.id ? r : x))); }
  };
  const saveHook = async () => {
    const url = hook.trim();
    const problem = teamsHookProblem(url);
    if (problem) { toast.error(problem, { duration: 8000 }); return; }
    try { await notificationsApi.saveGlobalHook(url); qc.setQueryData(qk.notifyGlobalHook, url); toast.success('Saved'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); }
  };

  if (error) return <div data-card="" className={cx(tw.panel, 'p-[18px] text-[13px] text-red-500')}>{/relation|schema cache/i.test(error) ? 'Run the migration 2026-11-29-notifications.sql first.' : error}</div>;

  return (
    <>
      <AdminHeader eyebrow={eyebrow} title="Notification rules"
        description="Checked every morning at 08:30 (Bangkok). Email goes to the people named in each rule; Teams posts one card per project to the project's channel." />
      <section data-card="" className={cx(tw.panel, 'overflow-x-auto')}>
        <table className="w-full min-w-[820px] border-collapse">
          <thead><tr><th className={tw.th}>Rule</th><th className={tw.th}>Sent to</th><th className={cx(tw.th, 'w-[90px]')}>Days</th><th className={cx(tw.th, 'w-[70px]')}>On</th><th className={cx(tw.th, 'w-[70px]')}>Email</th><th className={cx(tw.th, 'w-[70px]')}>Teams</th></tr></thead>
          <tbody>
            {!rules ? <tr><td colSpan={6} className={cx(tw.td, 'text-ink-2')}>Loading…</td></tr> : rules.map((r) => (
              <tr key={r.id} className={r.enabled ? undefined : 'opacity-[0.55]'}>
                <td className={tw.td}><div className="font-semibold">{r.id} · {r.name}</div><div className="text-[11px] text-ink-2">{r.description}</div></td>
                <td className={cx(tw.td, 'text-ink-2')}>{r.recipients}</td>
                <td className={tw.td}>{r.days == null ? <span className="text-ink-3">—</span> : (
                  <input type="number" min={1} max={60} defaultValue={r.days} aria-label={`${r.name} days`} className={cx(tw.input, '!h-[30px] !w-16')}
                    onBlur={(e) => { const v = Math.max(1, Math.min(60, Number(e.target.value) || r.days || 1)); if (v !== r.days) void patch(r, { days: v }); }} />
                )}</td>
                <td className={tw.td}><Switch checked={r.enabled} onChange={(v) => void patch(r, { enabled: v })} label={`${r.name} on`} /></td>
                <td className={tw.td}><Switch checked={r.email} disabled={!r.enabled} onChange={(v) => void patch(r, { email: v })} label={`${r.name} email`} /></td>
                <td className={tw.td}><Switch checked={r.teams} disabled={!r.enabled} onChange={(v) => void patch(r, { teams: v })} label={`${r.name} Teams`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section data-card="" className={cx(tw.panel, 'flex flex-col gap-2 p-[18px]')}>
        <h2 className="m-0 text-[16px] font-bold text-ink">Default Teams channel</h2>
        <div className={tw.hint}>Used for projects that have no channel of their own (set in Notifications › Teams channels). In the Teams channel or group chat: ⋯ › Workflows › "Post to a channel when a webhook request is received" (channel) or "Post to a chat when a webhook request is received" (group chat).</div>
        <div className="flex gap-2">
          <input value={hook} onChange={(e) => setHook(e.target.value)} placeholder="https://…" aria-label="Default Teams link" className={cx(tw.input, 'flex-1')} />
          <Btn onClick={() => void saveHook()} disabled={hook.trim() === savedHook}>Save</Btn>
        </div>
      </section>
      <div className={tw.hint}>Finished projects (Hyper Care, closed) get no notifications. Each message goes out at most once a day.</div>
    </>
  );
}
