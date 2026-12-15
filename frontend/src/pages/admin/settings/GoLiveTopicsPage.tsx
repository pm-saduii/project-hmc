import { cx } from '../../../utils/cx';
import React from 'react';
import toast from 'react-hot-toast';
import { Plus } from 'lucide-react';
import { Btn, C } from '../../../components/Common';
import { AdminHeader, FormModal, tw } from '../../../components/Admin/AdminUi';
import { useStore } from '../../../store';
import { SECTIONS, goLiveApi, type GoLiveSection, type GoLiveTopic } from '../../../services/goLive';
import { linkBtn } from './LookupListPage';

type Draft = Partial<GoLiveTopic> & { section: GoLiveSection; title: string };

/** Settings › Checklists › Go-live Checklist: the standard topics a project copies (by section; module / service = only when bought). */
export default function GoLiveTopicsPage({ eyebrow, description }: { eyebrow: string; description: string }) {
  const masterCodes = useStore((s) => s.masterCodes);
  const [topics, setTopics] = React.useState<GoLiveTopic[] | null>(null);
  const [editing, setEditing] = React.useState<Draft | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(async () => {
    try { setTopics(await goLiveApi.topics()); } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not load'); setTopics([]); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  const scopes = (section: GoLiveSection) => {
    const type = section === 'module' ? 'work_system' : section === 'service' ? 'purchased_service' : null;
    const list = masterCodes.filter((c) => (type ? c.codeType === type : c.codeType === 'work_system' || c.codeType === 'purchased_service') && c.active)
      .sort((a, b) => a.sortOrder - b.sortOrder).map((c) => ({ value: c.codeValue, label: c.label }));
    return list;
  };
  const scopeLabel = (code: string) => masterCodes.find((c) => (c.codeType === 'work_system' || c.codeType === 'purchased_service') && c.codeValue === code)?.label || code;

  const save = async () => {
    if (!editing?.title.trim()) { toast.error('Enter what to check'); return; }
    setBusy(true);
    try {
      await goLiveApi.saveTopic({ ...editing, title: editing.title.trim(), howToCheck: (editing.howToCheck || '').trim(), scope: editing.scope || '',
        sortOrder: editing.sortOrder ?? ((topics || []).filter((t) => t.section === editing.section).reduce((m, t) => Math.max(m, t.sortOrder), 0) + 10) });
      toast.success('Saved'); setEditing(null); await load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); } finally { setBusy(false); }
  };
  const remove = async (t: GoLiveTopic) => {
    if (!window.confirm(`Delete "${t.title}"? Projects keep the copies they already have.`)) return;
    try { await goLiveApi.removeTopic(t.id); toast.success('Deleted'); await load(); } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not delete'); }
  };

  return (
    <>
      <AdminHeader eyebrow={eyebrow} title="Go-live Checklist" description={description}
        actions={<Btn onClick={() => setEditing({ section: 'readiness', title: '', scope: '', howToCheck: '', needsCustomer: false, active: true })}><Plus size={14} className="mr-1" />Add topic</Btn>} />
      {!topics ? <div className="text-[13px] text-ink-2">Loading…</div> : SECTIONS.map((s) => {
        const list = topics.filter((t) => t.section === s.key).sort((a, b) => a.scope.localeCompare(b.scope) || a.sortOrder - b.sortOrder);
        return (
          <section data-card="" key={s.key} className={cx(tw.panel, '!overflow-hidden')}>
            <div className="flex items-center gap-2.5 py-2.5 px-3.5 border-b border-b-line bg-[#F8FAFC]">
              <span className="text-[14px] font-bold text-ink flex-1">{s.label} <span className="text-[11px] font-normal text-ink-3">· {s.hint}</span></span>
              <span className="text-[11px] text-ink-3">{list.filter((t) => t.active).length} active</span>
              <button type="button" onClick={() => setEditing({ section: s.key, title: '', scope: '', howToCheck: '', needsCustomer: false, active: true })} style={linkBtn(C.primary)}>+ Add</button>
            </div>
            {list.length === 0 && <div className="p-3.5 text-[13px] text-ink-3">No topics.</div>}
            {list.map((t) => (
              <div key={t.id} className="flex items-center gap-2.5 py-2 px-3.5 border-t border-t-page-2" style={{ opacity: t.active ? 1 : 0.5 }}>
                <span className="w-[110px] shrink-0 text-[11px] font-bold" style={{ color: t.scope ? C.primary : C.text3 }}>{t.scope ? scopeLabel(t.scope) : 'Every project'}</span>
                <span className="flex-1 min-w-0">
                  <span className="text-[13px] text-ink">{t.title}{!t.active && ' (inactive)'}</span>
                  {t.howToCheck && <span className="block text-[11px] text-ink-3">{t.howToCheck}</span>}
                </span>
                {t.needsCustomer && <span className="text-[11px] font-semibold text-[#047857] whitespace-nowrap">Customer confirms</span>}
                <button type="button" onClick={() => setEditing({ ...t })} style={linkBtn(C.primary)}>Edit</button>
                <button type="button" onClick={() => void remove(t)} style={linkBtn(C.red)}>Delete</button>
              </div>
            ))}
          </section>
        );
      })}

      {editing && (
        <FormModal title={editing.id ? 'Edit topic' : 'Add topic'} onClose={() => setEditing(null)} busy={busy}
          footer={<><span className="ml-auto" /><Btn variant="ghost" onClick={() => setEditing(null)} disabled={busy}>Cancel</Btn><Btn onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn></>}>
          <div className="grid grid-cols-[1fr_1fr] gap-3">
            <label className={tw.fieldLabel}>Section
              <select value={editing.section} onChange={(e) => setEditing({ ...editing, section: e.target.value as GoLiveSection, scope: '' })} className={tw.input}>
                {SECTIONS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select></label>
            <label className={tw.fieldLabel}>Applies to
              <select value={editing.scope || ''} onChange={(e) => setEditing({ ...editing, scope: e.target.value })} className={tw.input}>
                <option value="">Every project</option>
                {scopes(editing.section).map((o) => <option key={o.value} value={o.value}>Only when bought: {o.label}</option>)}
              </select></label>
          </div>
          <label className={tw.fieldLabel}>What to check<input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} className={tw.input} autoFocus /></label>
          <label className={tw.fieldLabel}>How to check<input value={editing.howToCheck || ''} onChange={(e) => setEditing({ ...editing, howToCheck: e.target.value })} className={tw.input} />
            <span className={tw.hint}>Shown under the topic in the project.</span></label>
          <label className="flex gap-2 items-center text-[13px]">
            <input type="checkbox" checked={!!editing.needsCustomer} onChange={(e) => setEditing({ ...editing, needsCustomer: e.target.checked })} className="accent-brand" />
            The customer confirms this check (name and date)
          </label>
          <label className="flex gap-2 items-center text-[13px]">
            <input type="checkbox" checked={editing.active !== false} onChange={(e) => setEditing({ ...editing, active: e.target.checked })} className="accent-brand" />
            Active (new projects get it)
          </label>
        </FormModal>
      )}
    </>
  );
}
