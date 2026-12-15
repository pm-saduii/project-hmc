import { activities, changeRequests, efforts, environments, issues, members, milestones, progressSnapshots, risks, tasks as tasksData } from '../../queries/projectData';
import { useMasterCodes } from '../../queries';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronRight, Copy } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge, Tabs, C, Btn, Modal, FormRow, Select, Input } from '../Common';
import { fmtDate } from '../../utils';
import { HEALTH_LOOK, healthLevel, projectHealth } from '../../utils/projectHealth';
import type { Project, Task } from '../../types';
import ProjectModal from './ProjectModal';
import TaskTemplateModal from '../Setup/TaskTemplateModal';
import ProjectChecklistTable, { CHECKLIST_TABS } from './ProjectChecklistTable';
import { PROJECT_GROUPS, PROJECT_TAB_ORDER } from '../../utils/projectRoutes';
import { fetchProjects, useProjects } from '../../queries/projects';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import { effortApi, memberApi, milestoneApi, riskApi, taskApi } from '../../services/api';
import type { ProjectChecklistCategoryId } from '../../utils/projectChecklist';

// Each screen (and the PDF / Excel libraries it uses) is downloaded on its own; preloadTabs()
// fetches them in the background once the workspace is open, so switching tabs does not flash "Loading…".
const TAB_LOADERS = [
  () => import('../Table/TasksTab'), () => import('./ProjectSummaryTab'), () => import('../Members/MembersTab'),
  () => import('../Milestones/MilestonesTab'), () => import('../Effort/EffortTab'), () => import('../ChangeRequest/ChangeRequestTab'),
  () => import('../Issues/IssuesTab'), () => import('../RiskRegister/RiskRegisterTab'), () => import('../Activities/ActivitiesTab'),
  () => import('./ProjectEnvironmentTab'), () => import('./LessonsLearnedTab'), () => import('../Deliverables/DeliverablesTab'),
];
let tabsPreloaded = false;
function preloadTabs() {
  if (tabsPreloaded) return;
  tabsPreloaded = true;
  TAB_LOADERS.forEach((load) => { void load().catch(() => { tabsPreloaded = false; }); });
}
const TasksTab = React.lazy(() => import('../Table/TasksTab'));
const ProjectSummaryTab = React.lazy(() => import('./ProjectSummaryTab'));
const MembersTab = React.lazy(() => import('../Members/MembersTab'));
const MilestonesTab = React.lazy(() => import('../Milestones/MilestonesTab'));
const EffortTab = React.lazy(() => import('../Effort/EffortTab'));
const ChangeRequestTab = React.lazy(() => import('../ChangeRequest/ChangeRequestTab'));
const IssuesTab = React.lazy(() => import('../Issues/IssuesTab'));
const RiskRegisterTab = React.lazy(() => import('../RiskRegister/RiskRegisterTab'));
const ActivitiesTab = React.lazy(() => import('../Activities/ActivitiesTab'));
const ProjectEnvironmentTab = React.lazy(() => import('./ProjectEnvironmentTab'));
const LessonsLearnedTab = React.lazy(() => import('./LessonsLearnedTab'));
const DeliverablesTab = React.lazy(() => import('../Deliverables/DeliverablesTab'));
const GoLiveChecklistTab = React.lazy(() => import('../GoLive/GoLiveChecklistTab'));

interface Props { project: Project; }
const NO_TASKS: Task[] = [];
type CopyScope = 'tasks' | 'members' | 'ms' | 'effort' | 'risks';
function getTodayPassword(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = String(now.getFullYear());
  return `${dd}${mm}${yyyy}`;
}

