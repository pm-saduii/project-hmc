import React, { Suspense, lazy, useEffect } from 'react';
import { Toaster } from 'react-hot-toast';
import { useStore } from './store';
import { fetchProjects, useProjectsState } from './queries/projects';
import { useAuth } from './contexts/AuthContext';
import { useTheme } from './contexts/ThemeContext';
import { useRealtimeSubscription } from './hooks/useRealtime';
import { Navigate, Route, Routes } from 'react-router-dom';
import AppShell      from './components/Layout/AppShell';
import Dashboard     from './components/Dashboard/Dashboard';
import AuthPage      from './components/Auth/AuthPage';
import { AdminOnly, PageBody, UsersGuard } from './pages/AdminPages';
import ForcePasswordChange from './components/Auth/ForcePasswordChange';
import { ForbiddenPage, NotFoundPage } from './pages/StatusPages';
import { useRolePermissions } from './hooks/useRolePermissions';
import { C } from './components/Common';
import { useProjectsAccess } from './services/access';
import { useIsMutating } from '@tanstack/react-query';
import { prefetchEffortLines, prefetchMasterCodes } from './queries';
import { preloadAllPages } from './utils/preloadPages';

const noop = () => undefined;

// Everything except the dashboard is loaded on first visit, so the first screen opens faster.
const ProjectPage = lazy(() => import('./pages/ProjectPage'));
const MyTasksPage = lazy(() => import('./pages/MyTasksPage'));
const OnePagePage = lazy(() => import('./pages/OnePagePage'));
const ExternalStatusPage = lazy(() => import('./pages/ExternalStatusPage'));
const BudgetControlPage = lazy(() => import('./pages/BudgetControlPage'));
const MethodologyPage = lazy(() => import('./pages/MethodologyPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const EmailLogsPage = lazy(() => import('./pages/EmailLogsPage'));
const SettingsLayout = lazy(() => import('./pages/admin/settings/SettingsLayout'));
const UsersPage = lazy(() => import('./pages/admin/UsersPage'));
const EmployeesPage = lazy(() => import('./pages/EmployeesPage'));
const TimesheetModal = lazy(() => import('./components/Timesheet/TimesheetModal'));
const SystemNotesModal = lazy(() => import('./components/SystemNotes/SystemNotesModal'));

/** Budget Control: anyone who can see the budget of at least one project (Super Admin, Sponsor, Team Lead, PM, advisor, ticked members). */
function BudgetGuard({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  const access = useProjectsAccess();
  const role = profile?.role || '';
  if (role === 'client') return <ForbiddenPage />;
  if (['admin', 'sponsor', 'team_lead'].includes(role)) return <>{children}</>;
  if (!access) return null;
  return [...access.values()].some((a) => a.canViewBudget) ? <>{children}</> : <ForbiddenPage />;
}

function OnePageGuard({ children }: { children: React.ReactNode }) {
  const permissions = useRolePermissions();
  return permissions.isTabVisible('onepage') ? <>{children}</> : <ForbiddenPage />;
}

const pageFallback = (
  <div style={{ padding: 32, color: C.text2, fontSize: 13, fontFamily: 'Poppins, sans-serif' }}>Loading…</div>
);
const page = (node: React.ReactNode) => <Suspense fallback={pageFallback}>{node}</Suspense>;

export default function App() {
  const { user, profile, loading: authLoading, configured } = useAuth();
  const { theme } = useTheme();
  const activeProject = useStore(state => state.activeProject);
  const { projects, loading: projectsLoading, error } = useProjectsState();
  const dataLoading = useIsMutating() > 0; // any save running: show "Saving…"

  // Realtime subscriptions
  useRealtimeSubscription(activeProject?.id);

  useEffect(() => {
    // Fetch projects and lookup codes if authenticated or if Supabase isn't configured (demo mode).
    // Use user?.id (not user object) to avoid re-fetching on every token refresh (tab switch).
    // Signed-in users get their projects from AuthContext (after their memberships are linked).
    if (!configured) void fetchProjects();
    if (!configured || user) { void prefetchMasterCodes(); void prefetchEffortLines(); }
  }, [user?.id, configured]); // eslint-disable-line react-hooks/exhaustive-deps

  // Signed in: load every page's code in the background, so a deploy cannot force a full reload on a menu click.
  useEffect(() => { if (user?.id) preloadAllPages(); }, [user?.id]);

  const isDark = theme === 'dark';

  // Show loading while checking auth
  if (authLoading && configured) {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh',
        background: isDark ? '#0F172A' : '#F5F7FA', flexDirection: 'column', gap: 16,
      }}>
        <div style={{
          width: 36, height: 36,
          border: `3px solid ${C.primary}`, borderTopColor: 'transparent',
          borderRadius: '50%', animation: 'spin 0.8s linear infinite',
        }} />
        <p style={{ color: isDark ? '#94A3B8' : C.text2, fontSize: 13, fontFamily: 'Poppins, sans-serif' }}>
          Loading…
        </p>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  // Show auth page if Supabase is configured but user isn't logged in
  if (configured && !user) {
    return <AuthPage />;
  }

  // Signed in with a password someone else set: choose a new one first.
  if (configured && user && profile?.mustChangePassword) {
    return <ForcePasswordChange />;
  }

  // Dashboard / Projects show the connection state while the project list loads.
  const portfolio = (mode: 'dashboard' | 'projects') => (projectsLoading && !projects.length && !error ? (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', flexDirection: 'column', gap: 16 }}>
      <div style={{ width: 36, height: 36, border: `3px solid ${C.primary}`, borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      <p style={{ color: isDark ? '#94A3B8' : C.text2, fontSize: 13 }}>Loading projects…</p>
    </div>
  ) : error && !projects.length ? (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', flexDirection: 'column', gap: 8 }}>
      <p style={{ color: C.red, fontWeight: 600, fontSize: 16 }}>Connection Error</p>
      <p style={{ color: isDark ? '#94A3B8' : C.text2, fontSize: 13 }}>{error}</p>
      <p style={{ color: isDark ? '#64748B' : C.text3, fontSize: 13 }}>
        {configured ? 'Check your Supabase configuration.' : 'Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local'}
      </p>
    </div>
  ) : (
    <Dashboard mode={mode} />
  ));

  const bg = isDark ? '#0F172A' : C.bg;
  const toastBg = isDark ? '#1E293B' : C.white;
  const toastColor = isDark ? '#F1F5F9' : C.text;
  const toastBorder = isDark ? '#334155' : C.border;

  return (
    <div style={{ height: '100vh', background: bg, fontFamily: 'Poppins, sans-serif', overflow: 'hidden' }}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={portfolio('dashboard')} />
          <Route path="one-page" element={<OnePageGuard>{page(<OnePagePage />)}</OnePageGuard>} />
          <Route path="one-page/:projectId" element={<OnePageGuard>{page(<OnePagePage />)}</OnePageGuard>} />
          <Route path="external-status" element={<OnePageGuard>{page(<ExternalStatusPage />)}</OnePageGuard>} />
          <Route path="external-status/:projectId" element={<OnePageGuard>{page(<ExternalStatusPage />)}</OnePageGuard>} />
          <Route path="budget" element={<BudgetGuard>{page(<BudgetControlPage />)}</BudgetGuard>} />
          <Route path="methodology" element={page(<MethodologyPage />)} />
          <Route path="notifications" element={<BudgetGuard>{page(<NotificationsPage />)}</BudgetGuard>} />
          <Route path="projects" element={portfolio('projects')} />
          <Route path="projects/:projectId/*" element={page(<ProjectPage />)} />
          <Route path="my-tasks" element={page(<MyTasksPage />)} />
          <Route path="timesheet" element={page(<PageBody><TimesheetModal inline onClose={noop} /></PageBody>)} />
          {/* One route so the list stays mounted while the edit dialog opens and closes. Team Leads see their team. */}
          <Route path="team/employees" element={page(<EmployeesPage />)} />
          <Route path="admin/users/:userId?" element={<UsersGuard>{page(<UsersPage />)}</UsersGuard>} />
          <Route path="admin" element={<AdminOnly />}>
            <Route index element={<Navigate to="/admin/users" replace />} />
            <Route path="settings/*" element={page(<SettingsLayout />)} />
            <Route path="email-logs" element={page(<div style={{ height: '100%', overflowY: 'auto' }}><EmailLogsPage /></div>)} />
            <Route path="system-notes" element={page(<PageBody><SystemNotesModal inline onClose={noop} /></PageBody>)} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>

      {dataLoading && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 450, cursor: 'wait' }}>
          <div style={{ position: 'absolute', inset: 0, background: isDark ? 'rgba(15,23,42,0.24)' : 'rgba(255,255,255,0.20)' }} />
          <div style={{
            position: 'absolute',
            right: 16,
            bottom: 16,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 12px',
            borderRadius: 999,
            background: isDark ? '#1E293B' : '#FFFFFF',
            border: `1px solid ${isDark ? '#334155' : C.border}`,
            boxShadow: C.shadow2,
            pointerEvents: 'none',
          }}>
            <div style={{
              width: 14,
              height: 14,
              border: `2px solid ${C.primary}`,
              borderTopColor: 'transparent',
              borderRadius: '50%',
              animation: 'spin 0.8s linear infinite',
            }} />
            <span style={{
              fontSize: 13,
              fontWeight: 600,
              color: isDark ? '#E2E8F0' : C.text2,
              fontFamily: 'Poppins, sans-serif',
            }}>
              Saving...
            </span>
          </div>
        </div>
      )}

      <Toaster
        position="bottom-right"
        toastOptions={{
          style: {
            fontFamily: 'Poppins, sans-serif',
            fontSize: 13,
            background: toastBg,
            color: toastColor,
            border: `1px solid ${toastBorder}`,
            borderRadius: 12,
            boxShadow: C.shadow2,
          },
          success: { iconTheme: { primary: C.green,   secondary: '#fff' } },
          error:   { iconTheme: { primary: C.red,     secondary: '#fff' } },
        }}
      />

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        * { box-sizing: border-box; }
        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-track { background: ${isDark ? '#0F172A' : C.bg}; }
        ::-webkit-scrollbar-thumb { background: ${isDark ? '#334155' : C.border2}; border-radius: 3px; }
        input[type="date"] { color-scheme: ${isDark ? 'dark' : 'light'}; }
        input[type="number"]::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
      `}</style>
    </div>
  );
}
