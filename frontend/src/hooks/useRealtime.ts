import { useEffect } from 'react';
import { supabase, isSupabaseConfigured } from '../services/supabase';
import { useStore } from '../store';
import { queryClient } from '../queries/client';
import { activities, changeRequests, efforts, issues, members, milestones, risks } from '../queries/projectData';

/**
 * Subscribe to Supabase Realtime changes for the active project.
 * Automatically refetches data when inserts/updates/deletes occur.
 */
export function useRealtimeSubscription(projectId: string | undefined) {
  const {
    fetchTasks,
    fetchProjects,
  } = useStore();

  useEffect(() => {
    if (!isSupabaseConfigured() || !projectId) return;

    // One save can change many rows (a task, its parents, WBS / sort order of its siblings, subtasks),
    // and every row is a separate event. Refetch once per table after the events stop (600 ms), and not
    // while this screen's own save is still running (it loads the fresh list itself) — otherwise dozens
    // of full reloads run at once and the Tasks page hangs.
    const timers = new Map<string, number>();
    const later = (key: string, run: () => unknown) => () => {
      window.clearTimeout(timers.get(key));
      const tick = () => {
        if ((useStore.getState() as unknown as { _pendingMutationCount?: number })._pendingMutationCount || queryClient.isMutating() > 0) {
          timers.set(key, window.setTimeout(tick, 600));
          return;
        }
        timers.delete(key);
        void Promise.resolve(run()).catch(() => undefined);
      };
      timers.set(key, window.setTimeout(tick, 600));
    };

    const channel = supabase
      .channel(`project-${projectId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tasks', filter: `project_id=eq.${projectId}` },
        later('tasks', () => fetchTasks(projectId))
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'members', filter: `project_id=eq.${projectId}` },
        later('members', () => queryClient.invalidateQueries({ queryKey: members.key(projectId) }))
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'milestones', filter: `project_id=eq.${projectId}` },
        later('milestones', () => Promise.all([
          queryClient.invalidateQueries({ queryKey: milestones.key(projectId) }),
          queryClient.invalidateQueries({ queryKey: milestones.allKey }),
        ]))
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'efforts', filter: `project_id=eq.${projectId}` },
        later('efforts', () => queryClient.invalidateQueries({ queryKey: efforts.key(projectId) }))
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'change_requests', filter: `project_id=eq.${projectId}` },
        later('crs', () => queryClient.invalidateQueries({ queryKey: changeRequests.key(projectId) }))
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'issues', filter: `project_id=eq.${projectId}` },
        later('issues', () => queryClient.invalidateQueries({ queryKey: issues.key(projectId) }))
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'risks', filter: `project_id=eq.${projectId}` },
        later('risks', () => queryClient.invalidateQueries({ queryKey: risks.key(projectId) }))
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'activities', filter: `project_id=eq.${projectId}` },
        later('activities', () => queryClient.invalidateQueries({ queryKey: activities.key(projectId) }))
      )
      .subscribe();

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      supabase.removeChannel(channel);
    };
  }, [projectId, fetchTasks]);

  // Also subscribe to project-level changes (dashboard refresh)
  useEffect(() => {
    if (!isSupabaseConfigured()) return;

    const projectChannel = supabase
      .channel('projects-global')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'projects' },
        () => { fetchProjects(); }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'project_members' },
        () => { fetchProjects(); }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(projectChannel);
    };
  }, [fetchProjects]);
}
