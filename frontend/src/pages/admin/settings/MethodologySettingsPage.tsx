import { cx } from '../../../utils/cx';
import React from 'react';
import toast from 'react-hot-toast';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { Btn, C, Modal } from '../../../components/Common';
import { AdminHeader, FormModal, Pill, Switch, tw } from '../../../components/Admin/AdminUi';
import { OWNER_INFO, hasGate, methodologyApi, type MethodDeliverable, type MethodPhase, type MethodStep, type Methodology, type Owner } from '../../../services/methodology';
import { PHASE_ICONS, PhaseIconBadge, phaseColor } from '../../../components/Methodology/MethodBoard';
import { linkBtn } from './LookupListPage';
import { fetchMethodology } from '../../../queries';

type Mode = 'phases' | 'steps' | 'deliverables';
const CODE_RE = /^[A-Z0-9_]{2,16}$/;

/** Move item `index` of an ordered group up or down; returns the rows whose sort order changes (10, 20, 30 …). */
function reorder<T extends { id: string; sortOrder: number }>(group: T[], index: number, dir: -1 | 1): { id: string; sortOrder: number }[] {
  const j = index + dir;
  if (j < 0 || j >= group.length) return [];
  const next = [...group];
  [next[index], next[j]] = [next[j], next[index]];
  return next.map((x, k) => ({ id: x.id, sortOrder: (k + 1) * 10 })).filter((x) => group.find((g) => g.id === x.id)?.sortOrder !== x.sortOrder);
}
const arrowBtn = (disabled: boolean): React.CSSProperties => ({ width: 26, height: 26, display: 'inline-grid', placeItems: 'center', border: `1px solid ${C.border}`, borderRadius: 6, background: C.white, color: disabled ? C.border2 : C.text2, cursor: disabled ? 'default' : 'pointer', padding: 0 });
function MoveButtons({ index, count, onMove, disabled }: { index: number; count: number; onMove: (dir: -1 | 1) => void; disabled?: boolean }) {
  return (
    <span className="inline-flex gap-1">
      <button type="button" aria-label="Move up" disabled={disabled || index === 0} onClick={() => onMove(-1)} style={arrowBtn(!!disabled || index === 0)}><ArrowUp size={13} /></button>
      <button type="button" aria-label="Move down" disabled={disabled || index === count - 1} onClick={() => onMove(1)} style={arrowBtn(!!disabled || index === count - 1)}><ArrowDown size={13} /></button>
    </span>
  );
}

