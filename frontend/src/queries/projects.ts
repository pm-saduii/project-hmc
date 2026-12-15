import { useMutation, useQuery } from '@tanstack/react-query';
import { projectApi } from '../services/api';
import type { Project } from '../types';
import { compareProjectCode } from '../utils';
import { useStore } from '../store';
import { errorText, queryClient } from './client';

/**
 * The projects the user can open (RLS), kept in project-code order: every page, menu and dropdown lists them that way.
 * Screens only read the list. It is loaded on purpose (fetchProjects) after sign-in once the user's memberships are
 * linked, after a role switch, and on realtime changes, so no screen loads it too early with missing projects.
 */
export const projectsKey = ['projects'] as const;
const NO_PROJECTS: Project[] = [];
const loadProjects = async () => [...(await projectApi.getAll()).data].sort(compareProjectCode);
const projectsQuery = { queryKey: projectsKey, queryFn: loadProjects, enabled: false } as const;

/** Load (or reload) the list. Calls while a load runs share it. Errors show through useProjectsState. */
export const fetchProjects = () =>
  queryClient.fetchQuery({ queryKey: projectsKey, queryFn: loadProjects, staleTime: 0 }).then(() => undefined, () => undefined);

export const useProjects = () => useQuery(projectsQuery).data ?? NO_PROJECTS;

/** List plus load state, for screens that show "Loading projects…" or a connection error. */
export function useProjectsState() {
  const q = useQuery(projectsQuery);
  return { projects: q.data ?? NO_PROJECTS, loading: q.isFetching, error: q.error ? errorText(q.error) : null };
}

const patch = (fn: (list: Project[]) => Project[]) =>
  queryClient.setQueryData<Project[]>(projectsKey, (list) => fn(list ?? []).sort(compareProjectCode));

export function useProjectMutations() {
  const create = useMutation({
    mutationFn: async (p: Partial<Project>) => (await projectApi.create(p)).data,
    onSuccess: (project) => patch((list) => [...list, project]),
  });
  const update = useMutation({
    mutationFn: async ({ id, p }: { id: string; p: Partial<Project> }) => (await projectApi.update(id, p)).data,
    onSuccess: (project) => {
      patch((list) => list.map((x) => (x.id === project.id ? project : x)));
      const { activeProject, setActiveProject } = useStore.getState();
      if (activeProject?.id === project.id) setActiveProject(project);
    },
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { await projectApi.remove(id); return id; },
    onSuccess: (id) => {
      patch((list) => list.filter((x) => x.id !== id));
      queryClient.removeQueries({ queryKey: ['project', id] }); // its data cached by React Query
      void queryClient.invalidateQueries({ queryKey: ['milestones', 'all'] });
      void queryClient.invalidateQueries({ queryKey: ['tasks', 'all'] });
      const { activeProject, setActiveProject } = useStore.getState();
      if (activeProject?.id === id) setActiveProject(null);
    },
  });
  return {
    createProject: create.mutateAsync,
    updateProject: async (id: string, p: Partial<Project>) => { await update.mutateAsync({ id, p }); },
    deleteProject: async (id: string) => { await remove.mutateAsync(id); },
  };
}
