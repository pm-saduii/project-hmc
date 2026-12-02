import React, { useState } from 'react';
import { parseISO, isValid } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import { useStore } from '../../store';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import { Btn, Modal, C } from '../Common';
import { projectPath } from '../../utils/projectRoutes';
import type { Project } from '../../types';
import ProjectModal from './ProjectModal';
import NewProjectModal from './NewProjectModal';
import PortfolioDashboard from './PortfolioDashboard';
import ProjectsBoard from './ProjectsBoard';
import { useProjectsAccess } from '../../services/access';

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
  const { projects, tasks, milestones, deleteProject, fetchTasks, fetchMilestones, masterCodes } = useStore();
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

  // Progress per project needs every accessible task; milestones feed the reminder toast.
  React.useEffect(() => {
    fetchTasks();
    fetchMilestones();
  }, [fetchTasks, fetchMilestones]);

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
        <div style={{
          padding: 14,
          background: C.white,
          border: `1px solid ${C.border}`,
          borderRadius: 14,
          boxShadow: C.shadow,
          fontFamily: 'Poppins, sans-serif',
          color: C.text,
          maxWidth: 360,
        }}>
          <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>Project reminders</div>
          {messages.map((msg) => (
            <div key={msg} style={{ fontSize: 13, lineHeight: 1.5, marginBottom: 4 }}>
              {msg}
            </div>
          ))}
          <div style={{ fontSize: 11, color: C.text2, marginTop: 6 }}>See the bell icon for details.</div>
        </div>
      ));
      window.localStorage.setItem('projectNotificationsLastDate', todayKey);
    }
    setNotificationsShown(true);
  }, [mode, tasks, milestones, notificationsShown]);

  const statusOrder = masterCodes
    .filter((code) => code.codeType === 'project_status' && code.active)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((code) => code.codeValue);

  const getStatusOrder = (status: string) => {
    const index = statusOrder.indexOf(status);
    return index >= 0 ? index : statusOrder.length;
  };

  const allProjects = [...projects].sort((a, b) => getStatusOrder(a.status) - getStatusOrder(b.status));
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
      <Plus size={12} style={{ marginRight: 6 }} /> New Project
    </Btn>
  );

  return (
    <div style={{ height: '100%', overflow: 'auto', background: C.bg }}>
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
          <h2 style={{ fontSize: 20, fontWeight: 800, color: C.text, margin: '0 0 16px' }}>My Projects</h2>
          <div style={{ overflowX: 'auto', border: `1px solid ${C.border}`, borderRadius: 8, background: C.white }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 560 }}>
              <thead><tr>{['Project ID', 'Project Name', 'Customer', 'Status'].map((label) => <th key={label} style={{ textAlign: 'left', padding: '12px 14px', borderBottom: `1px solid ${C.border}`, fontSize: 11, color: C.text2 }}>{label}</th>)}</tr></thead>
              <tbody>{allProjects.map((project) => <tr key={project.id} onClick={() => openProject(project)} style={{ cursor: 'pointer', borderBottom: `1px solid ${C.border}` }}>
                <td style={{ padding: '12px 14px', fontSize: 13, color: C.primary, fontWeight: 700 }}>{project.code || project.id}</td>
                <td style={{ padding: '12px 14px', fontSize: 13, color: C.text }}>{project.name}</td>
                <td style={{ padding: '12px 14px', fontSize: 13, color: C.text2 }}>{project.client || '—'}</td>
                <td style={{ padding: '12px 14px', fontSize: 13, color: C.text }}>{project.status || '—'}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </div>
      )}

      {showAdd  && <NewProjectModal onClose={() => setShowAdd(false)} onCreated={openProject} />}
      {editing  && <ProjectModal project={editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <Modal title="Delete Project" onClose={cancelDelete} width={440}>
          <p style={{ margin: '0 0 16px', color: C.text2, fontSize: 13, lineHeight: 1.5 }}>
            Delete <strong style={{ color: C.text }}>{deleting.name}</strong> and all related database data? This cannot be undone.
          </p>
          <label htmlFor="delete-project-password" style={{ display: 'block', marginBottom: 6, color: C.text2, fontSize: 11, fontWeight: 700 }}>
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
            style={{ width: '100%', boxSizing: 'border-box', border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '9px 12px', fontSize: 13, letterSpacing: 2, outline: 'none' }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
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
