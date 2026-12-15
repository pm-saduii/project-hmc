import { create } from 'zustand';
import type { Project } from '../types';
import { projectApi } from '../services/api';
import { compareProjectCode } from '../utils';
import { queryClient } from '../queries/client';

interface Store {
  _pendingMutationCount: number;
  projects: Project[];
  projectsLoading: boolean;
  activeProject: Project | null;
  dataLoading: boolean;
  error: string | null;

  fetchProjects: () => Promise<void>;
  createProject: (p: Partial<Project>) => Promise<Project>;
  updateProject: (id: string, p: Partial<Project>) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  setActiveProject: (p: Project | null) => void;
}

let projectsRequest: Promise<void> | null = null;

export const useStore = create<Store>((set, get) => ({
  // Track pending save/delete operations globally for minimal UI loading state.
  _pendingMutationCount: 0,
  projects: [], projectsLoading: false, activeProject: null,
  dataLoading: false, error: null,

  // ── Projects ───────────────────────────────────────────────────────────────
  fetchProjects: async () => {
    // Callers that ask while a request is running share it instead of starting another.
    if (projectsRequest) return projectsRequest;
    set({ projectsLoading: true, error: null });
    projectsRequest = (async () => {
      // Kept in project-code order: every page, menu and dropdown lists projects in this order.
      try { set({ projects: [...(await projectApi.getAll()).data].sort(compareProjectCode), projectsLoading: false }); }
      catch (e) { set({ error: (e as Error).message, projectsLoading: false }); }
      finally { projectsRequest = null; }
    })();
    return projectsRequest;
  },
  createProject: async (p) => {
    set((s: any) => ({ _pendingMutationCount: (s._pendingMutationCount || 0) + 1, dataLoading: true }));
    try {
      const res = await projectApi.create(p);
      set(s => ({ projects: [...s.projects, res.data].sort(compareProjectCode) }));
      return res.data;
    } finally {
      set((s: any) => {
        const next = Math.max(0, (s._pendingMutationCount || 1) - 1);
        return { _pendingMutationCount: next, dataLoading: next > 0 };
      });
    }
  },
  updateProject: async (id, p) => {
    set((s: any) => ({ _pendingMutationCount: (s._pendingMutationCount || 0) + 1, dataLoading: true }));
    try {
      const res = await projectApi.update(id, p);
      set(s => ({ projects: s.projects.map(x => x.id === id ? res.data : x).sort(compareProjectCode), activeProject: s.activeProject?.id === id ? res.data : s.activeProject }));
    } finally {
      set((s: any) => {
        const next = Math.max(0, (s._pendingMutationCount || 1) - 1);
        return { _pendingMutationCount: next, dataLoading: next > 0 };
      });
    }
  },
  deleteProject: async (id) => {
    set((s: any) => ({ _pendingMutationCount: (s._pendingMutationCount || 0) + 1, dataLoading: true }));
    try {
      await projectApi.remove(id);
      queryClient.removeQueries({ queryKey: ['project', id] }); // its data cached by React Query
      void queryClient.invalidateQueries({ queryKey: ['milestones', 'all'] });
      void queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] });
      set(s => ({
        projects: s.projects.filter(p => p.id !== id),
        activeProject: s.activeProject?.id === id ? null : s.activeProject,
      }));
    } finally {
      set((s: any) => {
        const next = Math.max(0, (s._pendingMutationCount || 1) - 1);
        return { _pendingMutationCount: next, dataLoading: next > 0 };
      });
    }
  },
  setActiveProject: (p) => set({ activeProject: p }),
}));
