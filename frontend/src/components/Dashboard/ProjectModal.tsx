import { tasks as tasksData } from '../../queries/projectData';
import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { useProjectMutations, useProjects } from '../../queries/projects';
import { taskApi } from '../../services/api';
import { supabase } from '../../services/supabase';
import { Modal, FormRow, Input, Select, Textarea, Btn } from '../Common';
import type { Project, ProjectPurchase } from '../../types';
import { imageFileToPng } from '../../utils/imagePng';
import PurchaseFields from './PurchaseFields';
import { useAuth } from '../../contexts/AuthContext';
import { useMasterCodes, useTeams } from '../../queries';

const COLORS = ['#0C4C7D','#0EA5E9','#10B981','#F59E0B','#EC4899','#EF4444','#8B5CF6','#F97316'];

interface Props { project?: Project; onClose: () => void; /** Render as the Project Info › Settings page instead of a popup. */ inline?: boolean; }

interface ProjectForm {
  name: string;
  code: string;
  client: string;
  customerAbbreviation: string;
  customerId: string;
  status: string;
  startDate: string;
  endDate: string;
  description: string;
  color: string;
  emailNotificationEnabled: boolean;
  emailNotificationMode: string;
  emailNotificationRecipients: string;
  emailNotificationTime: string;
  teamId: string;
  subTeamId: string;
}

function normalizeDescription(raw: string): string {
  if (!raw?.startsWith('__PM_META__:')) return raw || '';
  try {
    const parsed = JSON.parse(raw.replace('__PM_META__:', '')) as { notes?: string };
    return parsed.notes || '';
  } catch {
    return '';
  }
}

