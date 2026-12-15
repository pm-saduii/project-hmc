import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { projectLessonsApi } from '../services/api';
import type { ProjectLessonLearned } from '../types';

/**
 * Data that belongs to one project, moving here from the Zustand store one type at a time.
 * Every key starts with ['project', projectId], so removeQueries({ queryKey: ['project', id] }) drops all of a project's data.
 * Saves are useMutation calls: App shows the "Saving…" overlay while any of them runs (useIsMutating), as the store did.
 */
export const projectKey = (projectId: string) => ['project', projectId] as const;

// ── Lessons learned ───────────────────────────────────────────
export const lessonsKey = (projectId: string) => [...projectKey(projectId), 'lessons'] as const;

export const useProjectLessons = (projectId: string) => useQuery({
  queryKey: lessonsKey(projectId),
  queryFn: async () => (await projectLessonsApi.getByProject(projectId)).data,
  enabled: !!projectId,
});

export function useLessonMutations(projectId: string) {
  const qc = useQueryClient();
  const patch = (fn: (list: ProjectLessonLearned[]) => ProjectLessonLearned[]) =>
    qc.setQueryData<ProjectLessonLearned[]>(lessonsKey(projectId), (list) => fn(list ?? []));
  const create = useMutation({
    mutationFn: async (lesson: Partial<ProjectLessonLearned>) => (await projectLessonsApi.create(lesson)).data,
    onSuccess: (row) => patch((list) => [row, ...list]),
  });
  const update = useMutation({
    mutationFn: async ({ id, lesson }: { id: string; lesson: Partial<ProjectLessonLearned> }) => (await projectLessonsApi.update(id, lesson)).data,
    onSuccess: (row) => patch((list) => list.map((item) => (item.id === row.id ? row : item))),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { await projectLessonsApi.remove(id); return id; },
    onSuccess: (id) => patch((list) => list.filter((item) => item.id !== id)),
  });
  return {
    createLesson: create.mutateAsync,
    updateLesson: (id: string, lesson: Partial<ProjectLessonLearned>) => update.mutateAsync({ id, lesson }),
    deleteLesson: remove.mutateAsync,
  };
}
