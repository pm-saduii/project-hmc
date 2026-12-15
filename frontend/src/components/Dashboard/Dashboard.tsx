import React, { useState } from 'react';
import { parseISO, isValid } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import { useProjectMutations, useProjects } from '../../queries/projects';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import { Btn, Modal } from '../Common';
import { projectPath } from '../../utils/projectRoutes';
import type { Milestone, Project, Task } from '../../types';
import { milestones as msData, tasks as tasksData } from '../../queries/projectData';

const NO_MILESTONES: Milestone[] = [];
const NO_TASKS: Task[] = [];
import ProjectModal from './ProjectModal';
import NewProjectModal from './NewProjectModal';
import PortfolioDashboard from './PortfolioDashboard';
import ProjectsBoard from './ProjectsBoard';
import { useProjectsAccess } from '../../services/access';
import { compareProjectCode } from '../../utils';

function getTodayDeletePassword(): string {
  const today = new Date();
  const day = String(today.getDate()).padStart(2, '0');
  const month = String(today.getMonth() + 1).padStart(2, '0');
  return `${day}${month}${today.getFullYear()}`;
}

/**
 * Portfolio screens.
 *  - mode "dashboard" (route /): PortfolioDashboard (attention, health, upcoming, billing) + daily reminder toast
 *  - mode "projects"  (route /projects): status cards (click to filter) + the project list
 */