export default function ProjectModal({ project, onClose, inline = false }: Props) {
  const projects = useProjects();
  const { createProject, updateProject } = useProjectMutations();
  const masterCodes = useMasterCodes();
  const [saving, setSaving] = useState(false);
  const [copyFromProjectId, setCopyFromProjectId] = useState('');
  const [copyScope, setCopyScope] = useState<'all' | 'main'>('all');
  const [testing, setTesting] = useState(false);
  const { profile } = useAuth();
  const isSuper = profile?.role === 'admin';
  const teams = useTeams().data ?? null;

  const statusOptions = masterCodes
    .filter((code) => code.codeType === 'project_status' && code.active)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((code) => ({ value: code.codeValue, label: code.label }));

  const [form, setForm] = useState({
    name:                        project?.name                        ?? '',
    code:                        project?.code                        ?? '',
    client:                      project?.client                      ?? '',
    customerAbbreviation:        project?.customerAbbreviation        ?? '',
    customerId:                  project?.customerId                  ?? '',
    status:                      project?.status ?? statusOptions[0]?.value ?? 'Planning',
    startDate:                   project?.startDate                   ?? '',
    endDate:                     project?.endDate                     ?? '',
    description:                 normalizeDescription(project?.description ?? ''),
    color:                       project?.color                       ?? '#0C4C7D',
    emailNotificationEnabled:    project?.emailNotificationEnabled    ?? false,
    emailNotificationMode:       project?.emailNotificationMode       ?? 'task',
    emailNotificationRecipients: project?.emailNotificationRecipients ?? '',
    emailNotificationTime:       project?.emailNotificationTime       ?? '08:00',
    // A Team Lead creates projects in their own team; only a Super Admin moves a project to another team.
    teamId:                      project?.teamId ?? (profile?.role === 'team_lead' ? profile.leadTeamId ?? '' : ''),
    subTeamId:                   project?.subTeamId                   ?? '',
  });

  const fallbackStatusOptions = [
    { value: 'Planning', label: 'Planning' },
    { value: 'Req & Design', label: 'Req & Design' },
    { value: 'Setup', label: 'Setup' },
    { value: 'Testing', label: 'Testing' },
    { value: 'Go Live', label: 'Go Live' },
    { value: 'Hyper Care', label: 'Hyper Care' },
  ];

  const statusDropdownOptions = (() => {
    const baseOptions = statusOptions.length > 0 ? statusOptions : fallbackStatusOptions;
    if (form.status && !baseOptions.some((option) => option.value === form.status)) {
      return [{ value: form.status, label: form.status }, ...baseOptions];
    }
    return baseOptions;
  })();

  // Customer logo: kept apart from the form so saving works before the logo column exists.
  const [logo, setLogo] = useState<string>(project?.logo || '');
  // What the customer bought (kept apart from the form: saved only when it changed)
  const [purchase, setPurchase] = useState<ProjectPurchase>(project?.purchase || {});
  const [softwareVersion, setSoftwareVersion] = useState<Project['softwareVersion']>(project?.softwareVersion || 'Workplaze');
  const [projectType, setProjectType] = useState<string>(project?.projectType || '');
  const purchaseChanged = JSON.stringify(purchase) !== JSON.stringify(project?.purchase || {}) || softwareVersion !== (project?.softwareVersion || 'Workplaze')
    || projectType !== (project?.projectType || '');
  const logoChanged = logo !== (project?.logo || '');
  const pickLogo = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpe?g|svg\+xml|webp|gif)$/.test(file.type)) { toast.error('Choose a PNG, JPG, SVG or WebP image'); return; }
    try { setLogo(await imageFileToPng(file, 600, 240)); } catch { toast.error('That image could not be read'); }
  };

  const up = <K extends keyof ProjectForm>(key: K, value: ProjectForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    if (!form.name.trim()) { toast.error('Project name is required'); return; }
    if (!form.teamId) { toast.error('Pick the team'); return; }
    if (!form.subTeamId) { toast.error('Pick the sub-team'); return; }
    setSaving(true);
    try {
      if (project) { await updateProject(project.id, { ...form, ...(logoChanged ? { logo } : {}), ...(purchaseChanged ? { purchase, softwareVersion, projectType } : {}) }); toast.success('Project updated'); }
      else {
        const created = await createProject(logo ? { ...form, logo } : form);
        if (copyFromProjectId) {
          const copied = await taskApi.copyFromProject(copyFromProjectId, created.id, copyScope);
          await tasksData.refresh(created.id);
          if (copied.data.length) {
            toast.success(copyScope === 'main' ? `Project created with ${copied.data.length} main tasks` : `Project created with ${copied.data.length} tasks`);
          } else {
            toast('Project created, but the selected source has no tasks to copy');
          }
        } else {
          toast.success('Project created');
        }
      }
      onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to save project';
      toast.error(msg || 'Failed to save project');
    }
    setSaving(false);
  };

  const handleTestSend = async () => {
    if (!project?.id) return;
    setTesting(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      const res = await fetch('/api/send-task-reminders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ projectId: project.id, test: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Test send failed');
      const result = data?.results?.[0];
      if (result?.error) {
        toast.error(`Test send failed: ${result.error}`);
      } else {
        toast.success('Test email sent successfully');
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Test send failed';
      toast.error(msg);
    }
    setTesting(false);
  };

  return (
    <Modal title={inline ? 'Project Settings' : project ? 'Edit Project' : 'New Project'} onClose={onClose} width={960} inline={inline}>
      <FormRow label="Project Name" required>
        <Input autoFocus value={form.name} onChange={v => up('name', v)} placeholder="e.g. E-Commerce Platform" />
      </FormRow>
      <div className="grid grid-cols-[1fr_1fr_1fr] gap-3">
        <FormRow label="Project Code">
          <Input value={form.code} onChange={v => up('code', v)} placeholder="e.g. ECP-2024" />
        </FormRow>
        <FormRow label="Status">
          <Select value={form.status} onChange={v => up('status', v)} options={statusDropdownOptions} />
        </FormRow>
        <FormRow label="Client">
          <Input value={form.client} onChange={v => up('client', v)} placeholder="Client company name" />
        </FormRow>
      </div>
      <div className="grid grid-cols-[1fr_1fr_1fr] gap-3">
        <FormRow label="Customer Abbreviation">
          <Input value={form.customerAbbreviation} onChange={v => up('customerAbbreviation', v)} placeholder="e.g. PCHI" />
        </FormRow>
        <FormRow label="Customer ID">
          <Input value={form.customerId} onChange={v => up('customerId', v)} placeholder="Customer ID" />
        </FormRow>
        <div className="grid grid-cols-[1fr_1fr] gap-2">
          <FormRow label="Team" required>
            <Select value={form.teamId} disabled={!isSuper && !!project}
              onChange={v => setForm((prev) => ({ ...prev, teamId: v, subTeamId: (teams?.subTeams || []).find((x) => x.teamId === v && x.isActive)?.id || '' }))}
              options={[{ value: '', label: 'Select…' }, ...(teams?.teams || [])
                .filter((t) => isSuper || t.id === form.teamId || t.id === profile?.leadTeamId)
                .map((t) => ({ value: t.id, label: t.name }))]} />
          </FormRow>
          <FormRow label="Sub-team" required>
            <Select value={form.subTeamId} onChange={v => up('subTeamId', v)}
              options={[{ value: '', label: 'Select…' }, ...(teams?.subTeams || []).filter((x) => x.teamId === form.teamId)
                .map((x) => ({ value: x.id, label: x.code }))]} />
          </FormRow>
        </div>
      </div>
      <div className="grid grid-cols-[1fr_1fr_1fr] gap-3">
        <FormRow label="Start Date"><Input type="date" value={form.startDate} onChange={v => up('startDate', v)} /></FormRow>
        <FormRow label="End Date"><Input type="date" value={form.endDate} onChange={v => up('endDate', v)} /></FormRow>
        <FormRow label="Color">
          <div className="flex gap-2 flex-wrap">
            {COLORS.map(c => (
              <div key={c} onClick={() => up('color', c)}
                className="w-[26px] h-[26px] rounded-full cursor-pointer" style={{ background: c, border: form.color === c ? '3px solid #0F172A' : '3px solid transparent', transition: 'all 0.15s' }} />
            ))}
          </div>
        </FormRow>
      </div>
      <FormRow label="Customer logo">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="w-[160px] h-16 border border-line-strong border-dashed rounded-lg grid place-items-center bg-[#FFFFFF] overflow-hidden">
            {logo ? <img src={logo} alt="Customer logo" className="max-w-[150px] max-h-14" style={{ objectFit: 'contain' }} /> : <span className="text-[11px] text-ink-3">No logo</span>}
          </div>
          <label className="inline-flex items-center h-[34px] py-0 px-3 rounded-lg border border-line text-[13px] font-semibold text-brand cursor-pointer bg-white">
            {logo ? 'Change' : 'Upload'}
            <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif" className="hidden" onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {logo && <button type="button" onClick={() => setLogo('')} className="border-0 bg-transparent text-red-500 text-[13px] font-semibold cursor-pointer">Remove</button>}
          <span className="text-[11px] text-ink-3">Shown on reports such as Budget Control. Resized automatically.</span>
        </div>
      </FormRow>
      <FormRow label="Description">
        <Textarea value={form.description} onChange={v => up('description', v)} rows={2} placeholder="Brief project description…" />
      </FormRow>
      <section className="border border-line rounded-xl py-3.5 px-4 mt-1 mx-0 mb-4">
        <div className="text-[14px] font-bold text-ink mb-2.5">What the customer bought</div>
        <PurchaseFields software={softwareVersion} onSoftware={setSoftwareVersion} projectType={projectType} onProjectType={setProjectType} value={purchase} onChange={setPurchase} />
      </section>
      <div className="grid grid-cols-[1fr_1fr_1fr] gap-3">
        <FormRow label="Enable Email Reminder">
          <div className="flex items-center gap-2.5">
            <input
              type="checkbox"
              checked={form.emailNotificationEnabled}
              onChange={(e) => up('emailNotificationEnabled', e.target.checked)}
            />
            <span className="text-[13px] text-[#334155]">Send daily reminder emails</span>
          </div>
        </FormRow>
        <FormRow label="Reminder Mode">
          <Select value={form.emailNotificationMode} onChange={v => up('emailNotificationMode', v)}
            options={[
              { value: 'task', label: 'Use task assignees and fallback recipients' },
              { value: 'custom', label: 'Send only to custom recipients' },
            ]} />
        </FormRow>
        <FormRow label="Reminder Time">
          <Input type="time" value={form.emailNotificationTime} onChange={v => up('emailNotificationTime', v)} />
        </FormRow>
      </div>
      <FormRow label="Custom Recipients">
        <Input
          value={form.emailNotificationRecipients}
          onChange={v => up('emailNotificationRecipients', v)}
          placeholder="somchai@domain.com, apichart@domain.com"
        />
      </FormRow>
      <div className="text-[13px] text-[#475569] mb-2.5">
        If task assignee email is not available, fallback recipients from Custom Recipients will be used.
      </div>
      <div className="flex gap-2.5 justify-end mt-2 flex-wrap">
        {project && (
          <Btn variant="outline" onClick={handleTestSend} disabled={testing}>
            {testing ? 'Sending test…' : 'Send Test Email'}
          </Btn>
        )}
        {!inline && <Btn variant="ghost" onClick={onClose}>Cancel</Btn>}
        <Btn onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : project ? 'Save Changes' : 'Create Project'}</Btn>
      </div>
    </Modal>
  );
}
