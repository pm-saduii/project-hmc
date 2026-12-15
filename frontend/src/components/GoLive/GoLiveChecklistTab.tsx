import { issues as issuesData, useProjectMembers } from '../../queries/projectData';
import type { Issue } from '../../types';
import { cx } from '../../utils/cx';
import { tw } from '../Admin/AdminUi';
import React from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ExternalLink, FileSignature, Plus, Printer, RefreshCw, Trash2, UserCheck } from 'lucide-react';
import { Btn, C } from '../Common';
import { useMasterCodes } from '../../queries';
import { useAuth } from '../../contexts/AuthContext';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import { projectPath } from '../../utils/projectRoutes';
import { RESULT_LOOK, SECTIONS, goLiveApi, readiness, type GoLiveItem, type GoLiveResult, type GoLiveSection } from '../../services/goLive';
import type { Project } from '../../types';
import SignoffFormModal from '../Documents/SignoffFormModal';
import { loadSignoffRecord, saveSignoffForm } from '../Documents/signoffStore';
import type { SignoffForm } from '../../utils/companyDocs';

/** The methodology deliverable "Go-live sign-off": its form is shared with Project › Methodology. */
const GO_LIVE_DELIVERABLE = { id: 'GL', name: 'Go-live sign-off', phase: 'Go-Live' };

const today = () => new Date().toISOString().slice(0, 10);
const dmy = (v?: string | null) => (v ? v.split('-').reverse().join('/') : '');
const label: React.CSSProperties = { fontSize: 10.5, fontWeight: 700, color: C.text2, letterSpacing: '0.04em', textTransform: 'uppercase' };

/**
 * Project › Delivery › Go-live Checklist: check that the system works correctly and completely before go-live.
 * Items come from the standard topics for what the customer bought; each gets Pass / Fail / N/A, who checked,
 * the customer's confirmation, evidence, and an Issue when it fails. "Ready" = readiness all passed and nothing failed.
 */
const NO_ISSUES: Issue[] = [];