/** Settings › Methodology: phases and gates, and the deliverables (with their template links). */
export default function MethodologySettingsPage({ mode, eyebrow }: { mode: Mode; eyebrow: string }) {
  const [method, setMethod] = React.useState<Methodology | null>(null);
  const [usage, setUsage] = React.useState<Record<string, number>>({});
  const [error, setError] = React.useState('');
  const [phase, setPhase] = React.useState<(MethodPhase & { isNew?: boolean }) | null>(null);
  const [step, setStep] = React.useState<(Partial<MethodStep> & { isNew?: boolean; activitiesText?: string }) | null>(null);
  const [phaseUse, setPhaseUse] = React.useState<Record<string, number>>({});
  const [confirmDelete, setConfirmDelete] = React.useState<{ title: string; text: string; run: () => Promise<void> } | null>(null);
  const [deliverable, setDeliverable] = React.useState<(Partial<MethodDeliverable> & { isNew?: boolean }) | null>(null);
  const [deleting, setDeleting] = React.useState<MethodDeliverable | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const [m, u, pu] = await Promise.all([fetchMethodology(true), methodologyApi.deliverableUsage(), methodologyApi.phaseUsage()]);
      setMethod(m); setUsage(u); setPhaseUse(pu); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load'); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  if (error) return <div data-card="" className={cx(tw.panel, '!p-[18px] !text-red-500 !text-[13px]')}>{/relation|schema cache/i.test(error) ? 'Run the migration 2026-11-27-methodology-and-budget-control.sql first.' : error}</div>;
  if (!method) return <div className="text-[13px] text-ink-2">Loading…</div>;
  const phases = [...method.phases].sort((a, b) => a.sortOrder - b.sortOrder);
  const phaseName = (id: string) => phases.find((p) => p.id === id)?.name || id;
  const stepName = (id: string | null) => method.steps.find((s) => s.id === id)?.name || '—';

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); await load(); return true; } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); return false; } finally { setBusy(false); }
  };

  const move = (rows: { id: string; sortOrder: number }[], save: (r: { id: string; sortOrder: number }) => Promise<void>) => {
    if (!rows.length) return;
    void run(async () => { for (const r of rows) await save(r); }, 'Order saved');
  };
  const deleteModal = confirmDelete && (
    <Modal title={confirmDelete.title} onClose={() => !busy && setConfirmDelete(null)} width={420} closeOnBackdrop={false}>
      <p className="text-[13px] text-ink-2 mt-0 mx-0 mb-5">{confirmDelete.text}</p>
      <div className="flex gap-2.5 justify-end">
        <Btn variant="ghost" onClick={() => setConfirmDelete(null)} disabled={busy}>Cancel</Btn>
        <Btn variant="danger" disabled={busy} onClick={() => void run(confirmDelete.run, 'Deleted').then((ok) => { if (ok) { setConfirmDelete(null); setPhase(null); setStep(null); } })}>{busy ? 'Deleting…' : 'Delete'}</Btn>
      </div>
    </Modal>
  );

  if (mode === 'steps') {
    const stepsOf = (phaseId: string) => method.steps.filter((x) => x.phaseId === phaseId).sort((a, b) => a.sortOrder - b.sortOrder);
    const delCount = (stepId: string) => method.deliverables.filter((d) => d.stepId === stepId).length;
    const st = step;
    const saveStep = async () => {
      if (!st) return;
      const id = String(st.id || '').trim().toUpperCase();
      if (!CODE_RE.test(id)) { toast.error('Code: 2–16 letters, digits or _'); return; }
      if (st.isNew && method.steps.some((x) => x.id === id)) { toast.error(`Code ${id} already exists`); return; }
      if (!String(st.name || '').trim()) { toast.error('Enter a name'); return; }
      const moved = !st.isNew && method.steps.find((x) => x.id === id)?.phaseId !== st.phaseId;
      const payload: Partial<MethodStep> & { id: string } = {
        id, phaseId: st.phaseId, name: String(st.name).trim(), owner: (st.owner || 'HMC') as Owner, objective: String(st.objective || '').trim(),
        activities: String(st.activitiesText || '').split('\n').map((x) => x.trim()).filter(Boolean),
        sortOrder: st.isNew || moved ? Math.max(0, ...stepsOf(String(st.phaseId)).map((x) => x.sortOrder)) + 10 : st.sortOrder,
      };
      const ok = await run(async () => {
        await methodologyApi.saveStep(payload);
        // Deliverables of a step that moves go with it to the new phase
        if (moved) for (const d of method.deliverables.filter((x) => x.stepId === id)) await methodologyApi.saveDeliverable({ id: d.id, phaseId: payload.phaseId });
      }, st.isNew ? 'Step added' : 'Saved');
      if (ok) setStep(null);
    };
    return (
      <>
        <AdminHeader eyebrow={eyebrow} title="Steps" description="What the team does in each phase. Steps show as the bullets on the Methodology board; their checklist opens when a step is clicked."
          actions={<Btn onClick={() => setStep({ isNew: true, phaseId: phases[0]?.id, owner: 'HMC', activitiesText: '' })}><Plus size={14} className="mr-1.5" />Add step</Btn>} />
        {phases.map((p, pi) => {
          const list = stepsOf(p.id);
          return (
            <section data-card="" key={p.id} className={cx(tw.panel, '!overflow-hidden')} style={{ opacity: p.active ? 1 : 0.6 }}>
              <div className="flex items-center gap-2.5 py-2.5 px-3.5 border-b border-b-line bg-[#F8FAFC]">
                <PhaseIconBadge phase={p} index={pi} size={28} />
                <span className="text-[13px] font-bold text-ink flex-1">{String(pi + 1).padStart(2, '0')} · {p.name}</span>
                <button type="button" onClick={() => setStep({ isNew: true, phaseId: p.id, owner: 'HMC', activitiesText: '' })} style={linkBtn(C.primary)}>+ Add step</button>
              </div>
              <table className="w-full" style={{ borderCollapse: 'collapse' }}>
                <tbody>
                  {list.length === 0 && <tr><td className={cx(tw.td, '!text-ink-3')}>No steps yet.</td></tr>}
                  {list.map((x, i) => (
                    <tr key={x.id}>
                      <td className={cx(tw.td, '!w-[70px]')}><MoveButtons index={i} count={list.length} disabled={busy} onMove={(dir) => move(reorder(list, i, dir), (r) => methodologyApi.saveStep(r))} /></td>
                      <td className={tw.td}>
                        <div className="font-semibold">{x.name} <span className="text-[11px] text-ink-3 font-normal">{x.id}</span></div>
                        <div className="text-[11px] text-ink-2">{x.objective || '—'}</div>
                      </td>
                      <td className={cx(tw.td, '!w-[90px]')}><Pill bg={OWNER_INFO[x.owner].bg} fg={OWNER_INFO[x.owner].fg}>{x.owner}</Pill></td>
                      <td className={cx(tw.td, '!w-[130px] !text-ink-2')}>{x.activities.length} checklist · {delCount(x.id)} deliv.</td>
                      <td className={cx(tw.td, '!w-[60px] !text-right')}><button type="button" onClick={() => setStep({ ...x, activitiesText: x.activities.join('\n') })} style={linkBtn(C.primary)}>Edit</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          );
        })}
        {st && (
          <FormModal title={st.isNew ? 'Add step' : 'Edit step'} subtitle="Methodology" onClose={() => setStep(null)} busy={busy} width={600}
            footer={<>
              {!st.isNew && <button type="button" disabled={delCount(String(st.id)) > 0} title={delCount(String(st.id)) ? 'Move or delete its deliverables first' : undefined}
                onClick={() => setConfirmDelete({ title: 'Delete step', text: `Delete "${st.name}"? This cannot be undone.`, run: () => methodologyApi.deleteStep(String(st.id)) })}
                style={{ ...linkBtn('#B91C1C'), opacity: delCount(String(st.id)) ? 0.35 : 1 }}>Delete</button>}
              <span className="ml-auto" />
              <Btn variant="ghost" onClick={() => setStep(null)} disabled={busy}>Cancel</Btn>
              <Btn onClick={() => void saveStep()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn>
            </>}>
            <div className="grid grid-cols-[140px_1fr] gap-3">
              <label className={tw.fieldLabel}>Code<input value={st.id || ''} disabled={!st.isNew} onChange={(e) => setStep({ ...st, id: e.target.value.toUpperCase() })} className={cx(tw.input)} style={{ background: st.isNew ? C.white : C.bg }} placeholder="e.g. PS5" /></label>
              <label className={tw.fieldLabel}>Name<input value={st.name || ''} onChange={(e) => setStep({ ...st, name: e.target.value })} className={tw.input} /></label>
            </div>
            <div className="grid grid-cols-[1fr_1fr] gap-3">
              <label className={tw.fieldLabel}>Phase
                <select value={st.phaseId || ''} onChange={(e) => setStep({ ...st, phaseId: e.target.value })} className={cx(tw.input, '!py-0 !px-2.5')}>
                  {phases.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <label className={tw.fieldLabel}>Led by
                <select value={st.owner || 'HMC'} onChange={(e) => setStep({ ...st, owner: e.target.value as Owner })} className={cx(tw.input, '!py-0 !px-2.5')}>
                  {(Object.keys(OWNER_INFO) as Owner[]).map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </label>
            </div>
            <label className={tw.fieldLabel}>Objective<input value={st.objective || ''} onChange={(e) => setStep({ ...st, objective: e.target.value })} className={tw.input} placeholder="One sentence: what this step achieves" /></label>
            <label className={tw.fieldLabel}>Checklist
              <textarea rows={6} value={st.activitiesText || ''} onChange={(e) => setStep({ ...st, activitiesText: e.target.value })} className={cx(tw.input, '!h-auto !py-2.5 !px-3 !leading-normal')} />
              <span className={tw.hint}>One item per line.{!st.isNew ? ' Moving a step to another phase moves its deliverables too.' : ''}</span>
            </label>
          </FormModal>
        )}
        {deleteModal}
      </>
    );
  }

  if (mode === 'phases') {
    return (
      <>
        <AdminHeader eyebrow={eyebrow} title="Phases & Gates" description="The phases of the implementation methodology, their icon and colour on the board, and the gate each must pass. Leave the gate empty for a phase without one (e.g. Hypercare)."
          actions={<Btn onClick={() => setPhase({ isNew: true, id: '', name: '', description: '', gate: '', sortOrder: Math.max(0, ...phases.map((p) => p.sortOrder)) + 10, active: true, icon: 'flag', color: '' })}><Plus size={14} className="mr-1.5" />Add phase</Btn>} />
        <section data-card="" className={cx(tw.panel, '!overflow-hidden')}>
          <table className="w-full" style={{ borderCollapse: 'collapse' }}>
            <thead><tr><th className={cx(tw.th, '!w-[70px]')}>Order</th><th className={tw.th}>Phase</th><th className={tw.th}>Gate</th><th className={cx(tw.th, '!w-[150px]')}>Contents</th><th className={cx(tw.th, '!w-[70px]')}><span className="absolute -left-[9999px]">Actions</span></th></tr></thead>
            <tbody>
              {phases.map((p, i) => (
                <tr key={p.id} style={{ opacity: p.active ? 1 : 0.55 }}>
                  <td className={tw.td}><MoveButtons index={i} count={phases.length} disabled={busy} onMove={(dir) => move(reorder(phases, i, dir), (r) => methodologyApi.savePhase(r))} /></td>
                  <td className={tw.td}>
                    <div className="flex items-center gap-2.5">
                      <PhaseIconBadge phase={p} index={i} size={34} />
                      <div><div className="font-semibold">{String(i + 1).padStart(2, '0')} · {p.name} <span className="text-[11px] text-ink-3 font-normal">{p.id}</span></div><div className="text-[11px] text-ink-2">{p.description}</div></div>
                    </div>
                  </td>
                  <td className={cx(tw.td, '!text-ink-2')}>{hasGate(p) ? p.gate : <span className="text-ink-3">No gate</span>}</td>
                  <td className={cx(tw.td, '!text-ink-2')}>{method.steps.filter((s) => s.phaseId === p.id).length} steps · {method.deliverables.filter((d) => d.phaseId === p.id && d.active).length} deliv.</td>
                  <td className={cx(tw.td, '!text-right')}><button type="button" onClick={() => setPhase({ ...p })} style={linkBtn(C.primary)}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        {phase && (() => {
          const contents = method.steps.filter((s) => s.phaseId === phase.id).length + method.deliverables.filter((d) => d.phaseId === phase.id).length;
          const blocked = contents > 0 || (phaseUse[phase.id] || 0) > 0;
          const savePhase = async () => {
            const id = phase.id.trim().toUpperCase();
            if (!CODE_RE.test(id)) { toast.error('Code: 2–16 letters, digits or _'); return; }
            if (phase.isNew && phases.some((p) => p.id === id)) { toast.error(`Code ${id} already exists`); return; }
            const { isNew, ...row } = phase;
            void isNew;
            if (await run(() => methodologyApi.savePhase({ ...row, id, name: row.name.trim(), description: row.description.trim(), gate: row.gate.trim() }), phase.isNew ? 'Phase added' : 'Saved')) setPhase(null);
          };
          const color = phaseColor(phase, phases.findIndex((p) => p.id === phase.id));
          return (
            <FormModal title={phase.isNew ? 'Add phase' : 'Edit phase'} subtitle={phase.isNew ? 'Methodology' : phase.id} onClose={() => setPhase(null)} busy={busy} width={620}
              footer={<>
                {!phase.isNew && <button type="button" disabled={blocked} title={blocked ? 'Move its steps and deliverables first; a phase used by projects cannot be deleted — make it inactive instead' : undefined}
                  onClick={() => setConfirmDelete({ title: 'Delete phase', text: `Delete "${phase.name}"? This cannot be undone.`, run: () => methodologyApi.deletePhase(phase.id) })}
                  style={{ ...linkBtn('#B91C1C'), opacity: blocked ? 0.35 : 1 }}>Delete</button>}
                <span className="ml-auto" />
                <Btn variant="ghost" onClick={() => setPhase(null)} disabled={busy}>Cancel</Btn>
                <Btn onClick={() => void savePhase()} disabled={busy || !phase.name.trim()}>{busy ? 'Saving…' : 'Save'}</Btn>
              </>}>
              <div className="grid grid-cols-[140px_1fr] gap-3">
                <label className={tw.fieldLabel}>Code<input value={phase.id} disabled={!phase.isNew} onChange={(e) => setPhase({ ...phase, id: e.target.value.toUpperCase() })} className={cx(tw.input)} style={{ background: phase.isNew ? C.white : C.bg }} placeholder="e.g. HC" /></label>
                <label className={tw.fieldLabel}>Name<input value={phase.name} onChange={(e) => setPhase({ ...phase, name: e.target.value })} className={tw.input} /></label>
              </div>
              <label className={tw.fieldLabel}>Description<input value={phase.description} onChange={(e) => setPhase({ ...phase, description: e.target.value })} className={tw.input} /></label>
              <div className={tw.fieldLabel}>Icon and colour
                <div className="flex flex-wrap gap-1.5 items-center">
                  {Object.entries(PHASE_ICONS).map(([key, { label, Icon }]) => (
                    <button key={key} type="button" title={label} aria-label={label} aria-pressed={phase.icon === key} onClick={() => setPhase({ ...phase, icon: key })}
                      className="w-9 h-9 rounded-full grid place-items-center cursor-pointer p-0" style={{ border: phase.icon === key ? `2px solid ${color}` : `1px solid ${C.border}`, background: phase.icon === key ? color : C.white, color: phase.icon === key ? '#FFFFFF' : C.text2 }}>
                      <Icon size={17} />
                    </button>
                  ))}
                  <input type="color" aria-label="Colour" value={color} onChange={(e) => setPhase({ ...phase, color: e.target.value })}
                    className="w-11 h-9 border border-line rounded-lg p-0.5 bg-white cursor-pointer" />
                </div>
              </div>
              <label className={tw.fieldLabel}>Gate
                <textarea rows={3} value={phase.gate} onChange={(e) => setPhase({ ...phase, gate: e.target.value })} className={cx(tw.input, '!h-auto !py-2.5 !px-3 !leading-normal')} placeholder="Leave empty for no gate" />
                <span className={tw.hint}>What must be true before a project leaves this phase. Empty = no gate (the phase shows no gate box).</span>
              </label>
              <label className="flex items-center justify-between p-3 border border-line rounded-[10px] text-[13px]">
                <span><strong>Active</strong><br /><span className="text-[11px] text-ink-2">Inactive phases are hidden from projects.</span></span>
                <Switch checked={phase.active} onChange={(v) => setPhase({ ...phase, active: v })} label="Active" />
              </label>
            </FormModal>
          );
        })()}
        {deleteModal}
      </>
    );
  }

  const list = [...method.deliverables].sort((a, b) => phases.findIndex((p) => p.id === a.phaseId) - phases.findIndex((p) => p.id === b.phaseId) || a.sortOrder - b.sortOrder);
  const d = deliverable;
  const stepsOf = (phaseId?: string) => method.steps.filter((s) => s.phaseId === phaseId).sort((a, b) => a.sortOrder - b.sortOrder);
  const saveDeliverable = async () => {
    if (!d) return;
    const id = String(d.id || '').trim().toUpperCase();
    if (!id || !/^[A-Z0-9_]{2,16}$/.test(id)) { toast.error('Code: 2–16 letters, digits or _'); return; }
    if (d.isNew && method.deliverables.some((x) => x.id === id)) { toast.error(`Code ${id} already exists`); return; }
    if (!String(d.name || '').trim()) { toast.error('Enter a name'); return; }
    const url = String(d.templateUrl || '').trim();
    if (url && !/^https?:\/\//i.test(url)) { toast.error('The template link must start with http:// or https://'); return; }
    const sameStep = method.deliverables.filter((x) => x.phaseId === d.phaseId);
    const payload: Partial<MethodDeliverable> & { id: string } = {
      id, phaseId: d.phaseId, stepId: d.stepId || null, name: String(d.name).trim(), shortName: String(d.shortName || '').trim(),
      format: String(d.format || '').trim(), templateUrl: url, requiresSignoff: !!d.requiresSignoff, internalOnly: !!d.internalOnly,
      owner: (d.owner || 'HMC') as Owner, active: d.active ?? true,
      sortOrder: d.sortOrder ?? (Math.max(0, ...sameStep.map((x) => x.sortOrder)) + 10),
    };
    if (await run(() => methodologyApi.saveDeliverable(payload), d.isNew ? 'Deliverable added' : 'Saved')) setDeliverable(null);
  };

  return (
    <>
      <AdminHeader eyebrow={eyebrow} title="Deliverables" description="Documents every project delivers, by phase. Link each one to its standard template so teams always start from the right form."
        actions={<Btn onClick={() => setDeliverable({ isNew: true, phaseId: phases[0]?.id, owner: 'HMC', active: true })}><Plus size={14} className="mr-1.5" />Add deliverable</Btn>} />
      {phases.map((p, pi) => {
        const group = list.filter((y) => y.phaseId === p.id);
        return (
          <section data-card="" key={p.id} className={cx(tw.panel, '!overflow-hidden')} style={{ opacity: p.active ? 1 : 0.6 }}>
            <div className="flex items-center gap-2.5 py-2.5 px-3.5 border-b border-b-line bg-[#F8FAFC]">
              <PhaseIconBadge phase={p} index={pi} size={28} />
              <span className="text-[13px] font-bold text-ink flex-1">{String(pi + 1).padStart(2, '0')} · {p.name}</span>
              <span className="text-[11px] text-ink-3">{group.filter((x) => x.active).length} active</span>
              <button type="button" onClick={() => setDeliverable({ isNew: true, phaseId: p.id, owner: 'HMC', active: true })} style={linkBtn(C.primary)}>+ Add deliverable</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px]" style={{ borderCollapse: 'collapse' }}>
                <tbody>
                  {group.length === 0 && <tr><td className={cx(tw.td, '!text-ink-3')}>No deliverables yet.</td></tr>}
                  {group.map((x, gi) => (
                    <tr key={x.id} style={{ opacity: x.active ? 1 : 0.55 }}>
                      <td className={cx(tw.td, '!w-[70px]')}><MoveButtons index={gi} count={group.length} disabled={busy} onMove={(dir) => move(reorder(group, gi, dir), (r) => methodologyApi.saveDeliverable(r))} /></td>
                      <td className={tw.td}>
                        <div className="font-semibold">{x.name} <span className="text-[11px] text-ink-3 font-normal">{x.id}</span></div>
                        <div className="flex gap-1.5 mt-0.5 flex-wrap items-center">
                          <span className="text-[11px] text-ink-2">{stepName(x.stepId)}</span>
                          {x.requiresSignoff && <Pill bg={C.greenBg} fg="#047857">Sign-off</Pill>}
                          {x.internalOnly && <Pill bg={C.bg2} fg={C.text2}>Internal</Pill>}
                          {x.format && <span className="text-[11px] text-ink-3">· {x.format}</span>}
                        </div>
                      </td>
                      <td className={cx(tw.td, '!w-[90px]')}><Pill bg={OWNER_INFO[x.owner].bg} fg={OWNER_INFO[x.owner].fg}>{x.owner}</Pill></td>
                      <td className={cx(tw.td, '!w-[90px]')}>{x.templateUrl ? <a href={x.templateUrl} target="_blank" rel="noreferrer" className="text-[13px] font-semibold">Template</a> : <span className="text-[#B45309] text-[11px] whitespace-nowrap">No template</span>}</td>
                      <td className={cx(tw.td, '!w-[100px] !text-ink-2 !whitespace-nowrap')}>{usage[x.id] ? `${usage[x.id]} project${usage[x.id] > 1 ? 's' : ''}` : 'Not used'}</td>
                      <td className={cx(tw.td, '!w-[60px]')}><Switch checked={x.active} label={`${x.name} active`} onChange={(v) => void run(() => methodologyApi.saveDeliverable({ id: x.id, active: v }), v ? 'Activated' : 'Deactivated')} /></td>
                      <td className={cx(tw.td, '!w-[60px] !text-right')}><button type="button" onClick={() => setDeliverable({ ...x })} style={linkBtn(C.primary)}>Edit</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
      <div className={tw.hint}>A deliverable used by projects cannot be deleted — make it inactive instead.</div>

      {d && (
        <FormModal title={d.isNew ? 'Add deliverable' : 'Edit deliverable'} subtitle="Methodology" onClose={() => setDeliverable(null)} busy={busy} width={600}
          footer={<>
            {!d.isNew && <button type="button" disabled={!!usage[String(d.id)]} title={usage[String(d.id)] ? 'Used by projects — make it inactive instead' : undefined}
              onClick={() => setDeleting(method.deliverables.find((x) => x.id === d.id) || null)} style={{ ...linkBtn('#B91C1C'), opacity: usage[String(d.id)] ? 0.35 : 1 }}>Delete</button>}
            <span className="ml-auto" />
            <Btn variant="ghost" onClick={() => setDeliverable(null)} disabled={busy}>Cancel</Btn>
            <Btn onClick={() => void saveDeliverable()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn>
          </>}>
          <div className="grid grid-cols-[140px_1fr] gap-3">
            <label className={tw.fieldLabel}>Code<input value={d.id || ''} disabled={!d.isNew} onChange={(e) => setDeliverable({ ...d, id: e.target.value.toUpperCase() })} className={cx(tw.input)} style={{ background: d.isNew ? C.white : C.bg }} placeholder="e.g. CHR" /></label>
            <label className={tw.fieldLabel}>Name<input value={d.name || ''} onChange={(e) => setDeliverable({ ...d, name: e.target.value })} className={tw.input} /></label>
          </div>
          <div className="grid grid-cols-[1fr_1fr] gap-3">
            <label className={tw.fieldLabel}>Phase
              <select value={d.phaseId || ''} onChange={(e) => setDeliverable({ ...d, phaseId: e.target.value, stepId: null })} className={cx(tw.input, '!py-0 !px-2.5')}>
                {phases.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className={tw.fieldLabel}>Step
              <select value={d.stepId || ''} onChange={(e) => setDeliverable({ ...d, stepId: e.target.value || null })} className={cx(tw.input, '!py-0 !px-2.5')}>
                <option value="">—</option>
                {stepsOf(d.phaseId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-[1fr_1fr] gap-3">
            <label className={tw.fieldLabel}>Short name<input value={d.shortName || ''} onChange={(e) => setDeliverable({ ...d, shortName: e.target.value })} className={tw.input} placeholder="Shown in gate lists" /></label>
            <label className={tw.fieldLabel}>Default owner
              <select value={d.owner || 'HMC'} onChange={(e) => setDeliverable({ ...d, owner: e.target.value as Owner })} className={cx(tw.input, '!py-0 !px-2.5')}>
                {(Object.keys(OWNER_INFO) as Owner[]).map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </label>
          </div>
          <label className={tw.fieldLabel}>Format<input value={d.format || ''} onChange={(e) => setDeliverable({ ...d, format: e.target.value })} className={tw.input} placeholder="e.g. Word v1.3" /></label>
          <label className={tw.fieldLabel}>Template link
            <input value={d.templateUrl || ''} onChange={(e) => setDeliverable({ ...d, templateUrl: e.target.value })} className={tw.input} placeholder="https://… (SharePoint, Google Drive, …)" />
            <span className={tw.hint}>The standard template; shown on the Methodology page and in every project's Deliverables.</span>
          </label>
          <div className="flex flex-col gap-2">
            {([['requiresSignoff', 'Needs the customer\'s sign-off', 'Completed at "Signed" instead of "Final".'], ['internalOnly', 'Internal only', 'Hidden from client users.'], ['active', 'Active', 'Inactive deliverables are hidden from projects.']] as const).map(([key, title, desc]) => (
              <label key={key} className="flex items-center justify-between gap-2.5 py-2.5 px-3 border border-line rounded-[10px] text-[13px]">
                <span><strong>{title}</strong><br /><span className="text-[11px] text-ink-2">{desc}</span></span>
                <Switch checked={key === 'active' ? d.active ?? true : !!d[key]} onChange={(v) => setDeliverable({ ...d, [key]: v })} label={title} />
              </label>
            ))}
          </div>
        </FormModal>
      )}

      {deleting && (
        <Modal title="Delete deliverable" onClose={() => !busy && setDeleting(null)} width={420} closeOnBackdrop={false}>
          <p className="text-[13px] text-ink-2 mt-0 mx-0 mb-5">Delete "{deleting.name}"? This cannot be undone.</p>
          <div className="flex gap-2.5 justify-end">
            <Btn variant="ghost" onClick={() => setDeleting(null)} disabled={busy}>Cancel</Btn>
            <Btn variant="danger" disabled={busy} onClick={() => void run(() => methodologyApi.deleteDeliverable(deleting.id), 'Deleted').then((ok) => { if (ok) { setDeleting(null); setDeliverable(null); } })}>{busy ? 'Deleting…' : 'Delete'}</Btn>
          </div>
        </Modal>
      )}
    </>
  );
}
