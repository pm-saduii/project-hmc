/**
 * useRolePermissions — what the current user may see and change, for the acting role and the open project.
 * Project screens follow the database rules (my_project_access): Sponsors read everything and change nothing;
 * staff write by their role in the project; Team Leads write in their team; Super Admins everywhere.
 */
import { useAuth } from '../contexts/AuthContext';
import { useStore } from '../store';
import { useProjectDetailAccess } from '../services/access';
import { getPermissionsByRole, type RolePermissions, USER_SCREEN_IDS, type ScreenAccessLevel } from '../constants/rolePermissions';

export function useRolePermissions(): RolePermissions & {
  isTabVisible: (tabId: string) => boolean;
  getScreenAccess: (screenId: string) => ScreenAccessLevel;
  getMaskedAmount: (amount: number) => number;
  /** Acting as Project Sponsor: view only everywhere. */
  readOnly: boolean;
} {
  const { profile } = useAuth();
  const role = profile?.role;
  const activeProjectId = useStore((s) => s.activeProject?.id);
  const access = useProjectDetailAccess(activeProjectId);
  const base = getPermissionsByRole(role);
  const isAdmin = role === 'admin';
  const readOnly = role === 'sponsor' || role === 'client';
  const seesMoney = isAdmin || role === 'sponsor' || (activeProjectId ? !!access?.canViewBudget : role === 'team_lead');

  const getScreenAccess = (screenId: string): ScreenAccessLevel => {
    if (isAdmin) return 'full';
    // Inside a project, "portfolio-overview" is the project's own settings: Super Admin, the team's lead, the PM.
    if (screenId === 'portfolio-overview' && activeProjectId && access && !readOnly) return access.canManage ? 'full' : 'read';
    // Portfolio: creating projects is for Super Admins and Team Leads; others read it.
    if (screenId === 'portfolio-overview') return base.canViewPortfolioOverview ? (role === 'team_lead' ? 'full' : 'read') : 'hidden';
    if (!base.visibleProjectTabs.includes(screenId)) return 'hidden';
    if (screenId === 'ms' && !seesMoney) return 'hidden';
    if (readOnly) return 'read';
    if (!activeProjectId) return 'full';
    return access?.write[screenId] ? 'full' : 'read';
  };
  const visibleProjectTabs = USER_SCREEN_IDS.filter((id) => id !== 'portfolio-overview' && getScreenAccess(id) !== 'hidden');

  return {
    ...base,
    maskFinancialAmounts: !seesMoney,
    visibleProjectTabs,
    canViewPortfolioOverview: getScreenAccess('portfolio-overview') !== 'hidden',
    isTabVisible: (tabId: string) => getScreenAccess(tabId) !== 'hidden',
    getScreenAccess,
    getMaskedAmount: (amount: number) => (seesMoney ? amount : 0),
    readOnly,
  };
}
