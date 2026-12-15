import React from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ExternalLink, Plus, Printer, RefreshCw, Trash2, UserCheck } from 'lucide-react';
import { Btn, C } from '../Common';
import { useStore } from '../../store';
import { useAuth } from '../../contexts/AuthContext';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import { projectPath } from '../../utils/projectRoutes';
import { RESULT_LOOK, SECTIONS, goLiveApi, readiness, type GoLiveItem, type GoLiveResult, type GoLiveSection } from '../../services/goLive';
import type { Project } from '../../types';

const F = 'Poppins, sans-serif';
const today = () => new Date().toISOString().slice(0, 10);
const dmy = (v?: string | null) => (v ? v.split('-').reverse().join('/') : '');
const input: React.CSSProperties = { height: 32, border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '0 9px', fontFamily: F, fontSize: 12.5, color: C.text, background: C.white, outline: 'none', width: '100%', boxSizing: 'border-box' };
const label: React.CSSProperties = { fontSize: 10.5, fontWeight: 700, color: C.text2, letterSpacing: '0.04em', textTransform: 'uppercase' };

/**
 * Project › Delivery › Go-live Checklist: check that the system works correctly and completely before go-live.
 * Items come from the standard topics for what the customer bought; each gets Pass / Fail / N/A, who checked,
 * the customer's confirmation, evidence, and an Issue when it fails. "Ready" = readiness all passed and nothing failed.
 */
