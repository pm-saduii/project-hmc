/**
 * What the signed-in user may do, per project — computed by the database (the same functions the
 * row-level security uses), so the screens and the rules never disagree.
 */
import React from 'react';
import { supabase } from './supabase';
import type { ProjectRole, UserRole } from '../types';

export interface ProjectAccess {
  projectId: string;
  projectRole: ProjectRole | 'client' | null;
  canManage: boolean;
  canViewBudget: boolean;
  canEditBudget: boolean;
  isTeamLead: boolean;
}

let cache: Promise<Map<string, ProjectAccess>> | null = null;
const listeners = new Set<() => void>();

/** Access to every project the user can read (one call, cached until the role changes). */
export function loadProjectsAccess(): Promise<Map<string, ProjectAccess>> {
  if (!cache) {
    cache = (async () => {
      const { data, error } = await supabase.rpc('my_projects_access');
      if (error) { cache = null; return new Map(); }
      return new Map(((data || []) as Record<string, unknown>[]).map((r) => [String(r.project_id), {
        projectId: String(r.project_id),
        projectRole: (r.project_role as ProjectAccess['projectRole']) ?? null,
        canManage: !!r.can_manage, canViewBudget: !!r.can_view_budget, canEditBudget: !!r.can_edit_budget, isTeamLead: !!r.is_team_lead,
      }]));
    })();
  }
  return cache;
}

/** Forget cached access (after switching role, signing in/out or changing members). */
export function clearProjectsAccess(): void {
  cache = null;
  listeners.forEach((fn) => fn());
}

export function useProjectsAccess(): Map<string, ProjectAccess> | null {
  const [map, setMap] = React.useState<Map<string, ProjectAccess> | null>(null);
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => { const fn = () => setTick((t) => t + 1); listeners.add(fn); return () => { listeners.delete(fn); }; }, []);
  React.useEffect(() => {
    let alive = true;
    void loadProjectsAccess().then((m) => { if (alive) setMap(m); });
    return () => { alive = false; };
  }, [tick]);
  return map;
}

export function useProjectAccess(projectId: string | null | undefined): ProjectAccess | null {
  const map = useProjectsAccess();
  if (!projectId || !map) return null;
  return map.get(projectId) || { projectId, projectRole: null, canManage: false, canViewBudget: false, canEditBudget: false, isTeamLead: false };
}

/** Can write this screen of the project (database rule). */
export async function canWriteScreen(projectId: string, screen: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('can_access_project_screen', { p_project_id: projectId, p_screen: screen, p_action: 'write' });
  return !error && data === true;
}

export const ROLE_LABEL: Record<UserRole, string> = {
  admin: 'Super Admin', team_lead: 'Team Lead', sponsor: 'Project Sponsor', member: 'Staff', client: 'Client',
};
export const PROJECT_ROLE_LABEL: Record<ProjectRole, string> = { pm: 'PM', advisor: 'Project Advisor', lead: 'Project Lead', member: 'Member' };

export interface ProjectDetailAccess {
  actingRole: UserRole | '';
  projectRole: ProjectAccess['projectRole'];
  canRead: boolean; canManage: boolean; canViewBudget: boolean; canEditBudget: boolean; isTeamLead: boolean;
  /** screen id → can write */
  write: Record<string, boolean>;
}
const detailCache = new Map<string, Promise<ProjectDetailAccess | null>>();
listeners.add(() => detailCache.clear());

/** Per-screen write access to one project (cached until the role changes). */
export function useProjectDetailAccess(projectId: string | null | undefined): ProjectDetailAccess | null {
  const [value, setValue] = React.useState<ProjectDetailAccess | null>(null);
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => { const fn = () => setTick((t) => t + 1); listeners.add(fn); return () => { listeners.delete(fn); }; }, []);
  React.useEffect(() => {
    setValue(null);
    if (!projectId) return;
    let alive = true;
    if (!detailCache.has(projectId)) {
      detailCache.set(projectId, (async () => {
        const { data, error } = await supabase.rpc('my_project_access', { p_project_id: projectId });
        if (error || !data) { detailCache.delete(projectId); return null; }
        const d = data as Record<string, unknown>;
        return {
          actingRole: (d.actingRole as UserRole) || '', projectRole: (d.projectRole as ProjectAccess['projectRole']) ?? null,
          canRead: !!d.canRead, canManage: !!d.canManage, canViewBudget: !!d.canViewBudget, canEditBudget: !!d.canEditBudget, isTeamLead: !!d.isTeamLead,
          write: (d.write as Record<string, boolean>) || {},
        };
      })());
    }
    void detailCache.get(projectId)!.then((v) => { if (alive) setValue(v); });
    return () => { alive = false; };
  }, [projectId, tick]);
  return value;
}
