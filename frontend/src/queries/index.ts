import { useMutation, useQuery } from '@tanstack/react-query';
import { notificationsApi } from '../services/notifications';
import { teamsApi } from '../services/teams';
import { adminUsersApi } from '../services/adminUsers';
import { supabase } from '../services/supabase';
import { methodologyApi } from '../services/methodology';
import { employeeApi, masterCodeApi, noteApi, projectChecklistApi } from '../services/api';
import { loadEffortItems, toStandardLines } from '../services/effortItems';
import { DEFAULT_STANDARD_LINES, setStandardLines, type StandardLine } from '../utils/budgetControl';
import type { MasterCode, Note } from '../types';
import { queryClient } from './client';

export { queryClient, errorText } from './client';

/** Every query key in one place, so a save can invalidate exactly what it changed. */
export const qk = {
  notifyPreview: ['notifications', 'preview'] as const,
  notifyLog: ['notifications', 'log'] as const,
  notifyHooks: ['notifications', 'hooks'] as const,
  notifyRules: ['notifications', 'rules'] as const,
  notifyGlobalHook: ['notifications', 'global-hook'] as const,
  teams: ['teams'] as const,
  adminUsers: ['admin-users'] as const,
  emailLogs: ['email-logs'] as const,
  methodology: ['methodology'] as const,
  phaseGates: ['methodology', 'gates'] as const,
  checklistTopics: ['checklist-topics'] as const,
  notes: ['system-notes'] as const,
  masterCodes: ['master-codes'] as const,
  effortLines: ['effort-lines'] as const,
  employees: ['employees'] as const,
  employeeTeams: ['employees', 'my-teams'] as const,
};

// ── Shared reference data ─────────────────────────────────────
// Read by many screens. Screens with hooks use useX(); code that loads inside a callback uses fetchX(),
// which answers from the cache while it is fresh. Pass fresh=true after a save so every screen sees the change.
const fetchFrom = <T,>(queryKey: readonly unknown[], queryFn: () => Promise<T>, fresh = false) =>
  queryClient.fetchQuery({ queryKey, queryFn, ...(fresh ? { staleTime: 0 } : {}) });

export const fetchMethodology = (fresh = false) => fetchFrom(qk.methodology, methodologyApi.load, fresh);
export const fetchPhaseGates = (fresh = false) => fetchFrom(qk.phaseGates, methodologyApi.allGates, fresh);
export const fetchTeams = (fresh = false) => fetchFrom(qk.teams, () => teamsApi.load(true), fresh);
export const fetchChecklistTopics = (fresh = false) => fetchFrom(qk.checklistTopics, projectChecklistApi.getTopics, fresh);

// ── Employees (team directory; managers only) ─────────────────
export const useEmployees = (enabled = true) => useQuery({ queryKey: qk.employees, queryFn: employeeApi.list, enabled });
/** Teams whose employees I manage (Super Admin: all; Team Lead: their team; PM: teams of their projects). */
export const useEmployeeTeams = (enabled = true) => useQuery({ queryKey: qk.employeeTeams, queryFn: employeeApi.myTeams, enabled, staleTime: 5 * 60_000 });
export const invalidateEmployees = () => queryClient.invalidateQueries({ queryKey: qk.employees });

export const useMethodology = () => useQuery({ queryKey: qk.methodology, queryFn: methodologyApi.load });
export const usePhaseGates = () => useQuery({ queryKey: qk.phaseGates, queryFn: methodologyApi.allGates });

// ── Notifications ─────────────────────────────────────────────
export const useNotifyPreview = () => useQuery({ queryKey: qk.notifyPreview, queryFn: notificationsApi.preview });
export const useNotifyLog = () => useQuery({ queryKey: qk.notifyLog, queryFn: () => notificationsApi.log().catch(() => []) });
export const useNotifyHooks = () => useQuery({ queryKey: qk.notifyHooks, queryFn: () => notificationsApi.hooks().catch(() => ({} as Record<string, string>)) });
export const useNotifyRules = () => useQuery({ queryKey: qk.notifyRules, queryFn: notificationsApi.rules });
export const useNotifyGlobalHook = () => useQuery({ queryKey: qk.notifyGlobalHook, queryFn: () => notificationsApi.globalHook().catch(() => '') });

// ── Teams / users ─────────────────────────────────────────────
export const useTeams = () => useQuery({ queryKey: qk.teams, queryFn: () => teamsApi.load(true) });
/** Active staff (no clients), for pickers. */
export const useActiveStaff = () => useQuery({
  queryKey: qk.adminUsers,
  queryFn: () => adminUsersApi.list().catch(() => []),
  select: (u) => u.filter((x) => x.isActive && !x.isClient),
});

