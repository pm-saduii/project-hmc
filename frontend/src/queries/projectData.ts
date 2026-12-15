import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { activityApi, crApi, effortApi, issueApi, memberApi, milestoneApi, projectEnvironmentApi, projectProgressApi, projectLessonsApi, riskApi } from '../services/api';
import type { Activity, ChangeRequest, CRItem, Effort, Issue, Member, Milestone, ProjectEnvironment, ProjectProgressSnapshot, ProjectLessonLearned, Risk } from '../types';
import { queryClient } from './client';

/**
 * Data that belongs to one project, moving here from the Zustand store one type at a time.
 * Every key starts with ['project', projectId], so removeQueries({ queryKey: ['project', id] }) drops all of a project's data.
 * Saves are useMutation calls: App shows the "Saving…" overlay while any of them runs (useIsMutating), as the store did.
 */
export const projectKey = (projectId: string) => ['project', projectId] as const;

interface ListApi<T, In> {
  getByProject: (projectId: string) => Promise<{ data: T[] }>;
  create: (row: In) => Promise<{ data: T }>;
  update: (id: string, row: In) => Promise<{ data: T }>;
  remove: (id: string) => Promise<unknown>;
}

/** Query + create / update / delete for one per-project list. New rows go first or last, as the store did. */
/** In = what create / update take (defaults to Partial<T>; change requests also take their line items). onChange runs after every save. */
/** merge(saved, old) builds the cached row after an update (default: the saved row). */
function projectList<T extends { id: string }, In = Partial<T>>(name: string, api: ListApi<T, In>, newRowsAt: 'start' | 'end', onChange?: () => void, merge?: (saved: T, old: T) => T) {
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
    const patch = (fn: (list: T[]) => T[]) => { qc.setQueryData<T[]>(key(projectId), (list) => fn(list ?? [])); onChange?.(); };
    const create = useMutation({
      mutationFn: async (row: In) => (await api.create(row)).data,
      onSuccess: (row) => patch((list) => (newRowsAt === 'start' ? [row, ...list] : [...list, row])),
    });
    const update = useMutation({
      mutationFn: async ({ id, row }: { id: string; row: In }) => (await api.update(id, row)).data,
      onSuccess: (row) => patch((list) => list.map((item) => (item.id === row.id ? (merge ? merge(row, item) : row) : item))),
    });
    const remove = useMutation({
      mutationFn: async (id: string) => { await api.remove(id); return id; },
      onSuccess: (id) => patch((list) => list.filter((item) => item.id !== id)),
    });
    return {
      create: create.mutateAsync,
      update: (id: string, row: In) => update.mutateAsync({ id, row }),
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

// ── Change requests (with their line items) ───────────────────
export type CRWithItems = ChangeRequest & { items: CRItem[] };
export const changeRequests = projectList<CRWithItems, Partial<ChangeRequest> & { items?: Partial<CRItem>[] }>('change-requests', crApi, 'end');

// ── Milestones (billing) ──────────────────────────────────────
/** Every milestone the user can see (RLS): dashboard, portfolio and the notification bell. Saves in a project refresh it. */
const allMilestonesKey = ['milestones', 'all'] as const;
const fetchAllMilestones = async () => (await milestoneApi.getByProject()).data;
export const milestones = {
  ...projectList<Milestone>('milestones', milestoneApi, 'end', () => { void queryClient.invalidateQueries({ queryKey: allMilestonesKey }); }),
  allKey: allMilestonesKey,
  useAll: () => useQuery({ queryKey: allMilestonesKey, queryFn: fetchAllMilestones }),
  /** Only what is already loaded (no request): the notification bell. */
  useAllLoaded: () => useQuery({ queryKey: allMilestonesKey, queryFn: fetchAllMilestones, enabled: false }),
};

// ── Project members ───────────────────────────────────────────
export const members = projectList<Member>('members', memberApi, 'end');
const NO_MEMBERS: Member[] = [];
/** The project's member list (empty until loaded or with no project). */
export const useProjectMembers = (projectId: string | undefined) => members.useList(projectId ?? '').data ?? NO_MEMBERS;

// ── Effort (budget lines with man-days per month) ─────────────
// An update returns the line without its months, so the cached months stay.
const effortList = projectList<Effort>('efforts', effortApi, 'end', undefined, (saved, old) => ({ ...saved, monthly: old.monthly }));
// Pending debounced saves for monthly cells, keyed by "effortId|yyyy-MM".
const effortMonthlyTimers = new Map<string, number>();
export const efforts = {
  ...effortList,
  /** Show the new man-days at once; the save waits 600 ms per cell so typing "12.5" sends one request. */
  updateMonthly: (projectId: string, id: string, month: string, manday: number) => {
    queryClient.setQueryData<Effort[]>(effortList.key(projectId), (list) =>
      (list ?? []).map((e) => (e.id === id ? { ...e, monthly: { ...e.monthly, [month]: manday } } : e)));
    const timerKey = `${id}|${month}`;
    const pending = effortMonthlyTimers.get(timerKey);
    if (pending) window.clearTimeout(pending);
    effortMonthlyTimers.set(timerKey, window.setTimeout(async () => {
      effortMonthlyTimers.delete(timerKey);
      try {
        await effortApi.updateMonthly(id, month, manday);
      } catch (e) {
        toast.error(`Could not save effort: ${(e as Error).message}`);
        // Reload so the grid shows what is really stored.
        void queryClient.invalidateQueries({ queryKey: effortList.key(projectId) });
      }
    }, 600));
  },
};

// ── Progress snapshots (baseline vs actual % per date) ────────
// The API has one save (insert or update by id), so it is mapped onto create / update.
const snapshotList = projectList<ProjectProgressSnapshot>('progress-snapshots', {
  getByProject: projectProgressApi.getByProject,
  create: projectProgressApi.save,
  update: (id, row) => projectProgressApi.save({ ...row, id }),
  remove: projectProgressApi.remove,
}, 'end');
export const progressSnapshots = {
  ...snapshotList,
  useMutations: (projectId: string) => {
    const { create, update, remove } = snapshotList.useMutations(projectId);
    return { save: (s: Partial<ProjectProgressSnapshot>) => (s.id ? update(s.id, s) : create(s)), remove };
  },
};
