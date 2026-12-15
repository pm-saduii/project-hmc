import { tasks as tasksData } from '../../queries/projectData';
import { tw } from '../Admin/AdminUi';
import React from 'react';
import toast from 'react-hot-toast';
import { Building2, FolderPlus, ListTree, ShoppingBag, Sparkles } from 'lucide-react';
import { Btn, C, Modal } from '../Common';
import { useProjectMutations } from '../../queries/projects';
import { useAuth } from '../../contexts/AuthContext';
import { taskTemplateApi } from '../../services/api';
import { supabase } from '../../services/supabase';
import { imageFileToPng } from '../../utils/imagePng';
import PurchaseFields from './PurchaseFields';
import type { Project, ProjectPurchase, TaskTemplate } from '../../types';
import { useMasterCodes, useTeams } from '../../queries';

const F = 'Poppins, sans-serif';
const label: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: C.text2, textTransform: 'uppercase', letterSpacing: '0.05em' };
const input: React.CSSProperties = { height: 36, border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '0 10px', fontFamily: F, fontSize: 13, color: C.text, background: C.white, outline: 'none', width: '100%', boxSizing: 'border-box' };
const section: React.CSSProperties = { border: `1px solid ${C.border}`, borderRadius: 12, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0, background: C.white };

function Field({ title, required, children }: { title: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 min-w-0">
      <span style={label}>{title}{required && <span className="text-red-500 ml-0.5">*</span>}</span>
      {children}
    </label>
  );
}
function Head({ icon, title, sub }: { icon: React.ReactNode; title: string; sub?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span aria-hidden="true" className="w-[30px] h-[30px] rounded-lg grid place-items-center bg-brand-light text-brand shrink-0">{icon}</span>
      <span className="flex flex-col">
        <span className="text-[14px] font-bold text-ink">{title}</span>
        {sub && <span className="text-[11px] text-ink-3">{sub}</span>}
      </span>
    </div>
  );
}

/**
 * New Project: project and customer details, what the customer bought, and the task plan —
 * tasks always come from a task template (copying another project's tasks is not offered).
 */
