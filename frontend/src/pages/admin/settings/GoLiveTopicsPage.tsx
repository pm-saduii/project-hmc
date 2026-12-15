import React from 'react';
import toast from 'react-hot-toast';
import { Plus } from 'lucide-react';
import { Btn, C } from '../../../components/Common';
import { AdminHeader, FormModal, fieldLabel, hint, input, panel } from '../../../components/Admin/AdminUi';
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
        actions={<Btn onClick={() => setEditing({ section: 'readiness', title: '', scope: '', howToCheck: '', needsCustomer: false, active: true })}><Plus size={14} style={{ marginRight: 4 }} />Add topic</Btn>} />
      {!topics ? <div style={{ fontSize: 13, color: C.text2 }}>Loading…</div> : SECTIONS.map((s) => {
        const list = topics.filter((t) => t.section === s.key).sort((a, b) => a.scope.localeCompare(b.scope) || a.sortOrder - b.sortOrder);
        return (
          <section data-card="" key={s.key} style={{ ...panel, overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: `1px solid ${C.border}`, background: '#F8FAFC' }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: C.text, flex: 1 }}>{s.label} <span style={{ fontSize: 11, fontWeight: 400, color: C.text3 }}>· {s.hint}</span></span>
              <span style={{ fontSize: 11, color: C.text3 }}>{list.filter((t) => t.active).length} active</span>
              <button type="button" onClick={() => setEditing({ section: s.key, title: '', scope: '', howToCheck: '', needsCustomer: false, active: true })} style={linkBtn(C.primary)}>+ Add</button>
            </div>
            {list.length === 0 && <div style={{ padding: 14, fontSize: 13, color: C.text3 }}>No topics.</div>}
            {list.map((t) => (
              <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', borderTop: `1px solid ${C.bg2}`, opacity: t.active ? 1 : 0.5 }}>
                <span style={{ width: 110, flexShrink: 0, fontSize: 11, fontWeight: 700, color: t.scope ? C.primary : C.text3 }}>{t.scope ? scopeLabel(t.scope) : 'Every project'}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: 13, color: C.text }}>{t.title}{!t.active && ' (inactive)'}</span>
                  {t.howToCheck && <span style={{ display: 'block', fontSize: 11, color: C.text3 }}>{t.howToCheck}</span>}
                </span>
                {t.needsCustomer && <span style={{ fontSize: 11, fontWeight: 600, color: '#047857', whiteSpace: 'nowrap' }}>Customer confirms</span>}
                <button type="button" onClick={() => setEditing({ ...t })} style={linkBtn(C.primary)}>Edit</button>
                <button type="button" onClick={() => void remove(t)} style={linkBtn(C.red)}>Delete</button>
              </div>
            ))}
          </section>
        );
      })}

      {editing && (
        <FormModal title={editing.id ? 'Edit topic' : 'Add topic'} onClose={() => setEditing(null)} busy={busy}
          footer={<><span style={{ marginLeft: 'auto' }} /><Btn variant="ghost" onClick={() => setEditing(null)} disabled={busy}>Cancel</Btn><Btn onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn></>}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label style={fieldLabel}>Section
              <select value={editing.section} onChange={(e) => setEditing({ ...editing, section: e.target.value as GoLiveSection, scope: '' })} style={input}>
                {SECTIONS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select></label>
            <label style={fieldLabel}>Applies to
              <select value={editing.scope || ''} onChange={(e) => setEditing({ ...editing, scope: e.target.value })} style={input}>
                <option value="">Every project</option>
                {scopes(editing.section).map((o) => <option key={o.value} value={o.value}>Only when bought: {o.label}</option>)}
              </select></label>
          </div>
          <label style={fieldLabel}>What to check<input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} style={input} autoFocus /></label>
          <label style={fieldLabel}>How to check<input value={editing.howToCheck || ''} onChange={(e) => setEditing({ ...editing, howToCheck: e.target.value })} style={input} />
            <span style={hint}>Shown under the topic in the project.</span></label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <input type="checkbox" checked={!!editing.needsCustomer} onChange={(e) => setEditing({ ...editing, needsCustomer: e.target.checked })} style={{ accentColor: C.primary }} />
            The customer confirms this check (name and date)
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <input type="checkbox" checked={editing.active !== false} onChange={(e) => setEditing({ ...editing, active: e.target.checked })} style={{ accentColor: C.primary }} />
            Active (new projects get it)
          </label>
        </FormModal>
      )}
    </>
  );
}
