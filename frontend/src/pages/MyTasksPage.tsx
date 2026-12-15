import { cx } from '../utils/cx';
import { tw } from '../components/Admin/AdminUi';
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { isValid, parseISO } from 'date-fns';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useStore } from '../store';
import { memberApi, taskApi } from '../services/api';
import { C, ProgressBar } from '../components/Common';
import { fmtDate } from '../utils';
import { projectPath } from '../utils/projectRoutes';
import type { Member, Task } from '../types';
import { PageBody } from './AdminPages';
import { isMyTask, myIdentityNames } from '../utils/myTasks';

type Filter = 'open' | 'overdue' | 'week' | 'done' | 'all';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'open', label: 'Open' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'week', label: 'Due in 7 days' },
  { key: 'done', label: 'Done' },
  { key: 'all', label: 'All' },
];

const norm = (value: unknown) => String(value ?? '').trim().toLowerCase();

function toDate(value: string): Date | null {
  if (!value) return null;
  const d = parseISO(value);
  return isValid(d) ? d : null;
}

/** /my-tasks — leaf tasks assigned to me across every project I can read. */
export default function MyTasksPage() {
  const { user, profile } = useAuth();
  const projects = useStore((state) => state.projects);
  const navigate = useNavigate();
  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [members, setMembers] = React.useState<Member[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [filter, setFilter] = React.useState<Filter>('open');
  const [query, setQuery] = React.useState('');

  // Loaded here, not into the store, so the active project's data is left alone.
  const load = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      // Member rows only add name aliases; if they cannot be read, match on email / profile name.
      const [taskResult, memberResult] = await Promise.all([
        taskApi.getByProject(),
        memberApi.getByProject().catch(() => ({ data: [] as Member[] })),
      ]);
      setTasks(taskResult.data);
      setMembers(memberResult.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load tasks');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  const projectById = React.useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const mine = React.useMemo(() => {
    const names = myIdentityNames(user?.email || '', profile?.fullName || '', members);
    const parentIds = new Set(tasks.map((t) => t.parentId).filter(Boolean));
    return tasks.filter((t) => isMyTask(t, names, parentIds));
  }, [tasks, members, user?.email, profile?.fullName]);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const in7 = new Date(today);
  in7.setDate(in7.getDate() + 7);

  const isDone = (t: Task) => t.status === 'Done' || Number(t.percentComplete) >= 100;
  const isOverdue = (t: Task) => { const due = toDate(t.endDate); return !isDone(t) && !!due && due < today; };
  const isThisWeek = (t: Task) => { const due = toDate(t.endDate); return !isDone(t) && !!due && due >= today && due <= in7; };

  const counts: Record<Filter, number> = {
    open: mine.filter((t) => !isDone(t)).length,
    overdue: mine.filter(isOverdue).length,
    week: mine.filter(isThisWeek).length,
    done: mine.filter(isDone).length,
    all: mine.length,
  };

  const q = norm(query);
  const rows = mine
    .filter((t) => (filter === 'open' ? !isDone(t)
      : filter === 'overdue' ? isOverdue(t)
        : filter === 'week' ? isThisWeek(t)
          : filter === 'done' ? isDone(t) : true))
    .filter((t) => {
      if (!q) return true;
      const p = projectById.get(t.projectId);
      return [t.taskName, t.wbs, p?.name, p?.code].some((value) => norm(value).includes(q));
    })
    .sort((a, b) => (a.endDate || '9999').localeCompare(b.endDate || '9999') || a.taskName.localeCompare(b.taskName));

  const th: React.CSSProperties = { textAlign: 'left', padding: '10px 12px', fontSize: 11, fontWeight: 700, color: C.text2, textTransform: 'uppercase', letterSpacing: '0.04em', borderBottom: `1px solid ${C.border}`, whiteSpace: 'nowrap', background: C.bg };
  const td: React.CSSProperties = { padding: '10px 12px', fontSize: 13, color: C.text, borderBottom: `1px solid ${C.border}`, verticalAlign: 'middle' };

  return (
    <PageBody>
      <div className="flex items-start justify-between gap-3 flex-wrap mb-3.5">
        <div>
          <h2 className="mt-0 mx-0 mb-1 text-[20px] font-extrabold text-ink">My Tasks</h2>
          <p className="m-0 text-[13px] text-ink-2">Tasks whose Resource is you, across all your projects.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading}
          className="inline-flex items-center gap-1.5 h-8 py-0 px-3 rounded-lg border border-line bg-white text-ink-2 text-[13px] font-semibold font-sans" style={{ cursor: loading ? 'wait' : 'pointer' }}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      <div className="flex gap-2 flex-wrap items-center mb-3.5">
        <nav aria-label="Task filters" className="flex gap-1.5 flex-wrap">
          {FILTERS.map((item) => {
            const active = item.key === filter;
            const danger = item.key === 'overdue' && counts.overdue > 0;
            return (
              <button key={item.key} type="button" aria-pressed={active} onClick={() => setFilter(item.key)}
                className="h-[30px] py-0 px-3 rounded-full text-[13px] cursor-pointer font-sans inline-flex items-center gap-1.5" style={{ fontWeight: active ? 600 : 500, border: `1px solid ${active ? '#B8D3EA' : C.border}`, background: active ? C.primaryBg : C.white, color: active ? C.primary : C.text2 }}>
                {item.label}
                <span className="min-w-[18px] py-0 px-[5px] rounded-full text-[11px] font-bold" style={{ background: danger ? C.redBg : C.bg2, color: danger ? C.red : C.text2 }}>{counts[item.key]}</span>
              </button>
            );
          })}
        </nav>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search task or project" aria-label="Search my tasks"
          className="ml-auto h-8 min-w-[200px] py-0 px-2.5 rounded-lg border border-line text-[13px] font-sans bg-white text-ink" />
      </div>

      <div data-card="" className="bg-white border border-line rounded-xl shadow-[0_1px_3px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.04)] overflow-x-auto">
        {loading ? (
          <div className="p-6 text-[13px] text-ink-2">Loading tasks…</div>
        ) : error ? (
          <div className="p-6 text-[13px] text-red-500">{error}</div>
        ) : rows.length === 0 ? (
          <div className="p-6 text-[13px] text-ink-2">
            {mine.length === 0
              ? 'No tasks are assigned to you. A task counts as yours when its Resource is your email, your name, or your name/nickname in the project member list.'
              : 'No tasks match this filter.'}
          </div>
        ) : (
          <table className="w-full min-w-[720px]" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th className={tw.th}>Task</th>
                <th className={tw.th}>Project</th>
                <th className={tw.th}>Due</th>
                <th className={cx(tw.th, '!w-[160px]')}>Progress</th>
                <th className={tw.th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const p = projectById.get(t.projectId);
                const overdue = isOverdue(t);
                return (
                  <tr key={t.id} onClick={() => navigate(projectPath(t.projectId, 'tasks'))} className="cursor-pointer"
                    onMouseEnter={(e) => { e.currentTarget.style.background = C.bg; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = ''; }}>
                    <td className={tw.td}>
                      <div className="font-semibold">{t.taskName || '(untitled)'}</div>
                      {t.wbs && <div className="text-[11px] text-ink-3">WBS {t.wbs}</div>}
                    </td>
                    <td className={tw.td}>
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: p?.color || C.primary }} />
                        <span>{p ? `${p.code} · ${p.name}` : '—'}</span>
                      </div>
                    </td>
                    <td className={cx(tw.td, '!whitespace-nowrap')} style={{ color: overdue ? C.red : C.text, fontWeight: overdue ? 600 : 400 }}>
                      {t.endDate ? fmtDate(t.endDate) : '—'}{overdue ? ' · Overdue' : ''}
                    </td>
                    <td className={tw.td}>
                      <div className="flex items-center gap-2">
                        <div className="flex-1"><ProgressBar value={Number(t.percentComplete) || 0} /></div>
                        <span className="text-[13px] text-ink-2 w-9 text-right">{Number(t.percentComplete) || 0}%</span>
                      </div>
                    </td>
                    <td className={cx(tw.td, '!whitespace-nowrap !text-[13px] !text-ink-2')}>{t.status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </PageBody>
  );
}