export default function ProjectDetail({ project }: Props) {
  const [activeChecklistTab, setActiveChecklistTab] = useState<ProjectChecklistCategoryId>('project');
  const [isMobile, setIsMobile] = useState(false);
  const readOnlyContentRef = React.useRef<HTMLDivElement>(null);
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copySourceProjectId, setCopySourceProjectId] = useState('');
  const [copyPassword, setCopyPassword] = useState('');
  const [copying, setCopying] = useState(false);
  const permissions = useRolePermissions();
  React.useEffect(() => { const t = window.setTimeout(preloadTabs, 1500); return () => window.clearTimeout(t); }, []);

  // ── Navigation from the URL: /projects/:projectId/:group/:sub ──────────────
  // The route is /projects/:projectId/*, so group and sub come from the splat.
  const [groupParam = '', subParam = ''] = (useParams()['*'] || '').split('/');
  const navigate = useNavigate();
  const [replaceTasksOpen, setReplaceTasksOpen] = useState(false);
  const canSee = (screen: string) => (screen === 'portfolio-overview'
    ? permissions.getScreenAccess('portfolio-overview') === 'full'
    : permissions.isTabVisible(screen));
  const visibleGroups = PROJECT_GROUPS
    .map((group) => ({ ...group, subs: group.subs.filter((sub) => canSee(sub.screen)) }))
    .filter((group) => group.subs.length > 0);
  // Every visible screen as one ordered list of tabs.
  const orderOf = (key: string) => { const i = PROJECT_TAB_ORDER.indexOf(key); return i < 0 ? 999 : i; };
  const visibleTabs = visibleGroups
    .flatMap((group) => group.subs.map((sub) => ({ group, sub })))
    .sort((a, b) => orderOf(a.sub.key) - orderOf(b.sub.key));
  const requestedGroup = visibleGroups.find((group) => group.key === groupParam);
  const requestedSub = requestedGroup?.subs.find((sub) => sub.key === subParam);
  const fallback = requestedGroup
    ? visibleTabs.find((t) => t.group.key === requestedGroup.key)
    : visibleTabs[0];
  const shownGroup = requestedSub ? requestedGroup! : fallback?.group;
  const shownSub = requestedSub ?? fallback?.sub;
  const activeTab = !shownSub ? '' : shownSub.key === 'settings' || shownSub.key === 'deliverables' || shownSub.key === 'golive' ? shownSub.key : shownSub.screen;
  const pathFor = (group: string, sub: string) => `/projects/${encodeURIComponent(project.id)}/${group}/${sub}`;
  useEffect(() => {
    // Missing, unknown or hidden screen in the URL: show the first allowed one instead.
    if (shownGroup && shownSub && (shownGroup.key !== groupParam || shownSub.key !== subParam)) {
      navigate(pathFor(shownGroup.key, shownSub.key), { replace: true });
    }
  }, [shownGroup?.key, shownSub?.key, groupParam, subParam]); // eslint-disable-line react-hooks/exhaustive-deps

  const projects = useProjects();
  const tasks = tasksData.useList(project?.id ?? '').data ?? NO_TASKS;

  const masterCodes = useMasterCodes();
  const workSystemOrder = masterCodes
    .filter((code) => code.codeType === 'work_system' && code.active)
    .slice()
    .sort((left, right) => left.sortOrder - right.sortOrder || left.codeValue.localeCompare(right.codeValue))
    .map((code) => code.codeValue.trim());
  const statusCode = masterCodes.find((code) => code.codeType === 'project_status' && code.active && code.codeValue === project.status);
  const s = statusCode ? { bg: statusCode.bgColor, color: statusCode.textColor, label: statusCode.label } : { bg: C.bg2, color: C.text, label: project.status || 'Unknown' };
  const projectTasks = tasks.filter((t) => t.projectId === project.id);
  const health = projectHealth(projectTasks);
  const { actual: overallProgress, planned: plannedPercent } = health;
  // Same status, words and colours as One Page and the External report.
  const healthLook = HEALTH_LOOK[healthLevel(health, project.startDate)];
  const scheduleColor = healthLook.fg;
  const scheduleBg = healthLook.bg;
  const scheduleLabel = `Project Health : ${healthLook.label}`;

  const copyTabLabel: Record<CopyScope, string> = {
    tasks: 'Task',
    members: 'Member',
    ms: 'Milestone',
    effort: 'Effort',
    risks: 'Risk',
  };
  const copyScope = (['tasks', 'members', 'ms', 'effort', 'risks'].includes(activeTab)
    ? activeTab
    : null) as CopyScope | null;
  const sourceProjectOptions = projects
    .filter((p) => p.id !== project.id)
    .map((p) => ({ value: p.id, label: `${p.code} - ${p.name}` }));

  const openCopyModal = () => {
    setCopySourceProjectId(sourceProjectOptions[0]?.value || '');
    setCopyPassword('');
    setCopyModalOpen(true);
  };

  const copyButton = (scope: CopyScope) => (
    <button
      type="button"
      onClick={() => {
        openCopyModal();
      }}
      title={`Copy ${copyTabLabel[scope]} from another project`}
      className="w-[34px] h-[34px] rounded-lg border border-line bg-white text-brand cursor-pointer inline-flex items-center justify-center"
    >
      <Copy size={16} />
    </button>
  );

  const handleConfirmCopy = async () => {
    if (!copyScope) return;
    if (!copySourceProjectId) {
      toast.error('Please select source project');
      return;
    }
    if (copyPassword.trim() !== getTodayPassword()) {
      toast.error('Invalid password');
      return;
    }

    setCopying(true);
    try {
      if (copyScope === 'tasks') {
        await taskApi.copyFromProject(copySourceProjectId, project.id, 'all');
        await tasksData.fetch(project.id, true);
      } else if (copyScope === 'members') {
        await memberApi.copyFromProject(copySourceProjectId, project.id);
        await members.fetch(project.id, true);
      } else if (copyScope === 'ms') {
        await milestoneApi.copyFromProject(copySourceProjectId, project.id);
        await milestones.fetch(project.id, true);
      } else if (copyScope === 'effort') {
        await effortApi.copyFromProject(copySourceProjectId, project.id);
        await efforts.fetch(project.id, true);
      } else if (copyScope === 'risks') {
        await riskApi.copyFromProject(copySourceProjectId, project.id);
        await risks.fetch(project.id, true);
      }

      toast.success(`${copyTabLabel[copyScope]} copied successfully`);
      setCopyModalOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : `Failed to copy ${copyScope}`);
    } finally {
      setCopying(false);
    }
  };

  const activeScreenAccess = permissions.getScreenAccess(activeTab === 'settings' ? 'portfolio-overview' : activeTab);

  React.useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  React.useEffect(() => {
    const content = readOnlyContentRef.current;
    if (!content) return;
    if (activeScreenAccess === 'read') content.setAttribute('inert', '');
    else content.removeAttribute('inert');
  }, [activeScreenAccess]);

  React.useEffect(() => {
    if (!projects.length) {
      void fetchProjects();
    }
  }, [projects.length]);

  React.useEffect(() => {
    if (!project?.id) return;

    // Preload all project datasets so Executive Report and all tabs are complete immediately.
    Promise.allSettled([
      tasksData.prefetch(project.id),
      progressSnapshots.prefetch(project.id),
      members.prefetch(project.id),
      milestones.prefetch(project.id),
      efforts.prefetch(project.id),
      changeRequests.prefetch(project.id),
      issues.prefetch(project.id),
      risks.prefetch(project.id),
      activities.prefetch(project.id),
      environments.prefetch(project.id),
    ]);
  }, [
    project?.id,
  ]);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="bg-white border-b border-b-line shrink-0">
        <div style={{ padding: isMobile ? '8px 16px 0' : '8px 24px 0' }}>
          {/* Compact one-line header: Projects › name · status · code/client/dates · health · progress */}
          <div className="flex items-center gap-2 min-w-0 mb-1.5" style={{ flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
            <Link to="/projects" style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 12, color: C.text2, textDecoration: 'none', whiteSpace: 'nowrap', flexShrink: 0 }}>
              Projects <ChevronRight size={12} color={C.text3} aria-hidden="true" />
            </Link>
            <span className="w-1 h-[18px] rounded-sm shrink-0" style={{ background: project.color || C.primary }} />
            <h2 title={project.name} className="text-[14px] font-extrabold text-ink m-0 whitespace-nowrap overflow-hidden text-ellipsis min-w-0 shrink">{project.name}</h2>
            <Badge bg={s.bg} color={s.color}>{s.label}</Badge>
            <span
              title={`${project.code} · ${project.client} · ${fmtDate(project.startDate)} – ${fmtDate(project.endDate)}`}
              className="text-[12px] text-ink-3 whitespace-nowrap overflow-hidden text-ellipsis min-w-0" style={{ flexShrink: 2 }}
            >
              {project.code} · {project.client} · {fmtDate(project.startDate)} – {fmtDate(project.endDate)}
            </span>
            <div className="flex items-center gap-2 ml-auto shrink-0">
              <Badge bg={scheduleBg} color={scheduleColor}>{scheduleLabel}</Badge>
              <span className="text-[12px] text-ink-3 whitespace-nowrap">
                Progress {overallProgress}% / Target {plannedPercent}%
              </span>
            </div>
          </div>
          {/* One row with every screen of the project (a dropdown on phones). */}
          <Tabs
            variant="pill"
            tabs={visibleTabs.map(({ group, sub }) => ({ id: `${group.key}/${sub.key}`, label: sub.label }))}
            active={shownGroup && shownSub ? `${shownGroup.key}/${shownSub.key}` : ''}
            onChange={(id) => {
              const [groupKey, subKey] = id.split('/');
              if (subKey === 'checklist') setActiveChecklistTab('project');
              navigate(pathFor(groupKey, subKey));
            }}
          />
        </div>
      </div>

      <div ref={readOnlyContentRef} aria-readonly={activeScreenAccess === 'read'} className="flex-1 overflow-hidden" style={{ background: activeTab === 'tasks' ? C.white : C.bg }}>
        {visibleGroups.length === 0 ? (
          <div className="grid place-items-center h-full p-6 text-ink-2 text-[13px] text-center">
            No project screens are enabled for your account. Contact an administrator.
          </div>
        ) : <React.Suspense fallback={<div className="p-6 text-ink-2 text-[13px]">Loading…</div>}>
        {activeTab === 'tasks'   && <div className="h-full"><TasksTab         projectId={project.id} extraActions={<>
          {copyButton('tasks')}
          <Btn small variant="ghost" onClick={() => setReplaceTasksOpen(true)} title="Replace all tasks from another project or a template">Replace tasks</Btn>
        </>} /></div>}
        {activeTab === 'summary' && <div className="h-full overflow-y-auto"><ProjectSummaryTab project={project} /></div>}
        {activeTab === 'members' && <div className="h-full overflow-y-auto"><MembersTab        projectId={project.id} extraActions={copyButton('members')} /></div>}
        {activeTab === 'ms'      && <div className="h-full overflow-y-auto"><MilestonesTab     projectId={project.id} extraActions={copyButton('ms')} /></div>}
        {activeTab === 'effort'  && <div className="h-full overflow-y-auto"><EffortTab         projectId={project.id} extraActions={copyButton('effort')} /></div>}
        {activeTab === 'checklists' && (
          <div className="h-full flex flex-col overflow-hidden">
            <div style={{ padding: isMobile ? '0 16px' : '0 24px' }}>
              <Tabs tabs={CHECKLIST_TABS} active={activeChecklistTab} onChange={(category) => setActiveChecklistTab(category as ProjectChecklistCategoryId)} />
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              <ProjectChecklistTable project={project} category={activeChecklistTab} workSystemOrder={workSystemOrder} />
            </div>
          </div>
        )}
        {activeTab === 'golive' && <div className="h-full overflow-y-auto"><GoLiveChecklistTab key={project.id} project={project} /></div>}
        {activeTab === 'deliverables' && <div className="h-full overflow-y-auto"><DeliverablesTab key={project.id} projectId={project.id} /></div>}
        {activeTab === 'lessons' && <div className="h-full overflow-hidden"><LessonsLearnedTab key={project.id} project={project} /></div>}
        {activeTab === 'cr'      && <div className="h-full overflow-y-auto"><ChangeRequestTab  projectId={project.id} /></div>}
        {activeTab === 'issues'  && <div className="h-full overflow-y-auto"><IssuesTab         projectId={project.id} /></div>}
        {activeTab === 'risks'   && <div className="h-full overflow-y-auto"><RiskRegisterTab   projectId={project.id} extraActions={copyButton('risks')} /></div>}
        {activeTab === 'activities' && <div className="h-full overflow-y-auto"><ActivitiesTab projectId={project.id} /></div>}
        {activeTab === 'env'     && <div className="h-full overflow-y-auto"><ProjectEnvironmentTab project={project} /></div>}
        {activeTab === 'settings' && <div className="h-full overflow-y-auto p-6"><ProjectModal key={project.id} project={project} inline onClose={() => undefined} /></div>}
        </React.Suspense>}
      </div>

      {replaceTasksOpen && <TaskTemplateModal only="copy" onClose={() => setReplaceTasksOpen(false)} />}
      {copyModalOpen && copyScope && (
        <Modal title={`Copy ${copyTabLabel[copyScope]} From Another Project`} onClose={() => setCopyModalOpen(false)} width={560}>
          <div className="grid gap-2.5">
            <FormRow label="Source Project" required>
              <Select
                value={copySourceProjectId}
                onChange={setCopySourceProjectId}
                options={sourceProjectOptions.length ? sourceProjectOptions : [{ value: '', label: 'No source project available' }]}
                disabled={!sourceProjectOptions.length}
              />
            </FormRow>

            <FormRow label="Password" required>
              <Input value={copyPassword} onChange={setCopyPassword} placeholder="*********" />
            </FormRow>

            <div className="py-2.5 px-3 rounded-[10px] bg-amber-100 text-[13px] text-ink-2">
              Copy will append data from source project into this tab of current project.
            </div>

            <div className="flex justify-end gap-2.5">
              <Btn variant="ghost" onClick={() => setCopyModalOpen(false)} disabled={copying}>Cancel</Btn>
              <Btn onClick={handleConfirmCopy} disabled={copying || !copySourceProjectId || !copyPassword.trim()}>
                {copying ? 'Copying…' : 'Confirm Copy'}
              </Btn>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
