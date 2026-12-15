import { create } from 'zustand';
import type { Project, Task, ProjectProgressSnapshot, MasterCode, Note } from '../types';
import { projectApi, taskApi, projectProgressApi, masterCodeApi, noteApi } from '../services/api';
import { loadEffortItems, toStandardLines } from '../services/effortItems';
import { DEFAULT_STANDARD_LINES, setStandardLines, type StandardLine } from '../utils/budgetControl';
import { compareProjectCode } from '../utils';
import { queryClient } from '../queries/client';

interface Store {
  _pendingMutationCount: number;
  projects: Project[];
  projectsLoading: boolean;
  activeProject: Project | null;
  tasks: Task[];
  notes: Note[];
  projectProgressSnapshots: ProjectProgressSnapshot[];
  masterCodes: MasterCode[];
  /** Effort items (Budget Control lines) from Settings › Effort Items. */
  effortLines: StandardLine[];
  dataLoading: boolean;
  error: string | null;

  fetchProjects: () => Promise<void>;
  fetchMasterCodes: () => Promise<boolean>;
  fetchEffortLines: () => Promise<void>;
  createMasterCode: (code: Partial<MasterCode>) => Promise<MasterCode>;
  updateMasterCode: (id: string, code: Partial<MasterCode>) => Promise<MasterCode>;
  deleteMasterCode: (id: string) => Promise<void>;
  createProject: (p: Partial<Project>) => Promise<Project>;
  updateProject: (id: string, p: Partial<Project>) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  setActiveProject: (p: Project | null) => void;

  fetchTasks:      (pid?: string) => Promise<void>;
  createTask:      (t: Partial<Task>) => Promise<void>;
  updateTask:      (id: string, t: Partial<Task>) => Promise<void>;
  reorderTasks:    (projectId: string, orderedIds: string[]) => Promise<void>;
  deleteTask:      (id: string) => Promise<void>;









  fetchNotes: () => Promise<void>;
  createNote: (note: Partial<Note>) => Promise<Note>;
  updateNote: (id: string, note: Partial<Note>) => Promise<Note>;
  deleteNote: (id: string) => Promise<void>;


  fetchProjectProgressSnapshots: (pid: string) => Promise<void>;
  saveProjectProgressSnapshot: (snapshot: Partial<ProjectProgressSnapshot>) => Promise<ProjectProgressSnapshot>;
  deleteProjectProgressSnapshot: (id: string) => Promise<void>;
}

let projectsRequest: Promise<void> | null = null;