export default function GoLiveChecklistTab({ project }: { project: Project }) {
  const { profile } = useAuth();
  const canWrite = useRolePermissions().getScreenAccess('checklists') === 'full';
  const members = useStore((s) => s.members);
  const issues = useStore((s) => s.issues);
  const masterCodes = useStore((s) => s.masterCodes);
  const [items, setItems] = React.useState<GoLiveItem[] | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [filter, setFilter] = React.useState<'all' | 'open' | 'fail'>('all');
  const [open, setOpen] = React.useState<Set<string>>(new Set());
  const [adding, setAdding] = React.useState<{ section: GoLiveSection; title: string } | null>(null);
  const me = profile?.fullName || profile?.email || '';

  const load = React.useCallback(async () => {
    try { setItems(await goLiveApi.items(project.id)); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load the checklist'); setItems([]); }
  }, [project.id]);
  React.useEffect(() => { void load(); }, [load]);
  React.useEffect(() => { void useStore.getState().fetchIssues(project.id); }, [project.id]);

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

  if (!items) return <div style={{ padding: 24, fontSize: 13, color: C.text2 }}>Loading…</div>;
  const sum = readiness(items);
  const bought = [...(project.purchase?.modules || []), ...(project.purchase?.services || [])];
  const scopeLabel = (code: string) => masterCodes.find((c) => (c.codeType === 'work_system' || c.codeType === 'purchased_service') && c.codeValue === code)?.label || code;
  const shown = items.filter((i) => filter === 'all' || (filter === 'open' ? i.result === 'pending' || i.result === 'fail' : i.result === 'fail'));
  const issueOf = (id: string | null) => (id ? issues.find((x) => x.id === id) : undefined);

  const printSignOff = () => {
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
      style={{ height: 30, padding: '0 12px', borderRadius: 999, border: `1px solid ${filter === key ? C.primary : C.border}`, background: filter === key ? C.primaryBg : C.white,
        color: filter === key ? C.primary : C.text2, fontFamily: F, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>{text} <span style={{ opacity: 0.7 }}>{n}</span></button>
  );

  return (
    <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14, fontFamily: F }}>
      {/* Header + status */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: C.text }}>Go-live Checklist</h2>
          <div style={{ fontSize: 12, color: C.text2, marginTop: 2 }}>Check that the system works correctly and completely before go-live.</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {canWrite && <Btn small variant="ghost" disabled={busy} onClick={() => void run(async () => { const n = await goLiveApi.addStandard(project, items); toast(n ? `${n} topic(s) added` : 'Nothing new to add'); })}
            title="Add standard topics for what the customer bought that are not here yet"><RefreshCw size={13} style={{ marginRight: 4 }} />Add standard topics</Btn>}
          {canWrite && <Btn small variant="ghost" onClick={() => setAdding({ section: 'readiness', title: '' })}><Plus size={13} style={{ marginRight: 4 }} />Add a topic</Btn>}
          <Btn small variant="outline" onClick={printSignOff} disabled={!items.length}><Printer size={13} style={{ marginRight: 4 }} />Print sign-off</Btn>
        </div>
      </div>

      {error && <div style={{ padding: 12, borderRadius: 10, background: C.redBg, color: '#B91C1C', fontSize: 13 }}>{error}</div>}
      {!bought.length && (
        <div style={{ padding: '10px 12px', borderRadius: 10, background: C.amberBg, color: '#92400E', fontSize: 12.5 }}>
          What the customer bought is not filled in, so only the general topics are here. Fill it in Project Settings, then press "Add standard topics".
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        <div style={{ borderRadius: 12, padding: '12px 14px', background: sum.ready ? '#047857' : '#B45309', color: '#fff', display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.06em', opacity: 0.85 }}>GO-LIVE STATUS</span>
          <span style={{ fontSize: 18, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>{sum.ready ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}{sum.ready ? 'Ready' : 'Not ready'}</span>
          <span style={{ fontSize: 11, opacity: 0.9 }}>{sum.ready ? 'Readiness passed, nothing failed' : `${sum.readinessOpen} readiness open · ${sum.fails} failed`}</span>
        </div>
        {sum.sections.filter((s) => s.items).map((s) => (
          <div key={s.key} style={{ borderRadius: 12, padding: '12px 14px', background: C.white, border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: C.text2 }}>{s.label}</span>
            <span style={{ fontSize: 16, fontWeight: 800, color: C.text }}>{s.pass}/{s.total}{s.fail ? <span style={{ fontSize: 11, color: '#B91C1C', marginLeft: 6 }}>{s.fail} failed</span> : null}</span>
            <span style={{ height: 6, borderRadius: 3, background: C.bg2, overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${s.total ? (s.pass / s.total) * 100 : 0}%`, background: s.fail ? '#F59E0B' : '#10B981' }} /></span>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {filterBtn('all', 'All', items.length)}
        {filterBtn('open', 'Not passed', items.filter((i) => i.result === 'pending' || i.result === 'fail').length)}
        {filterBtn('fail', 'Failed', sum.fails)}
      </div>

      {SECTIONS.map((s) => {
        const list = shown.filter((i) => i.section === s.key).sort((a, b) => a.scope.localeCompare(b.scope) || a.sortOrder - b.sortOrder);
        if (!list.length) return null;
        return (
          <section key={s.key} style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: 12, overflow: 'hidden' }}>
            <div style={{ padding: '10px 14px', background: '#F8FAFC', borderBottom: `1px solid ${C.border}`, display: 'flex', alignItems: 'baseline', gap: 10 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: C.text }}>{s.label}</span>
              <span style={{ fontSize: 11, color: C.text3 }}>{s.hint}</span>
            </div>
            {list.map((i, k) => {
              const expanded = open.has(i.id);
              const issue = issueOf(i.issueId);
              const showScope = i.scope && (k === 0 || list[k - 1].scope !== i.scope);
              return (
                <React.Fragment key={i.id}>
                  {showScope && <div style={{ padding: '6px 14px 2px 46px', fontSize: 11, fontWeight: 700, color: C.primary, letterSpacing: '0.04em', textTransform: 'uppercase' }}>{scopeLabel(i.scope)}</div>}
                  <div style={{ borderTop: k ? `1px solid ${C.bg2}` : 'none' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px' }}>
                      <button type="button" aria-label={expanded ? 'Hide details' : 'Show details'} onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n; })}
                        style={{ border: 0, background: 'transparent', padding: 2, cursor: 'pointer', color: C.text3, display: 'grid' }}>{expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ fontSize: 13, color: C.text, fontWeight: 500 }}>{i.title}</span>
                        {i.howToCheck && !expanded && <span style={{ display: 'block', fontSize: 11, color: C.text3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{i.howToCheck}</span>}
                      </span>
                      {i.needsCustomer && (
                        <span title={i.customerName ? `Confirmed by ${i.customerName} ${dmy(i.customerOn)}` : 'Needs the customer to confirm'}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 600, color: i.customerName ? '#047857' : C.text3, whiteSpace: 'nowrap' }}>
                          <UserCheck size={13} />{i.customerName ? 'Customer ✓' : 'Customer'}
                        </span>
                      )}
                      {issue && (
                        <Link to={projectPath(project.id, 'issues')} title={`${issue.title} · ${issue.status}`}
                          style={{ fontSize: 11, fontWeight: 700, color: issue.status === 'Resolved' ? '#047857' : '#B91C1C', background: issue.status === 'Resolved' ? '#D1FAE5' : C.redBg, padding: '1px 8px', borderRadius: 999, textDecoration: 'none', whiteSpace: 'nowrap' }}>
                          Issue · {issue.status}
                        </Link>
                      )}
                      <span role="radiogroup" aria-label={`Result of ${i.title}`} style={{ display: 'inline-flex', border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden', flexShrink: 0 }}>
                        {(['pass', 'fail', 'na'] as GoLiveResult[]).map((r) => {
                          const on = i.result === r;
                          return (
                            <button key={r} type="button" role="radio" aria-checked={on} disabled={!canWrite} onClick={() => setResult(i, r)}
                              style={{ height: 28, minWidth: 46, padding: '0 8px', border: 0, borderLeft: r === 'pass' ? 0 : `1px solid ${C.border}`, cursor: canWrite ? 'pointer' : 'default', fontFamily: F, fontSize: 11.5, fontWeight: 700,
                                background: on ? RESULT_LOOK[r].fg : C.white, color: on ? '#fff' : C.text2 }}>{RESULT_LOOK[r].label}</button>
                          );
                        })}
                      </span>
                    </div>
                    {expanded && (
                      <div style={{ padding: '4px 14px 14px 46px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                        {i.howToCheck && <div style={{ gridColumn: '1 / -1', fontSize: 12, color: C.text2 }}><b>How to check:</b> {i.howToCheck}</div>}
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><span style={label}>Checked by (HMC)</span>
                          <input defaultValue={i.checkedBy} disabled={!canWrite} onBlur={(e) => e.target.value !== i.checkedBy && void patch(i, { checkedBy: e.target.value })} style={input} /></label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><span style={label}>Checked on</span>
                          <input type="date" defaultValue={i.checkedOn || ''} disabled={!canWrite} onBlur={(e) => (e.target.value || null) !== i.checkedOn && void patch(i, { checkedOn: e.target.value || null })} style={input} /></label>
                        {i.needsCustomer && <>
                          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><span style={label}>Confirmed by (customer)</span>
                            <input defaultValue={i.customerName} disabled={!canWrite} placeholder="Customer name" onBlur={(e) => e.target.value !== i.customerName && void patch(i, { customerName: e.target.value, customerOn: e.target.value && !i.customerOn ? today() : i.customerOn })} style={input} /></label>
                          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><span style={label}>Confirmed on</span>
                            <input type="date" defaultValue={i.customerOn || ''} disabled={!canWrite} onBlur={(e) => (e.target.value || null) !== i.customerOn && void patch(i, { customerOn: e.target.value || null })} style={input} /></label>
                        </>}
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: 'span 2' }}><span style={label}>Evidence (link)</span>
                          <span style={{ display: 'flex', gap: 6 }}>
                            <input defaultValue={i.evidence} disabled={!canWrite} placeholder="https://… (document, screenshot, file)" onBlur={(e) => e.target.value !== i.evidence && void patch(i, { evidence: e.target.value })} style={input} />
                            {/^https?:\/\//.test(i.evidence) && <a href={i.evidence} target="_blank" rel="noreferrer" title="Open" style={{ display: 'grid', placeItems: 'center', width: 32, color: C.primary }}><ExternalLink size={15} /></a>}
                          </span></label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: '1 / -1' }}><span style={label}>Remark / finding</span>
                          <textarea defaultValue={i.remark} disabled={!canWrite} rows={2} onBlur={(e) => e.target.value !== i.remark && void patch(i, { remark: e.target.value })} style={{ ...input, height: 'auto', padding: '6px 9px', resize: 'vertical' }} /></label>
                        <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                          {canWrite && i.result === 'fail' && !i.issueId && (
                            <Btn small variant="outline" disabled={busy} onClick={() => void run(async () => { await goLiveApi.raiseIssue(i, me); await useStore.getState().fetchIssues(project.id); }, 'Issue created')}>
                              <AlertTriangle size={13} style={{ marginRight: 4 }} />Create issue
                            </Btn>
                          )}
                          {canWrite && !i.topicId && (
                            <Btn small variant="ghost" disabled={busy} onClick={() => void run(() => goLiveApi.remove(i.id), 'Topic removed')}><Trash2 size={13} style={{ marginRight: 4 }} />Remove</Btn>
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
      {shown.length === 0 && <div style={{ padding: 30, textAlign: 'center', fontSize: 13, color: C.text3 }}>{items.length ? 'Nothing here with this filter.' : 'No topics yet.'}</div>}

      {adding && (
        <div role="dialog" aria-label="Add a topic" style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.35)', display: 'grid', placeItems: 'center', zIndex: 500 }} onMouseDown={(e) => { if (e.target === e.currentTarget) setAdding(null); }}>
          <div style={{ width: 460, maxWidth: 'calc(100vw - 32px)', background: C.white, borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column', gap: 12, fontFamily: F }}>
            <div style={{ fontSize: 16, fontWeight: 700 }}>Add a topic to this project</div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><span style={label}>Section</span>
              <select value={adding.section} onChange={(e) => setAdding({ ...adding, section: e.target.value as GoLiveSection })} style={input}>
                {SECTIONS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select></label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><span style={label}>What to check</span>
              <input autoFocus value={adding.title} onChange={(e) => setAdding({ ...adding, title: e.target.value })} style={input} placeholder="e.g. Overtime rates for the night shift" /></label>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Btn variant="ghost" onClick={() => setAdding(null)}>Cancel</Btn>
              <Btn disabled={busy || !adding.title.trim()} onClick={() => void run(async () => { await goLiveApi.addCustom(project.id, adding.section, adding.title.trim()); setAdding(null); }, 'Topic added')}>Add</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