export default function Dashboard({ mode = 'dashboard' }: { mode?: 'dashboard' | 'projects' }) {
  const projects = useProjects();
  const { deleteProject } = useProjectMutations();
  // Progress per project needs every accessible task; milestones feed the reminder toast.
  const tasks = tasksData.useAll().data ?? NO_TASKS;
  const milestones = msData.useAll().data ?? NO_MILESTONES;
  const navigate = useNavigate();
  const permissions = useRolePermissions();
  // New projects: Super Admin and Team Leads. Editing a project: Super Admin, the team's lead, the PM (database rule).
  const canEditOverview = permissions.getScreenAccess('portfolio-overview') === 'full';
  const accessMap = useProjectsAccess();
  const canEditProject = (p: Project) => !permissions.readOnly && !!accessMap?.get(p.id)?.canManage;
  const [editing,    setEditing]    = useState<Project | null>(null);
  const [deleting,   setDeleting]   = useState<Project | null>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletingProject, setDeletingProject] = useState(false);
  const [showAdd,    setShowAdd]    = useState(false);
  const [windowWidth, setWindowWidth] = useState<number>(typeof window !== 'undefined' ? window.innerWidth : 1024);
  const [notificationsShown, setNotificationsShown] = useState(false);
  const isMobile = windowWidth < 768;

  React.useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  React.useEffect(() => {
    if (mode !== 'dashboard' || notificationsShown) return;
    if (!tasks.length && !milestones.length) return;

    const now = new Date();
    now.setHours(0, 0, 0, 0); // due dates are date-only; "due today" is not overdue
    const endIn7 = new Date(now);
    endIn7.setDate(endIn7.getDate() + 7);
    const dueIn10 = new Date(now);
    dueIn10.setDate(dueIn10.getDate() + 10);

    const parseDate = (value: string) => {
      if (!value) return null;
      const date = parseISO(value);
      return isValid(date) ? date : null;
    };

    const overdueTasks = tasks.filter((t) => {
      const due = parseDate(t.endDate);
      return due && t.percentComplete < 100 && due < now;
    });
    const upcomingTasks = tasks.filter((t) => {
      const due = parseDate(t.endDate);
      return due && t.percentComplete < 100 && due >= now && due <= endIn7;
    });
    const dueMilestones = milestones.filter((m) => {
      const due = parseDate(m.dueDate);
      return String(m.status).toLowerCase() === 'pending' && due && due <= dueIn10;
    });

    const messages: string[] = [];
    if (overdueTasks.length) messages.push(`${overdueTasks.length} task(s) are overdue`);
    if (upcomingTasks.length) messages.push(`${upcomingTasks.length} task(s) are due within 7 days`);
    if (dueMilestones.length) messages.push(`${dueMilestones.length} milestone(s) are due within 10 days`);

    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const lastNotified = window.localStorage.getItem('projectNotificationsLastDate');
    if (messages.length > 0 && lastNotified !== todayKey) {
      toast.custom(() => (
        <div className="p-3.5 bg-white border border-line rounded-[14px] shadow-[0_1px_3px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.04)] font-sans text-ink max-w-[360px]">
          <div className="text-[13px] font-extrabold mb-1.5">Project reminders</div>
          {messages.map((msg) => (
            <div key={msg} className="text-[13px] leading-normal mb-1">
              {msg}
            </div>
          ))}
          <div className="text-[11px] text-ink-2 mt-1.5">See the bell icon for details.</div>
        </div>
      ));
      window.localStorage.setItem('projectNotificationsLastDate', todayKey);
    }
    setNotificationsShown(true);
  }, [mode, tasks, milestones, notificationsShown]);

  // Project-code order, like every other list.
  const allProjects = [...projects].sort(compareProjectCode);
  const openProject = (project: Project) => navigate(projectPath(project.id));

  const requestDelete = (project: Project) => {
    setDeletePassword('');
    setDeleting(project);
  };

  const cancelDelete = () => {
    if (deletingProject) return;
    setDeletePassword('');
    setDeleting(null);
  };

  const handleDelete = async () => {
    if (!deleting) return;
    if (deletePassword !== getTodayDeletePassword()) {
      toast.error("Password doesn't match today's date (DDMMYYYY)");
      return;
    }
    setDeletingProject(true);
    try {
      await deleteProject(deleting.id);
      toast.success('Project and all related data deleted');
      setDeleting(null);
      setDeletePassword('');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete project');
    } finally {
      setDeletingProject(false);
    }
  };

  const addProjectButton = (
    <Btn onClick={() => setShowAdd(true)} disabled={!canEditOverview} title={canEditOverview ? 'Add project' : 'Read-only access'} small style={{ padding: '8px 14px', height: 36, whiteSpace: 'nowrap' }}>
      <Plus size={12} className="mr-1.5" /> New Project
    </Btn>
  );

  return (
    <div className="h-full overflow-auto">
      {mode === 'dashboard' ? (
        <PortfolioDashboard isMobile={isMobile} />
      ) : permissions.canViewPortfolioOverview ? (
        <ProjectsBoard
          projects={allProjects}
          tasks={tasks}
          onOpen={openProject}
          onEditFull={setEditing}
          onDelete={requestDelete}
          canEdit={canEditProject}
          isMobile={isMobile}
          actions={canEditOverview ? addProjectButton : undefined}
        />
      ) : (
        <div style={{ padding: isMobile ? '18px 14px' : '28px 32px' }}>
          <h2 className="text-[20px] font-extrabold text-ink mt-0 mx-0 mb-4">My Projects</h2>
          <div className="overflow-x-auto border border-line rounded-lg bg-white">
            <table className="w-full min-w-[560px]" style={{ borderCollapse: 'collapse' }}>
              <thead><tr>{['Project ID', 'Project Name', 'Customer', 'Status'].map((label) => <th key={label} className="text-left py-3 px-3.5 border-b border-b-line text-[11px] text-ink-2">{label}</th>)}</tr></thead>
              <tbody>{allProjects.map((project) => <tr key={project.id} onClick={() => openProject(project)} className="cursor-pointer border-b border-b-line">
                <td className="py-3 px-3.5 text-[13px] text-brand font-bold">{project.code || project.id}</td>
                <td className="py-3 px-3.5 text-[13px] text-ink">{project.name}</td>
                <td className="py-3 px-3.5 text-[13px] text-ink-2">{project.client || '—'}</td>
                <td className="py-3 px-3.5 text-[13px] text-ink">{project.status || '—'}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </div>
      )}

      {showAdd  && <NewProjectModal onClose={() => setShowAdd(false)} onCreated={openProject} />}
      {editing  && <ProjectModal project={editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <Modal title="Delete Project" onClose={cancelDelete} width={440}>
          <p className="mt-0 mx-0 mb-4 text-ink-2 text-[13px] leading-normal">
            Delete <strong className="text-ink">{deleting.name}</strong> and all related database data? This cannot be undone.
          </p>
          <label htmlFor="delete-project-password" className="block mb-1.5 text-ink-2 text-[11px] font-bold">
            Input Password to Delete Project
          </label>
          <input
            id="delete-project-password"
            autoFocus
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            value={deletePassword}
            onChange={(event) => setDeletePassword(event.currentTarget.value.replace(/\D/g, '').slice(0, 8))}
            onKeyDown={(event) => { if (event.key === 'Enter' && deletePassword.length === 8) void handleDelete(); }}
            className="w-full box-border border-[1.5px] border-line rounded-lg py-[9px] px-3 text-[13px] tracking-[2px] outline-none"
          />
          <div className="flex justify-end gap-2 mt-5">
            <Btn variant="ghost" onClick={cancelDelete} disabled={deletingProject}>Cancel</Btn>
            <Btn variant="danger" onClick={handleDelete} disabled={deletingProject || deletePassword.length !== 8}>
              {deletingProject ? 'Deleting…' : 'Delete Project'}
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