export const useStore = create<Store>((set, get) => ({
  // Track pending save/delete operations globally for minimal UI loading state.
  _pendingMutationCount: 0,
  projects: [], projectsLoading: false, activeProject: null,
  tasks: [],
  projectProgressSnapshots: [], masterCodes: [],
  effortLines: DEFAULT_STANDARD_LINES,
  notes: [],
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
  fetchMasterCodes: async () => {
    try {
      set({ masterCodes: (await masterCodeApi.getAll()).data });
      return true;
    } catch (e) {
      set({ error: (e as Error).message });
      return false;
    }
  },
  fetchEffortLines: async () => {
    try {
      const lines = toStandardLines(await loadEffortItems());
      setStandardLines(lines);
      set({ effortLines: lines.length ? lines : DEFAULT_STANDARD_LINES });
    } catch {
      // Table not created yet (migration pending) or offline: keep the built-in lines.
      setStandardLines(DEFAULT_STANDARD_LINES);
      set({ effortLines: DEFAULT_STANDARD_LINES });
    }
  },
  createMasterCode: async (code) => {
    const res = await masterCodeApi.create(code);
    set((s) => ({ masterCodes: [...s.masterCodes, res.data] }));
    return res.data;
  },
  updateMasterCode: async (id, code) => {
    const res = await masterCodeApi.update(id, code);
    set((s) => ({ masterCodes: s.masterCodes.map((item) => item.id === id ? res.data : item) }));
    return res.data;
  },
  deleteMasterCode: async (id) => {
    await masterCodeApi.remove(id);
    set((s) => ({ masterCodes: s.masterCodes.filter((item) => item.id !== id) }));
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
      set(s => ({
        projects: s.projects.filter(p => p.id !== id),
        activeProject: s.activeProject?.id === id ? null : s.activeProject,
        tasks: s.tasks.filter(item => item.projectId !== id),
        projectProgressSnapshots: s.projectProgressSnapshots.filter(item => item.projectId !== id),
      }));
    } finally {
      set((s: any) => {
        const next = Math.max(0, (s._pendingMutationCount || 1) - 1);
        return { _pendingMutationCount: next, dataLoading: next > 0 };
      });
    }
  },
  setActiveProject: (p) => set({ activeProject: p, tasks: [] }),

  // ── Notes ──────────────────────────────────────────────────────────────────
  fetchNotes: async () => {
    try { set({ notes: (await noteApi.getAll()).data }); }
    catch (e) { set({ error: (e as Error).message }); }
  },
  createNote: async (note) => {
    set((s: any) => ({ _pendingMutationCount: (s._pendingMutationCount || 0) + 1, dataLoading: true }));
    try {
      const res = await noteApi.create(note);
      set((s) => ({ notes: [...s.notes, res.data].sort((a, b) => String(a.id).localeCompare(String(b.id))) }));
      return res.data;
    } finally {
      set((s: any) => {
        const next = Math.max(0, (s._pendingMutationCount || 1) - 1);
        return { _pendingMutationCount: next, dataLoading: next > 0 };
      });
    }
  },
  updateNote: async (id, note) => {
    set((s: any) => ({ _pendingMutationCount: (s._pendingMutationCount || 0) + 1, dataLoading: true }));
    try {
      const res = await noteApi.update(id, note);
      set((s) => ({ notes: s.notes.map((item) => (item.id === id ? res.data : item)).sort((a, b) => String(a.id).localeCompare(String(b.id))) }));
      return res.data;
    } finally {
      set((s: any) => {
        const next = Math.max(0, (s._pendingMutationCount || 1) - 1);
        return { _pendingMutationCount: next, dataLoading: next > 0 };
      });
    }
  },
  deleteNote: async (id) => {
    set((s: any) => ({ _pendingMutationCount: (s._pendingMutationCount || 0) + 1, dataLoading: true }));
    try {
      await noteApi.remove(id);
      set((s) => ({ notes: s.notes.filter((item) => item.id !== id) }));
    } finally {
      set((s: any) => {
        const next = Math.max(0, (s._pendingMutationCount || 1) - 1);
        return { _pendingMutationCount: next, dataLoading: next > 0 };
      });
    }
  },

  // ── Tasks ──────────────────────────────────────────────────────────────────
  fetchTasks: async (pid?: string) => {
    try { set({ tasks: (await taskApi.getByProject(pid)).data }); }
    catch (e) { set({ error: (e as Error).message }); }
  },
  createTask: async (t) => {
    set((s: any) => ({ _pendingMutationCount: (s._pendingMutationCount || 0) + 1, dataLoading: true }));
    try {
      const r = await taskApi.create(t);
      set({ tasks: r.allTasks ?? get().tasks });
    } finally {
      set((s: any) => {
        const next = Math.max(0, (s._pendingMutationCount || 1) - 1);
        return { _pendingMutationCount: next, dataLoading: next > 0 };
      });
    }
  },
  updateTask: async (id, t) => {
    set((s: any) => ({ _pendingMutationCount: (s._pendingMutationCount || 0) + 1, dataLoading: true }));
    try {
      const r = await taskApi.update(id, t);
      set({ tasks: r.allTasks ?? get().tasks });
    } finally {
      set((s: any) => {
        const next = Math.max(0, (s._pendingMutationCount || 1) - 1);
        return { _pendingMutationCount: next, dataLoading: next > 0 };
      });
    }
  },
  reorderTasks: async (projectId, orderedIds) => {
    set((s: any) => ({ _pendingMutationCount: (s._pendingMutationCount || 0) + 1, dataLoading: true }));
    try {
      const r = await taskApi.reorderSiblings(projectId, orderedIds);
      set({ tasks: r.allTasks ?? get().tasks });
    } finally {
      set((s: any) => {
        const next = Math.max(0, (s._pendingMutationCount || 1) - 1);
        return { _pendingMutationCount: next, dataLoading: next > 0 };
      });
    }
  },
  deleteTask: async (id)    => {
    set((s: any) => ({ _pendingMutationCount: (s._pendingMutationCount || 0) + 1, dataLoading: true }));
    try {
      const r = await taskApi.remove(id);
      set({ tasks: r.allTasks ?? get().tasks });
    } finally {
      set((s: any) => {
        const next = Math.max(0, (s._pendingMutationCount || 1) - 1);
        return { _pendingMutationCount: next, dataLoading: next > 0 };
      });
    }
  },









  fetchProjectProgressSnapshots: async (pid: string) => {
    try { set({ projectProgressSnapshots: (await projectProgressApi.getByProject(pid)).data }); }
    catch (e) { set({ error: (e as Error).message }); }
  },
  saveProjectProgressSnapshot: async (snapshot) => {
    set((s: any) => ({ _pendingMutationCount: (s._pendingMutationCount || 0) + 1, dataLoading: true }));
    try {
      const res = await projectProgressApi.save(snapshot);
      set(s => ({
        projectProgressSnapshots: snapshot.id
          ? s.projectProgressSnapshots.map(x => x.id === snapshot.id ? res.data : x)
          : [...s.projectProgressSnapshots, res.data],
      }));
      return res.data;
    } finally {
      set((s: any) => {
        const next = Math.max(0, (s._pendingMutationCount || 1) - 1);
        return { _pendingMutationCount: next, dataLoading: next > 0 };
      });
    }
  },
  deleteProjectProgressSnapshot: async (id) => {
    set((s: any) => ({ _pendingMutationCount: (s._pendingMutationCount || 0) + 1, dataLoading: true }));
    try {
      await projectProgressApi.remove(id);
      set(s => ({ projectProgressSnapshots: s.projectProgressSnapshots.filter(x => x.id !== id) }));
    } finally {
      set((s: any) => {
        const next = Math.max(0, (s._pendingMutationCount || 1) - 1);
        return { _pendingMutationCount: next, dataLoading: next > 0 };
      });
    }
  },
}));