export default function GoLiveChecklistTab({ project }: { project: Project }) {
  const { profile } = useAuth();
  const canWrite = useRolePermissions().getScreenAccess('checklists') === 'full';
  const members = useProjectMembers(project.id);
  const issues = issuesData.useList(project.id).data ?? NO_ISSUES;
  const masterCodes = useMasterCodes();
  const [items, setItems] = React.useState<GoLiveItem[] | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [filter, setFilter] = React.useState<'all' | 'open' | 'fail'>('all');
  const [open, setOpen] = React.useState<Set<string>>(new Set());
  const [adding, setAdding] = React.useState<{ section: GoLiveSection; title: string } | null>(null);
  const [signoff, setSignoff] = React.useState<{ form: Partial<SignoffForm> | null; signedDate: string | null } | null>(null);
  const me = profile?.fullName || profile?.email || '';

  const load = React.useCallback(async () => {
    try { setItems(await goLiveApi.items(project.id)); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load the checklist'); setItems([]); }
  }, [project.id]);
  React.useEffect(() => { void load(); }, [load]);

  // First visit: copy the standard topics for what the customer bought.
  const seeded = React.useRef(false);
  React.useEffect(() => {
    if (!items || items.length || seeded.current || !canWrite || error) return;
    seeded.current = true;
    void goLiveApi.addStandard(project, []).then((n) => { if (n) void load(); }).catch(() => undefined);
  }, [items, canWrite, error, project, load]);

  const patch = async (item: GoLiveItem, p: Partial<GoLiveItem>) => {
    setItems((list) => list?.map((x) => (x.id === item.id ? { ...x, ...p } : x)) || list);
    try { await goLiveApi.update(item.id, p); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); void load(); }
  };
  const setResult = (item: GoLiveItem, r: GoLiveResult) => {
    const next = item.result === r ? 'pending' : r;
    void patch(item, { result: next, checkedBy: next === 'pending' ? '' : (item.checkedBy || me), checkedOn: next === 'pending' ? null : (item.checkedOn || today()) });
    if (next === 'fail') setOpen((s) => new Set(s).add(item.id));
  };
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast.success(ok); await load(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); }
    finally { setBusy(false); }
  };

  if (!items) return <div className="p-6 text-[13px] text-ink-2">Loading…</div>;
  const sum = readiness(items);
  const bought = [...(project.purchase?.modules || []), ...(project.purchase?.services || [])];
  const scopeLabel = (code: string) => masterCodes.find((c) => (c.codeType === 'work_system' || c.codeType === 'purchased_service') && c.codeValue === code)?.label || code;
  const shown = items.filter((i) => filter === 'all' || (filter === 'open' ? i.result === 'pending' || i.result === 'fail' : i.result === 'fail'));
  const issueOf = (id: string | null) => (id ? issues.find((x) => x.id === id) : undefined);

  /** Sign-off on the company template (the same form and record as Methodology › Go-live sign-off). */
  const openSignOff = async () => {
    try { setSignoff(await loadSignoffRecord(project.id, GO_LIVE_DELIVERABLE.id)); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not load the sign-off'); }
  };
  const signoffDefaults: Partial<SignoffForm> = {
    description: 'Go-live readiness check and acceptance of the system for go-live',
    deliverables: [
      `Go-live checklist: ${items.length} checks, ${sum.pct}% passed, ${sum.fails} failed`,
      sum.ready ? 'Result: READY for go-live' : `Result: NOT ready (${sum.readinessOpen} readiness item(s) open)`,
    ].join('\n'),
  };

  const printChecklist = () => {
    const pm = members.find((m) => m.projectId === project.id && m.type === 'internal' && m.projectRole === 'pm');
    const adv = members.find((m) => m.projectId === project.id && m.type === 'internal' && m.projectRole === 'advisor');
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    const rows = SECTIONS.map((s) => {
      const list = items.filter((i) => i.section === s.key);
      if (!list.length) return '';
      return `<tr class="sec"><td colspan="6">${esc(s.label)}</td></tr>` + list.map((i, k) => `<tr><td>${k + 1}</td><td>${esc(i.title)}${i.scope ? ` <small>(${esc(scopeLabel(i.scope))})</small>` : ''}</td>
        <td class="r r-${i.result}">${RESULT_LOOK[i.result].label}</td><td>${esc(i.checkedBy)}<br><small>${dmy(i.checkedOn)}</small></td>
        <td>${i.needsCustomer ? `${esc(i.customerName)}<br><small>${dmy(i.customerOn)}</small>` : '<small>—</small>'}</td><td>${esc(i.remark)}</td></tr>`).join('');
    }).join('');
    const sign = (role: string, name: string) => `<div class="sg"><div class="ln"></div><b>${esc(name || '')}</b><span>${role}</span><span>Date ____/____/______</span></div>`;
    const w = window.open('', '_blank');
    if (!w) { toast.error('Allow pop-ups to print'); return; }
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Go-live Checklist · ${esc(project.code || project.name)}</title>
      <style>body{font-family:Poppins,Arial,sans-serif;color:#0F172A;margin:24px;font-size:11px}h1{font-size:18px;margin:0}p{margin:2px 0 12px;color:#475569}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #CBD5E1;padding:5px 6px;vertical-align:top;text-align:left}th{background:#0C4C7D;color:#fff;font-size:10px}
      tr.sec td{background:#E8F1F8;font-weight:700}small{color:#64748B}.r{font-weight:700;white-space:nowrap}.r-pass{color:#047857}.r-fail{color:#B91C1C}.r-na,.r-pending{color:#64748B}
      .sum{display:flex;gap:16px;margin:0 0 12px;font-size:12px}.sum b{font-size:14px}.sgs{display:flex;gap:24px;margin-top:36px}.sg{flex:1;display:flex;flex-direction:column;gap:3px;font-size:11px}
      .ln{border-bottom:1px solid #0F172A;height:40px;margin-bottom:4px}@media print{body{margin:10mm}}</style></head><body>
      <h1>Go-live Checklist · ${esc(project.code || '')} ${esc(project.name)}</h1>
      <p>${esc(project.client || '')} · Printed ${dmy(today())}</p>
      <div class="sum"><span>Result: <b>${sum.ready ? 'READY for go-live' : 'NOT ready'}</b></span><span>Passed <b>${sum.pct}%</b></span><span>Failed <b>${sum.fails}</b></span><span>Readiness open <b>${sum.readinessOpen}</b></span></div>
      <table><thead><tr><th>#</th><th>Check</th><th>Result</th><th>Checked by (HMC)</th><th>Confirmed by (customer)</th><th>Remark</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="sgs">${sign('Project Manager (HMC)', pm?.name || '')}${sign('Project Advisor (HMC)', adv?.name || '')}${sign('Customer representative', '')}</div>
      <script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);
    w.document.close();
  };

  const filterBtn = (key: typeof filter, text: string, n: number) => (
    <button type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
      className="h-[30px] py-0 px-3 rounded-full font-sans text-[12px] font-semibold cursor-pointer" style={{ border: `1px solid ${filter === key ? C.primary : C.border}`, background: filter === key ? C.primaryBg : C.white, color: filter === key ? C.primary : C.text2 }}>{text} <span className="opacity-[0.7]">{n}</span></button>
  );

  return (
    <div className="p-5 flex flex-col gap-3.5 font-sans">
      {/* Header + status */}
      <div className="flex justify-between items-start gap-3 flex-wrap">
        <div>
          <h2 className="m-0 text-[18px] font-extrabold text-ink">Go-live Checklist</h2>
          <div className="text-[12px] text-ink-2 mt-0.5">Check that the system works correctly and completely before go-live.</div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {canWrite && <Btn small variant="ghost" disabled={busy} onClick={() => void run(async () => { const n = await goLiveApi.addStandard(project, items); toast(n ? `${n} topic(s) added` : 'Nothing new to add'); })}
            title="Add standard topics for what the customer bought that are not here yet"><RefreshCw size={13} className="mr-1" />Add standard topics</Btn>}
          {canWrite && <Btn small variant="ghost" onClick={() => setAdding({ section: 'readiness', title: '' })}><Plus size={13} className="mr-1" />Add a topic</Btn>}
          <Btn small variant="ghost" onClick={printChecklist} disabled={!items.length}><Printer size={13} className="mr-1" />Print checklist</Btn>
          <Btn small variant="outline" onClick={() => void openSignOff()} disabled={!items.length}><FileSignature size={13} className="mr-1" />Sign-off</Btn>
        </div>
      </div>

      {error && <div className="p-3 rounded-[10px] bg-red-100 text-[#B91C1C] text-[13px]">{error}</div>}
      {!bought.length && (
        <div className="py-2.5 px-3 rounded-[10px] bg-amber-100 text-[#92400E] text-[12.5px]">
          What the customer bought is not filled in, so only the general topics are here. Fill it in Project Settings, then press "Add standard topics".
        </div>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,_minmax(170px,_1fr))] gap-2.5">
        <div className="rounded-xl py-3 px-3.5 text-[#fff] flex flex-col gap-0.5" style={{ background: sum.ready ? '#047857' : '#B45309' }}>
          <span className="text-[10.5px] font-bold tracking-[0.06em] opacity-[0.85]">GO-LIVE STATUS</span>
          <span className="text-[18px] font-extrabold flex items-center gap-1.5">{sum.ready ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}{sum.ready ? 'Ready' : 'Not ready'}</span>
          <span className="text-[11px] opacity-[0.9]">{sum.ready ? 'Readiness passed, nothing failed' : `${sum.readinessOpen} readiness open · ${sum.fails} failed`}</span>
        </div>
        {sum.sections.filter((s) => s.items).map((s) => (
          <div key={s.key} className="rounded-xl py-3 px-3.5 bg-white border border-line flex flex-col gap-1.5">
            <span className="text-[11px] font-bold text-ink-2">{s.label}</span>
            <span className="text-[16px] font-extrabold text-ink">{s.pass}/{s.total}{s.fail ? <span className="text-[11px] text-[#B91C1C] ml-1.5">{s.fail} failed</span> : null}</span>
            <span className="h-1.5 rounded-[3px] bg-page-2 overflow-hidden"><span className="block h-full" style={{ width: `${s.total ? (s.pass / s.total) * 100 : 0}%`, background: s.fail ? '#F59E0B' : '#10B981' }} /></span>
          </div>
        ))}
      </div>

      <div className="flex gap-1.5 flex-wrap">
        {filterBtn('all', 'All', items.length)}
        {filterBtn('open', 'Not passed', items.filter((i) => i.result === 'pending' || i.result === 'fail').length)}
        {filterBtn('fail', 'Failed', sum.fails)}
      </div>

      {SECTIONS.map((s) => {
        const list = shown.filter((i) => i.section === s.key).sort((a, b) => a.scope.localeCompare(b.scope) || a.sortOrder - b.sortOrder);
        if (!list.length) return null;
        return (
          <section key={s.key} className="bg-white border border-line rounded-xl overflow-hidden">
            <div className="py-2.5 px-3.5 bg-[#F8FAFC] border-b border-b-line flex items-baseline gap-2.5">
              <span className="text-[14px] font-bold text-ink">{s.label}</span>
              <span className="text-[11px] text-ink-3">{s.hint}</span>
            </div>
            {list.map((i, k) => {
              const expanded = open.has(i.id);
              const issue = issueOf(i.issueId);
              const showScope = i.scope && (k === 0 || list[k - 1].scope !== i.scope);
              return (
                <React.Fragment key={i.id}>
                  {showScope && <div className="pt-1.5 pr-3.5 pb-0.5 pl-[46px] text-[11px] font-bold text-brand tracking-[0.04em] uppercase">{scopeLabel(i.scope)}</div>}
                  <div style={{ borderTop: k ? `1px solid ${C.bg2}` : 'none' }}>
                    <div className="flex items-center gap-2.5 py-2 px-3.5">
                      <button type="button" aria-label={expanded ? 'Hide details' : 'Show details'} onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n; })}
                        className="border-0 bg-transparent p-0.5 cursor-pointer text-ink-3 grid">{expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button>
                      <span className="flex-1 min-w-0">
                        <span className="text-[13px] text-ink font-medium">{i.title}</span>
                        {i.howToCheck && !expanded && <span className="block text-[11px] text-ink-3 whitespace-nowrap overflow-hidden text-ellipsis">{i.howToCheck}</span>}
                      </span>
                      {i.needsCustomer && (
                        <span title={i.customerName ? `Confirmed by ${i.customerName} ${dmy(i.customerOn)}` : 'Needs the customer to confirm'}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap" style={{ color: i.customerName ? '#047857' : C.text3 }}>
                          <UserCheck size={13} />{i.customerName ? 'Customer ✓' : 'Customer'}
                        </span>
                      )}
                      {issue && (
                        <Link to={projectPath(project.id, 'issues')} title={`${issue.title} · ${issue.status}`}
                          style={{ fontSize: 11, fontWeight: 700, color: issue.status === 'Resolved' ? '#047857' : '#B91C1C', background: issue.status === 'Resolved' ? '#D1FAE5' : C.redBg, padding: '1px 8px', borderRadius: 999, textDecoration: 'none', whiteSpace: 'nowrap' }}>
                          Issue · {issue.status}
                        </Link>
                      )}
                      <span role="radiogroup" aria-label={`Result of ${i.title}`} className="inline-flex border border-line rounded-lg overflow-hidden shrink-0">
                        {(['pass', 'fail', 'na'] as GoLiveResult[]).map((r) => {
                          const on = i.result === r;
                          return (
                            <button key={r} type="button" role="radio" aria-checked={on} disabled={!canWrite} onClick={() => setResult(i, r)}
                              className="h-7 min-w-[46px] py-0 px-2 border-0 font-sans text-[11.5px] font-bold" style={{ borderLeft: r === 'pass' ? 0 : `1px solid ${C.border}`, cursor: canWrite ? 'pointer' : 'default', background: on ? RESULT_LOOK[r].fg : C.white, color: on ? '#fff' : C.text2 }}>{RESULT_LOOK[r].label}</button>
                          );
                        })}
                      </span>
                    </div>
                    {expanded && (
                      <div className="pt-1 pr-3.5 pb-3.5 pl-[46px] grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2.5 items-start">
                        {i.howToCheck && <div className="sm:col-span-2 text-[12px] text-ink-2"><b>How to check:</b> {i.howToCheck}</div>}
                        <label className="flex flex-col gap-1"><span style={label}>Checked by (HMC)</span>
                          <input defaultValue={i.checkedBy} disabled={!canWrite} onBlur={(e) => e.target.value !== i.checkedBy && void patch(i, { checkedBy: e.target.value })} className={tw.input} /></label>
                        <label className="flex flex-col gap-1"><span style={label}>Checked on</span>
                          <input type="date" defaultValue={i.checkedOn || ''} disabled={!canWrite} onBlur={(e) => (e.target.value || null) !== i.checkedOn && void patch(i, { checkedOn: e.target.value || null })} className={tw.input} /></label>
                        {i.needsCustomer && <>
                          <label className="flex flex-col gap-1"><span style={label}>Confirmed by (customer)</span>
                            <input defaultValue={i.customerName} disabled={!canWrite} placeholder="Customer name" onBlur={(e) => e.target.value !== i.customerName && void patch(i, { customerName: e.target.value, customerOn: e.target.value && !i.customerOn ? today() : i.customerOn })} className={tw.input} /></label>
                          <label className="flex flex-col gap-1"><span style={label}>Confirmed on</span>
                            <input type="date" defaultValue={i.customerOn || ''} disabled={!canWrite} onBlur={(e) => (e.target.value || null) !== i.customerOn && void patch(i, { customerOn: e.target.value || null })} className={tw.input} /></label>
                        </>}
                        <label className="flex flex-col gap-1 sm:col-span-2"><span style={label}>Evidence (link)</span>
                          <span className="flex gap-1.5 items-center">
                            <input defaultValue={i.evidence} disabled={!canWrite} placeholder="https://… (document, screenshot, file)" onBlur={(e) => e.target.value !== i.evidence && void patch(i, { evidence: e.target.value })} className={tw.input} />
                            {/^https?:\/\//.test(i.evidence) && <a href={i.evidence} target="_blank" rel="noreferrer" title="Open" className="grid place-items-center w-8 h-[38px] shrink-0 text-brand"><ExternalLink size={15} /></a>}
                          </span></label>
                        <label className="flex flex-col gap-1 sm:col-span-2"><span style={label}>Remark / finding</span>
                          <textarea defaultValue={i.remark} disabled={!canWrite} rows={2} onBlur={(e) => e.target.value !== i.remark && void patch(i, { remark: e.target.value })} className={cx(tw.input, '!h-auto !py-1.5 !px-[9px] !resize-y')} /></label>
                        <div className="sm:col-span-2 flex gap-2 justify-end">
                          {canWrite && i.result === 'fail' && !i.issueId && (
                            <Btn small variant="outline" disabled={busy} onClick={() => void run(async () => { await goLiveApi.raiseIssue(i, me); await issuesData.fetch(project.id, true); }, 'Issue created')}>
                              <AlertTriangle size={13} className="mr-1" />Create issue
                            </Btn>
                          )}
                          {canWrite && !i.topicId && (
                            <Btn small variant="ghost" disabled={busy} onClick={() => void run(() => goLiveApi.remove(i.id), 'Topic removed')}><Trash2 size={13} className="mr-1" />Remove</Btn>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </React.Fragment>
              );
            })}
          </section>
        );
      })}
      {shown.length === 0 && <div className="p-[30px] text-center text-[13px] text-ink-3">{items.length ? 'Nothing here with this filter.' : 'No topics yet.'}</div>}

      {adding && (
        <div role="dialog" aria-label="Add a topic" className="fixed inset-0 bg-[rgba(15,23,42,0.35)] grid place-items-center z-[500]" onMouseDown={(e) => { if (e.target === e.currentTarget) setAdding(null); }}>
          <div className="w-[460px] max-w-[calc(100vw_-_32px)] bg-white rounded-[14px] p-[18px] flex flex-col gap-3 font-sans">
            <div className="text-[16px] font-bold">Add a topic to this project</div>
            <label className="flex flex-col gap-1"><span style={label}>Section</span>
              <select value={adding.section} onChange={(e) => setAdding({ ...adding, section: e.target.value as GoLiveSection })} className={tw.input}>
                {SECTIONS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select></label>
            <label className="flex flex-col gap-1"><span style={label}>What to check</span>
              <input autoFocus value={adding.title} onChange={(e) => setAdding({ ...adding, title: e.target.value })} className={tw.input} placeholder="e.g. Overtime rates for the night shift" /></label>
            <div className="flex gap-2 justify-end">
              <Btn variant="ghost" onClick={() => setAdding(null)}>Cancel</Btn>
              <Btn disabled={busy || !adding.title.trim()} onClick={() => void run(async () => { await goLiveApi.addCustom(project.id, adding.section, adding.title.trim()); setAdding(null); }, 'Topic added')}>Add</Btn>
            </div>
          </div>
        </div>
      )}

      {signoff && (
        <SignoffFormModal
          project={project}
          deliverableName={GO_LIVE_DELIVERABLE.name}
          phaseName={GO_LIVE_DELIVERABLE.phase}
          members={members.filter((m) => m.projectId === project.id)}
          saved={signoff.form}
          defaults={signoffDefaults}
          signedDate={signoff.signedDate}
          canEdit={canWrite}
          onClose={() => setSignoff(null)}
          onSave={async (form) => {
            const err = await saveSignoffForm(project.id, GO_LIVE_DELIVERABLE.id, form);
            if (err) { toast.error(err); return false; }
            setSignoff((s) => (s ? { ...s, form } : s));
            return true;
          }}
        />
      )}
    </div>
  );
}