// ── Email reminder logs ───────────────────────────────────────
export type EmailLog = {
  id: string;
  project_id: string | null;
  project_name: string | null;
  project_code: string | null;
  type: 'auto' | 'manual';
  scheduled_time: string | null;
  sent_at: string | null;
  status: 'sent' | 'skipped' | 'failed';
  recipient: string | null;
  tasks_count: number;
  error_message: string | null;
  created_at: string;
};
export const useEmailLogs = () => useQuery({
  queryKey: qk.emailLogs,
  queryFn: async () => {
    const { data, error } = await supabase
      .from('email_reminder_logs')
      .select('id,project_id,project_name,project_code,type,scheduled_time,sent_at,status,recipient,tasks_count,error_message,created_at')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return (data || []) as EmailLog[];
  },
});

// ── System notes (Settings › System Notes) ────────────────────
export const useNotes = () => useQuery({ queryKey: qk.notes, queryFn: async () => (await noteApi.getAll()).data });
/** Create / update / delete; each patches the cached list. */
export function useNoteMutations() {
  const patch = (fn: (list: Note[]) => Note[]) => queryClient.setQueryData<Note[]>(qk.notes, (list) => fn(list ?? []));
  const create = useMutation({
    mutationFn: async (note: Partial<Note>) => (await noteApi.create(note)).data,
    onSuccess: (note) => patch((list) => [...list, note]),
  });
  const update = useMutation({
    mutationFn: async ({ id, note }: { id: string; note: Partial<Note> }) => (await noteApi.update(id, note)).data,
    onSuccess: (note) => patch((list) => list.map((item) => (item.id === note.id ? note : item))),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { await noteApi.remove(id); return id; },
    onSuccess: (id) => patch((list) => list.filter((item) => item.id !== id)),
  });
  return {
    create: create.mutateAsync,
    update: (id: string, note: Partial<Note>) => update.mutateAsync({ id, note }),
    remove: remove.mutateAsync,
  };
}

// ── Lookup codes (Settings › lookup lists) ────────────────────
// Read on almost every screen and changed only in Settings, whose saves patch the cache: never stale.
const NO_CODES: MasterCode[] = [];
const loadMasterCodes = async () => (await masterCodeApi.getAll()).data;
export const prefetchMasterCodes = () => queryClient.prefetchQuery({ queryKey: qk.masterCodes, queryFn: loadMasterCodes, staleTime: Infinity });
export const useMasterCodes = () => useQuery({ queryKey: qk.masterCodes, queryFn: loadMasterCodes, staleTime: Infinity }).data ?? NO_CODES;
export function useMasterCodeMutations() {
  const patch = (fn: (list: MasterCode[]) => MasterCode[]) => queryClient.setQueryData<MasterCode[]>(qk.masterCodes, (list) => fn(list ?? []));
  const create = useMutation({
    mutationFn: async (code: Partial<MasterCode>) => (await masterCodeApi.create(code)).data,
    onSuccess: (code) => patch((list) => [...list, code]),
  });
  const update = useMutation({
    mutationFn: async ({ id, code }: { id: string; code: Partial<MasterCode> }) => (await masterCodeApi.update(id, code)).data,
    onSuccess: (code) => patch((list) => list.map((item) => (item.id === code.id ? code : item))),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { await masterCodeApi.remove(id); return id; },
    onSuccess: (id) => patch((list) => list.filter((item) => item.id !== id)),
  });
  return {
    create: create.mutateAsync,
    update: (id: string, code: Partial<MasterCode>) => update.mutateAsync({ id, code }),
    remove: remove.mutateAsync,
  };
}

// ── Effort items (Budget Control lines, Settings › Effort Items) ──
// Also handed to utils/budgetControl (setStandardLines), which reports read without hooks.
const loadEffortLines = async (): Promise<StandardLine[]> => {
  try {
    const lines = toStandardLines(await loadEffortItems());
    const use = lines.length ? lines : DEFAULT_STANDARD_LINES;
    setStandardLines(use);
    return use;
  } catch {
    // Table not created yet (migration pending) or offline: keep the built-in lines.
    setStandardLines(DEFAULT_STANDARD_LINES);
    return DEFAULT_STANDARD_LINES;
  }
};
export const prefetchEffortLines = () => queryClient.prefetchQuery({ queryKey: qk.effortLines, queryFn: loadEffortLines, staleTime: Infinity });
/** Reload after Settings › Effort Items changes, so the Effort tab and reports pick it up. */
export const reloadEffortLines = () => queryClient.fetchQuery({ queryKey: qk.effortLines, queryFn: loadEffortLines, staleTime: 0 });
export const useEffortLines = () => useQuery({ queryKey: qk.effortLines, queryFn: loadEffortLines, staleTime: Infinity }).data ?? DEFAULT_STANDARD_LINES;
