import { tasks as tasksData } from '../../queries/projectData';
import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, FolderOpen, Layers, Plus, Trash2 } from 'lucide-react';
import { useStore } from '../../store';
import { fetchProjects, useProjects } from '../../queries/projects';
import { useAuth } from '../../contexts/AuthContext';
import { taskApi, taskTemplateApi } from '../../services/api';
import { compareWbs } from '../../utils';
import type { TaskTemplateItem, TaskTemplate } from '../../types';
import { Btn, FormRow, Input, Modal, Select } from '../Common';
import { fetchMethodology } from '../../queries';
import { getTodayPassword } from '../Table/taskUtils';
import TemplateItemsTable from './TemplateItemsTable';

/** Creating new templates is turned off; edit the two company templates instead. */
const TEMPLATE_CREATE_ENABLED = false as boolean;

type CopySourceMode = 'project' | 'template';

interface Props {
  onClose: () => void;
  /** Render as a page section instead of a popup. */
  inline?: boolean;
  /** Open on this view and hide the Copy/Templates switch. */
  only?: 'copy' | 'templates';
}

export default function TaskTemplateModal({ onClose, inline = false, only }: Props) {
  const { profile } = useAuth();
  const { activeProject } = useStore();
  const projects = useProjects();

  const [activeView, setActiveView] = useState<'copy' | 'templates'>(only ?? 'copy');
  const [loading, setLoading] = useState(false);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [savingTemplateName, setSavingTemplateName] = useState(false);
  const [savingItems, setSavingItems] = useState(false);

  // Tasks come from a template only (copying another project's tasks is turned off).
  const [sourceMode] = useState<CopySourceMode>('template');
  const [sourceProjectId, setSourceProjectId] = useState('');
  const [sourceTemplateId, setSourceTemplateId] = useState('');
  const [password, setPassword] = useState('');

  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateNameDraft, setTemplateNameDraft] = useState('');
  const [templateNameDraftId, setTemplateNameDraftId] = useState('');
  const [itemsDraft, setItemsDraft] = useState<TaskTemplateItem[]>([]);
  // Methodology names for the link column (phase of a top-level row / deliverable of a task)
  const [methodNames, setMethodNames] = useState<{ phases: Record<string, string>; deliverables: Record<string, string> }>({ phases: {}, deliverables: {} });
  // Methodology lists for the link column: phases (top-level rows) and deliverables grouped by phase (task rows)
  const [methodLists, setMethodLists] = useState<{ phases: { id: string; name: string }[]; deliverables: { id: string; phaseId: string; name: string }[] }>({ phases: [], deliverables: [] });
  useEffect(() => {
    void fetchMethodology().then((m) => {
      setMethodNames({
        phases: Object.fromEntries(m.phases.map((p) => [p.id, p.name])),
        deliverables: Object.fromEntries(m.deliverables.map((d) => [d.id, d.shortName || d.name])),
      });
      const phases = m.phases.filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder);
      setMethodLists({
        phases: phases.map((p) => ({ id: p.id, name: p.name })),
        deliverables: m.deliverables.filter((d) => d.active).sort((a, b) => phases.findIndex((p) => p.id === a.phaseId) - phases.findIndex((p) => p.id === b.phaseId) || a.sortOrder - b.sortOrder)
          .map((d) => ({ id: d.id, phaseId: d.phaseId, name: d.shortName || d.name })),
      });
    }).catch(() => undefined);
  }, []);
  const [itemsSavedSnapshot, setItemsSavedSnapshot] = useState('');
  const [itemsDraftId, setItemsDraftId] = useState('');
  const nameSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const itemsSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const nameSaveRevision = useRef(0);
  const itemsSaveRevision = useRef(0);

  const [createName, setCreateName] = useState('');
  const [createSourceProjectId, setCreateSourceProjectId] = useState('');

  const isAdmin = profile?.role === 'admin';

  const sourceProjectOptions = useMemo(() => {
    const currentId = activeProject?.id || '';
    return projects
      .filter((p) => p.id !== currentId)
      .map((p) => ({ value: p.id, label: `${p.code} - ${p.name}` }));
  }, [projects, activeProject?.id]);

  const allProjectOptions = useMemo(
    () => projects.map((p) => ({ value: p.id, label: `${p.code} - ${p.name}` })),
    [projects],
  );

  const templateOptions = useMemo(
    () => templates.map((t) => ({ value: t.id, label: `Template ${t.templateNo} - ${t.name}` })),
    [templates],
  );

  useEffect(() => {
    if (!sourceProjectId && sourceProjectOptions.length > 0) {
      setSourceProjectId(sourceProjectOptions[0].value);
    }
    if (!createSourceProjectId && allProjectOptions.length > 0) {
      setCreateSourceProjectId(allProjectOptions[0].value);
    }
  }, [sourceProjectId, createSourceProjectId, sourceProjectOptions, allProjectOptions]);

  const loadTemplates = async () => {
    setTemplatesLoading(true);
    try {
      const res = await taskTemplateApi.getAll();
      setTemplates(res.data);
      if (!selectedTemplateId && res.data.length > 0) {
        setSelectedTemplateId(res.data[0].id);
      }
      if (!sourceTemplateId && res.data.length > 0) {
        setSourceTemplateId(res.data[0].id);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load templates');
    } finally {
      setTemplatesLoading(false);
    }
  };

  const loadTemplateItems = async (templateId: string) => {
    if (!templateId) {
      setItemsDraft([]);
      setItemsSavedSnapshot('[]');
      setItemsDraftId('');
      setTemplateNameDraft('');
      setTemplateNameDraftId('');
      return;
    }
    try {
      const [templateRes, itemRes] = await Promise.all([
        taskTemplateApi.getAll(),
        taskTemplateApi.getItems(templateId),
      ]);
      const found = templateRes.data.find((t) => t.id === templateId);
      setTemplateNameDraft(found?.name || '');
      setTemplateNameDraftId(templateId);
      const sortedItems = itemRes.data.slice().sort((a, b) => compareWbs(a.wbs || '', b.wbs || ''));
      setItemsDraft(sortedItems);
      setItemsSavedSnapshot(JSON.stringify(sortedItems));
      setItemsDraftId(templateId);
      setTemplates(templateRes.data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load template items');
    }
  };

  useEffect(() => {
    if (projects.length === 0) {
      void fetchProjects();
    }
    loadTemplates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedTemplateId) {
      loadTemplateItems(selectedTemplateId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTemplateId]);

  const handleConfirmCopy = async () => {
    if (!activeProject?.id) {
      toast.error('Please open a project first');
      return;
    }
    if (password.trim() !== getTodayPassword()) {
      toast.error('Invalid password');
      return;
    }

    setLoading(true);
    try {
      if (sourceMode === 'project') {
        if (!sourceProjectId) {
          toast.error('Please select source project');
          return;
        }
        await taskApi.replaceFromProject(sourceProjectId, activeProject.id);
      } else {
        if (!sourceTemplateId) {
          toast.error('Please select template');
          return;
        }
        await taskTemplateApi.applyToProject(sourceTemplateId, activeProject.id);
      }

      await Promise.all([tasksData.fetch(activeProject.id, true), tasksData.refresh()]);
      toast.success('Tasks copied successfully');
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Copy failed');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateTemplate = async () => {
    if (!TEMPLATE_CREATE_ENABLED) return;
    if (!isAdmin) {
      toast.error('Admin only');
      return;
    }
    if (!createName.trim()) {
      toast.error('Template name is required');
      return;
    }
    if (!createSourceProjectId) {
      toast.error('Please select source project');
      return;
    }

    setLoading(true);
    try {
      const res = await taskTemplateApi.createFromProject(createName.trim(), createSourceProjectId);
      toast.success(`Created Template ${res.data.templateNo}`);
      setCreateName('');
      await loadTemplates();
      setSelectedTemplateId(res.data.id);
      setActiveView('templates');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to create template');
    } finally {
      setLoading(false);
    }
  };

  const selectedTemplate = templates.find((t) => t.id === selectedTemplateId);

  useEffect(() => {
    if (!isAdmin || !selectedTemplate || templateNameDraftId !== selectedTemplateId || !templateNameDraft.trim() || templateNameDraft.trim() === selectedTemplate.name) return;
    const revision = ++nameSaveRevision.current;
    const timeout = window.setTimeout(() => {
      nameSaveQueue.current = nameSaveQueue.current.catch(() => undefined).then(async () => {
        if (revision !== nameSaveRevision.current) return;
        setSavingTemplateName(true);
        try {
          const saved = await taskTemplateApi.updateTemplate(selectedTemplateId, { name: templateNameDraft.trim() });
          if (revision === nameSaveRevision.current) {
            setTemplates((current) => current.map((template) => template.id === selectedTemplateId ? saved.data : template));
          }
        } catch (error) {
          if (revision === nameSaveRevision.current) toast.error(error instanceof Error ? error.message : 'Failed to save template name');
        } finally {
          if (revision === nameSaveRevision.current) setSavingTemplateName(false);
        }
      });
    }, 600);
    return () => window.clearTimeout(timeout);
  }, [isAdmin, selectedTemplate, selectedTemplateId, templateNameDraft, templateNameDraftId]);

  useEffect(() => {
    if (!isAdmin || !selectedTemplateId || itemsDraftId !== selectedTemplateId || templatesLoading || JSON.stringify(itemsDraft) === itemsSavedSnapshot) return;
    const revision = ++itemsSaveRevision.current;
    const timeout = window.setTimeout(() => {
      itemsSaveQueue.current = itemsSaveQueue.current.catch(() => undefined).then(async () => {
        if (revision !== itemsSaveRevision.current) return;
        setSavingItems(true);
        try {
          const sortedItems = [...itemsDraft].sort((a, b) => compareWbs(a.wbs || '', b.wbs || ''));
          await taskTemplateApi.replaceItems(
            selectedTemplateId,
            sortedItems.map((item, index) => ({
              wbs: item.wbs,
              parentWbs: item.parentWbs,
              level: Number(item.level || 0),
              sortOrder: (index + 1) * 10,
              taskName: item.taskName,
              duration: Number(item.duration || 0),
              effortManday: Number(item.effortManday || 0),
              resource: item.resource || '',
              isMilestone: !!item.isMilestone,
              visibility: item.visibility === 'internal' ? 'internal' : 'external',
              methodologyPhaseId: item.methodologyPhaseId || null,
              deliverableId: item.deliverableId || null,
            })),
          );
          if (revision === itemsSaveRevision.current) setItemsSavedSnapshot(JSON.stringify(itemsDraft));
        } catch (error) {
          if (revision === itemsSaveRevision.current) toast.error(error instanceof Error ? error.message : 'Failed to save template items');
        } finally {
          if (revision === itemsSaveRevision.current) setSavingItems(false);
        }
      });
    }, 600);
    return () => window.clearTimeout(timeout);
  }, [isAdmin, itemsDraft, itemsDraftId, itemsSavedSnapshot, selectedTemplateId, templatesLoading]);

  const handleDeleteTemplate = async () => {
    if (!isAdmin) return;
    if (!selectedTemplateId) return;
    if (!window.confirm('Delete this template?')) return;

    setLoading(true);
    try {
      await taskTemplateApi.removeTemplate(selectedTemplateId);
      toast.success('Template deleted');
      const remaining = templates.filter((t) => t.id !== selectedTemplateId);
      setSelectedTemplateId(remaining[0]?.id || '');
      setItemsDraft([]);
      await loadTemplates();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete template');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal title={only === 'templates' ? 'Task Templates' : only === 'copy' ? 'Replace Tasks' : 'Task Copy & WBS Template'} onClose={onClose} width={1180} closeOnBackdrop={false} inline={inline}>
      <div className="grid gap-2.5">
        {!only && <div className="flex gap-2 flex-wrap">
          <Btn small variant={activeView === 'copy' ? 'primary' : 'ghost'} onClick={() => setActiveView('copy')}>
            <Copy size={14} /> Copy Tasks
          </Btn>
          <Btn small variant={activeView === 'templates' ? 'primary' : 'ghost'} onClick={() => setActiveView('templates')}>
            <Layers size={14} /> Templates
          </Btn>
        </div>}

        {activeView === 'copy' && (
          <div className="grid gap-3">
            <div className="text-[13px] text-ink-2">
              Target Project: <strong>{activeProject?.name || '-'}</strong>
            </div>

            <FormRow label="Template" required>
              <Select
                value={sourceTemplateId}
                onChange={setSourceTemplateId}
                options={templateOptions.length ? templateOptions : [{ value: '', label: 'No template available' }]}
                disabled={!templateOptions.length || templatesLoading}
              />
            </FormRow>

            <FormRow label="Password" required>
              <Input value={password} onChange={setPassword} placeholder="*********" />
            </FormRow>

            <div className="py-2.5 px-3 rounded-[10px] bg-amber-100 text-[13px] text-ink-2">
              This action replaces all tasks in the target project.
            </div>

            <div className="flex justify-end gap-2.5">
              <Btn variant="ghost" onClick={onClose} disabled={loading}>Cancel</Btn>
              <Btn
                onClick={handleConfirmCopy}
                disabled={loading || !activeProject?.id || !password.trim() || !sourceTemplateId}
              >
                {loading ? 'Copying…' : 'Confirm Copy'}
              </Btn>
            </div>
          </div>
        )}

        {activeView === 'templates' && (
          <div className="grid gap-2">
            {!isAdmin && (
              <div className="py-1.5 px-2.5 rounded-lg bg-red-100 text-red-500 text-[11px]">
                Template create/edit/delete is available for admin only.
              </div>
            )}

            {/* Create Template — turned off: the company templates (Standard / with Customization) are maintained, not added to */}
            {TEMPLATE_CREATE_ENABLED && (
            <div className="border border-line rounded-[10px] py-2 px-3 grid gap-1.5">
              <div className="text-[11px] font-bold text-ink-2 uppercase tracking-[1px]">Create Template From Project</div>
              <div className="flex gap-2 items-center flex-wrap">
                <Input value={createName} onChange={setCreateName} placeholder="Template name" />
                <Select
                  value={createSourceProjectId}
                  onChange={setCreateSourceProjectId}
                  options={allProjectOptions.length ? allProjectOptions : [{ value: '', label: 'No project' }]}
                  disabled={!allProjectOptions.length}
                />
                <Btn small onClick={handleCreateTemplate} disabled={!isAdmin || loading || !createName.trim() || !createSourceProjectId}>
                  <Plus size={13} /> Create
                </Btn>
              </div>
            </div>
            )}

            {/* Edit Template */}
            <div className="border border-line rounded-[10px] py-2 px-3 grid gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-bold text-ink-2 uppercase tracking-[1px]">Edit Template</div>
                <Btn small variant="ghost" onClick={loadTemplates} disabled={templatesLoading}>
                  <FolderOpen size={13} /> Refresh
                </Btn>
              </div>

              <div className="flex gap-2 items-center flex-wrap">
                <div className="flex-1 min-w-[180px]">
                  <Select
                    value={selectedTemplateId}
                    onChange={setSelectedTemplateId}
                    options={templateOptions.length ? templateOptions : [{ value: '', label: 'No template' }]}
                    disabled={!templateOptions.length}
                  />
                </div>
                {selectedTemplate && (
                  <>
                    <div className="flex-1 min-w-[160px]">
                      <Input value={templateNameDraft} onChange={setTemplateNameDraft} placeholder="Template name" />
                    </div>
                    {savingTemplateName && <span role="status" className="text-ink-3 text-[11px]">Saving…</span>}
                    <Btn small variant="danger" onClick={handleDeleteTemplate} disabled={!isAdmin || loading}>
                      <Trash2 size={13} />
                    </Btn>
                  </>
                )}
              </div>

              {selectedTemplate && (
                <>
                  <TemplateItemsTable items={itemsDraft} setItems={setItemsDraft} templateId={selectedTemplateId} isAdmin={isAdmin} inline={inline}
                    methodLists={methodLists} methodNames={methodNames} saving={savingItems} />
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