export default function NewProjectModal({ onClose, onCreated }: { onClose: () => void; onCreated?: (p: Project) => void }) {
  const { createProject } = useProjectMutations();
  const masterCodes = useMasterCodes();
  const { profile } = useAuth();
  const isSuper = profile?.role === 'admin';
  const statusOptions = masterCodes.filter((c) => c.codeType === 'project_status' && c.active).sort((a, b) => a.sortOrder - b.sortOrder);

  const teams = useTeams().data ?? null;
  const [templates, setTemplates] = React.useState<(TaskTemplate & { items: number; md: number })[]>([]);
  React.useEffect(() => {
    void (async () => {
      const [list, items] = await Promise.all([
        taskTemplateApi.getAll().then((r) => r.data).catch(() => [] as TaskTemplate[]),
        supabase.from('task_template_items').select('template_id,level,effort_manday'),
      ]);
      const rows = (items.data || []) as { template_id: string; level: number; effort_manday: number }[];
      setTemplates(list.map((t) => ({
        ...t,
        items: rows.filter((r) => r.template_id === t.id).length,
        md: rows.filter((r) => r.template_id === t.id && Number(r.level) === 0).reduce((a, r) => a + Number(r.effort_manday || 0), 0),
      })));
    })();
  }, []);

  const [form, setForm] = React.useState({
    name: '', code: '', client: '', customerAbbreviation: '', customerId: '',
    status: statusOptions[0]?.codeValue || 'Planning', startDate: '', endDate: '',
    teamId: profile?.role === 'team_lead' ? profile.leadTeamId || '' : '', subTeamId: '',
    softwareVersion: 'Workplaze' as Project['softwareVersion'],
    projectType: '',
  });
  const up = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const [purchase, setPurchase] = React.useState<ProjectPurchase>({ modules: [], services: ['Implementation'], companies: null, employees: null, users: null, notes: '' });
  const [logo, setLogo] = React.useState('');
  const [templateId, setTemplateId] = React.useState<string>('');
  const [templateTouched, setTemplateTouched] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  // Suggested template: "with Customization" when customization or interfaces were bought, else the standard one.
  const custom = (purchase.services || []).some((s) => s === 'Customization' || s === 'Integration');
  const suggested = React.useMemo(() => {
    const byName = (re: RegExp) => templates.find((t) => re.test(t.name));
    return (custom ? byName(/custom/i) : byName(/standard/i)) || templates[0];
  }, [templates, custom]);
  React.useEffect(() => { if (!templateTouched && suggested) setTemplateId(suggested.id); }, [suggested, templateTouched]);

  const subTeams = (teams?.subTeams || []).filter((s) => s.teamId === form.teamId && s.isActive);
  React.useEffect(() => { if (form.teamId && !subTeams.some((s) => s.id === form.subTeamId)) up('subTeamId', subTeams[0]?.id || ''); }, [form.teamId, teams]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickLogo = async (file?: File) => {
    if (!file) return;
    if (!/^image\/(png|jpe?g|svg\+xml|webp|gif)$/.test(file.type)) { toast.error('Choose a PNG, JPG, SVG or WebP image'); return; }
    try { setLogo(await imageFileToPng(file, 600, 240)); } catch { toast.error('That image could not be read'); }
  };

  const create = async () => {
    if (!form.name.trim()) { toast.error('Enter the project name'); return; }
    if (!form.client.trim()) { toast.error('Enter the customer'); return; }
    if (!form.projectType) { toast.error('Pick the type of project'); return; }
    if (!form.teamId || !form.subTeamId) { toast.error('Pick the team and sub-team'); return; }
    if (!(purchase.modules || []).length) { toast.error('Pick at least one module the customer bought'); return; }
    if (!templateId) { toast.error('Pick a task template'); return; }
    setSaving(true);
    try {
      const created = await createProject({
        ...form, logo: logo || '', purchase, templateId, color: '#0C4C7D', description: '',
      } as Partial<Project>);
      const tpl = templates.find((t) => t.id === templateId);
      try {
        await taskTemplateApi.applyToProject(templateId, created.id);
        await tasksData.refresh(created.id);
        toast.success(`Project created with the "${tpl?.name || 'template'}" plan`);
      } catch (e) {
        toast.error(`Project created, but the tasks could not be added: ${e instanceof Error ? e.message : 'error'}. Use Replace tasks in the project.`);
      }
      onCreated?.(created);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not create the project');
    } finally { setSaving(false); }
  };

  return (
    <Modal title="New Project" onClose={saving ? () => undefined : onClose} width={1080} closeOnBackdrop={false}>
      <div className="grid grid-cols-[repeat(auto-fit,_minmax(400px,_1fr))] gap-4 items-start font-sans">
        {/* Left: project + customer */}
        <div className="flex flex-col gap-4 min-w-0">
          <div style={section}>
            <Head icon={<FolderPlus size={16} />} title="Project" />
            <Field title="Project name" required><input autoFocus value={form.name} onChange={(e) => up('name', e.target.value)} className={tw.input} placeholder="e.g. Workplaze for SGS" /></Field>
            <div className="grid grid-cols-[1fr_1fr] gap-2.5">
              <Field title="Project code"><input value={form.code} onChange={(e) => up('code', e.target.value)} className={tw.input} placeholder="e.g. HPO26023-201" /></Field>
              <Field title="Status">
                <select value={form.status} onChange={(e) => up('status', e.target.value)} className={tw.input}>
                  {(statusOptions.length ? statusOptions.map((c) => ({ v: c.codeValue, l: c.label })) : [{ v: 'Planning', l: 'Planning' }]).map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-[1fr_1fr] gap-2.5">
              <Field title="Team" required>
                <select value={form.teamId} disabled={!isSuper} onChange={(e) => up('teamId', e.target.value)} className={tw.input}>
                  <option value="">Select…</option>
                  {(teams?.teams || []).filter((t) => isSuper || t.id === form.teamId).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </Field>
              <Field title="Sub-team" required>
                <select value={form.subTeamId} onChange={(e) => up('subTeamId', e.target.value)} className={tw.input}>
                  <option value="">Select…</option>
                  {subTeams.map((s) => <option key={s.id} value={s.id}>{s.code}</option>)}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-[1fr_1fr] gap-2.5">
              <Field title="Start date"><input type="date" value={form.startDate} onChange={(e) => up('startDate', e.target.value)} className={tw.input} /></Field>
              <Field title="Go-live date"><input type="date" value={form.endDate} onChange={(e) => up('endDate', e.target.value)} className={tw.input} /></Field>
            </div>
          </div>

          <div style={section}>
            <Head icon={<Building2 size={16} />} title="Customer" />
            <Field title="Customer name" required><input value={form.client} onChange={(e) => up('client', e.target.value)} className={tw.input} placeholder="e.g. SGS (THAILAND) LIMITED" /></Field>
            <div className="grid grid-cols-[1fr_1fr] gap-2.5">
              <Field title="Abbreviation"><input value={form.customerAbbreviation} onChange={(e) => up('customerAbbreviation', e.target.value)} className={tw.input} placeholder="e.g. SGS" /></Field>
              <Field title="Customer ID"><input value={form.customerId} onChange={(e) => up('customerId', e.target.value)} className={tw.input} /></Field>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-[140px] h-[52px] border border-line-strong border-dashed rounded-lg grid place-items-center bg-[#fff] overflow-hidden shrink-0">
                {logo ? <img src={logo} alt="Customer logo" className="max-w-[130px] max-h-[46px]" style={{ objectFit: 'contain' }} /> : <span className="text-[11px] text-ink-3">No logo</span>}
              </div>
              <span className="relative text-[13px] font-semibold text-brand cursor-pointer">
                {logo ? 'Change logo' : 'Upload logo'}
                <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif" className="absolute inset-0 opacity-[0] cursor-pointer"
                  onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
              </span>
              {logo && <button type="button" onClick={() => setLogo('')} className="border-0 bg-transparent text-red-500 text-[13px] cursor-pointer">Remove</button>}
            </div>
          </div>
        </div>

        {/* Right: what they bought + task plan */}
        <div className="flex flex-col gap-4 min-w-0">
          <div style={section}>
            <Head icon={<ShoppingBag size={16} />} title="What the customer bought" sub="Modules and services in the contract" />
            <PurchaseFields software={form.softwareVersion} onSoftware={(v) => up('softwareVersion', v)} projectType={form.projectType} onProjectType={(v) => up('projectType', v)} value={purchase} onChange={setPurchase} />
          </div>

          <div style={section}>
            <Head icon={<ListTree size={16} />} title="Task plan" sub="Tasks come from a task template (no dates; plan them in Tasks)" />
            <div role="radiogroup" aria-label="Task template" className="flex flex-col gap-2">
              {templates.length === 0 && <span className="text-[12px] text-ink-3">No task template yet (Settings › Templates).</span>}
              {templates.map((t) => {
                const on = templateId === t.id;
                return (
                  <button key={t.id} type="button" role="radio" aria-checked={on} onClick={() => { setTemplateId(t.id); setTemplateTouched(true); }}
                    className="flex items-center gap-2.5 text-left py-2.5 px-3 rounded-[10px] cursor-pointer font-sans" style={{ border: on ? `2px solid ${C.primary}` : `1px solid ${C.border}`, background: on ? C.primaryBg : C.white }}>
                    <span aria-hidden="true" className="w-4 h-4 rounded-full grid place-items-center shrink-0" style={{ border: `2px solid ${on ? C.primary : C.border2}` }}>
                      {on && <span className="w-2 h-2 rounded-full bg-brand" />}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="text-[13px] font-bold text-ink">{t.name}</span>
                      <span className="block text-[11px] text-ink-2">{t.items} tasks · {t.md.toLocaleString('en-US', { maximumFractionDigits: 1 })} man-days</span>
                    </span>
                    {suggested?.id === t.id && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#047857] bg-[#D1FAE5] py-0.5 px-2 rounded-full whitespace-nowrap">
                        <Sparkles size={11} />Suggested
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] text-ink-3">{custom ? 'Customization or integration was bought, so the plan with customization is suggested.' : 'Standard implementation suggested from what was bought.'}</span>
          </div>
        </div>
      </div>

      <div className="flex gap-2.5 justify-end mt-4">
        <Btn variant="ghost" onClick={onClose} disabled={saving}>Cancel</Btn>
        <Btn onClick={() => void create()} disabled={saving}>{saving ? 'Creating…' : 'Create project'}</Btn>
      </div>
    </Modal>
  );
}
