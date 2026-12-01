/**
 * Role-based permissions configuration
 * Centralized configuration for controlling visibility and access by user role
 */

export type UserRole = 'admin' | 'team_lead' | 'sponsor' | 'member' | 'client';

export interface RolePermissions {
  /** Tab IDs that this role can see in ProjectDetail */
  visibleProjectTabs: string[];
  
  /** Whether to mask financial amounts (show as 0) */
  maskFinancialAmounts: boolean;
  
  /** Whether to show Portfolio Overview tab on Dashboard */
  canViewPortfolioOverview: boolean;
}
export type ScreenAccessLevel = 'hidden' | 'read' | 'full';
export type UserScreenPermissions = Record<string, ScreenAccessLevel>;

export const USER_SCREEN_OPTIONS = [
  { id: 'portfolio-overview', label: 'Portfolio Overview' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'summary', label: 'Summary' },
  { id: 'members', label: 'Members' },
  { id: 'ms', label: 'Milestones' },
  { id: 'effort', label: 'Effort' },
  { id: 'checklists', label: 'Checklist' },
  { id: 'lessons', label: 'Lessons Learned' },
  { id: 'cr', label: 'Change Request' },
  { id: 'issues', label: 'Issues' },
  { id: 'risks', label: 'Risks' },
  { id: 'activities', label: 'Activities' },
  { id: 'env', label: 'Program URL' },
  { id: 'onepage', label: 'One Page' },
] as const;

export const USER_SCREEN_IDS = USER_SCREEN_OPTIONS.map((screen) => screen.id);

const ALL_TABS = ['tasks', 'summary', 'members', 'ms', 'effort', 'checklists', 'lessons', 'cr', 'issues', 'risks', 'activities', 'env', 'onepage', 'report'];

/** Screens each acting role sees. What they may change in a project comes from the database (role in the project). */
export const ROLE_PERMISSIONS: Record<UserRole, RolePermissions> = {
  admin: { visibleProjectTabs: ALL_TABS, maskFinancialAmounts: false, canViewPortfolioOverview: true },
  // Team Lead: everything of their team's projects
  team_lead: { visibleProjectTabs: ALL_TABS, maskFinancialAmounts: false, canViewPortfolioOverview: true },
  // Project Sponsor: every project, view only
  sponsor: { visibleProjectTabs: ALL_TABS, maskFinancialAmounts: false, canViewPortfolioOverview: true },
  // Staff: their projects; Milestones only with "can view budget" in that project
  member: { visibleProjectTabs: ALL_TABS, maskFinancialAmounts: true, canViewPortfolioOverview: true },
  client: {
    visibleProjectTabs: ['tasks', 'summary', 'members', 'checklists', 'lessons', 'cr', 'issues', 'risks', 'activities', 'env'],
    maskFinancialAmounts: true,
    canViewPortfolioOverview: false,
  },
};

/**
 * Get permissions for a specific role
 * @param role - The user's role
 * @returns Role permissions, defaults to most restrictive (client) if role is unknown
 */
export function getPermissionsByRole(role?: string): RolePermissions {
  if (role && role in ROLE_PERMISSIONS) {
    return ROLE_PERMISSIONS[role as UserRole];
  }
  // Default to most restrictive permissions
  return ROLE_PERMISSIONS.client;
}

/**
 * Check if a tab is visible for a specific role
 * @param tabId - The tab ID to check
 * @param role - The user's role
 * @returns true if the tab should be visible
 */
export function isTabVisible(tabId: string, role?: string): boolean {
  const permissions = getPermissionsByRole(role);
  return permissions.visibleProjectTabs.includes(tabId);
}

/**
 * Format amount based on role permissions
 * @param amount - The amount to format
 * @param role - The user's role
 * @returns 0 if maskFinancialAmounts is true, otherwise returns original amount
 */
export function getMaskedAmount(amount: number, role?: string): number {
  const permissions = getPermissionsByRole(role);
  return permissions.maskFinancialAmounts ? 0 : amount;
}
