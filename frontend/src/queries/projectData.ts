import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { activityApi, issueApi, projectEnvironmentApi, projectLessonsApi, riskApi } from '../services/api';
import type { Activity, Issue, ProjectEnvironment, ProjectLessonLearned, Risk } from '../types';
import { queryClient } from './client';

/**
 * Data that belongs to one project, moving here from the Zustand store one type at a time.
 * Every key starts with ['project', projectId], so removeQueries({ queryKey: ['project', id] }) drops all of a project's data.
 * Saves are useMutation calls: App shows the "Saving…" overlay while any of them runs (useIsMutating), as the store did.
 */
export const projectKey = (projectId: string) => ['project', projectId] as const;

interface ListApi<T> {
  getByProject: (projectId: string) => Promise<{ data: T[] }>;
  create: (row: Partial<T>) => Promise<{ data: T }>;
  update: (id: string, row: Partial<T>) => Promise<{ data: T }>;
  remove: (id: string) => Promise<unknown>;
}

/** Query + create / update / delete for one per-project list. New rows go first or last, as the store did. */
function projectList<T extends { id: string }>(name: string, api: ListApi<T>, newRowsAt: 'start' | 'end') {
  const key = (projectId: string) => [...projectKey(projectId), name] as const;
  const fetchList = async (projectId: string) => (await api.getByProject(projectId)).data;

  const useList = (projectId: string) => useQuery({ queryKey: key(projectId), queryFn: () => fetchList(projectId), enabled: !!projectId });
  /** Load in the background (e.g. when a project opens) so the tab shows at once. */
  const prefetch = (projectId: string) => queryClient.prefetchQuery({ queryKey: key(projectId), queryFn: () => fetchList(projectId) });
  /** The list for code outside a component (exports, after a bulk copy): cached while fresh; fresh=true reloads. */
  const fetch = (projectId: string, fresh = false) =>
    queryClient.fetchQuery({ queryKey: key(projectId), queryFn: () => fetchList(projectId), ...(fresh ? { staleTime: 0 } : {}) });

  const useMutations = (projectId: string) => {
    const qc = useQueryClient();
    const patch = (fn: (list: T[]) => T[]) => qc.setQueryData<T[]>(key(projectId), (list) => fn(list ?? []));
    const create = useMutation({
      mutationFn: async (row: Partial<T>) => (await api.create(row)).data,
      onSuccess: (row) => patch((list) => (newRowsAt === 'start' ? [row, ...list] : [...list, row])),
    });
    const update = useMutation({
      mutationFn: async ({ id, row }: { id: string; row: Partial<T> }) => (await api.update(id, row)).data,
      onSuccess: (row) => patch((list) => list.map((item) => (item.id === row.id ? row : item))),
    });
    const remove = useMutation({
      mutationFn: async (id: string) => { await api.remove(id); return id; },
      onSuccess: (id) => patch((list) => list.filter((item) => item.id !== id)),
    });
    return {
      create: create.mutateAsync,
      update: (id: string, row: Partial<T>) => update.mutateAsync({ id, row }),
      remove: remove.mutateAsync,
    };
  };
  return { key, useList, prefetch, fetch, useMutations };
}

// ── Lessons learned ───────────────────────────────────────────
export const lessons = projectList<ProjectLessonLearned>('lessons', projectLessonsApi, 'start');

// ── Environments (Dev / Test / Prod …) ────────────────────────
export const environments = projectList<ProjectEnvironment>('environments', projectEnvironmentApi, 'end');

// ── Activities (meetings, deliveries, calls …) ─────────────────
export const activities = projectList<Activity>('activities', activityApi, 'start');

// ── Risks ─────────────────────────────────────────────────────
export const risks = projectList<Risk>('risks', riskApi, 'end');

// ── Issues ────────────────────────────────────────────────────
export const issues = projectList<Issue>('issues', issueApi, 'end');
