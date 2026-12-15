import React from 'react';
import { NavLink, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Bell, Building2, FolderKanban, LayoutTemplate, ListChecks, Workflow } from 'lucide-react';
import { C } from '../../../components/Common';
import { useStore } from '../../../store';
import type { ProjectChecklistTopic } from '../../../utils/projectChecklist';
import { SETTINGS_GROUPS, findSection } from './sections';
import LookupListPage from './LookupListPage';
import ChecklistTopicsPage from './ChecklistTopicsPage';
import MethodologySettingsPage from './MethodologySettingsPage';
import NotificationRulesPage from './NotificationRulesPage';
import EffortItemsPage from './EffortItemsPage';
import TeamsPage from './TeamsPage';
import GoLiveTopicsPage from './GoLiveTopicsPage';
import TaskTemplateModal from '../../../components/Setup/TaskTemplateModal';
import { fetchChecklistTopics } from '../../../queries';

const noop = () => undefined;
/** Icon of each settings group (main heading). */
const GROUP_ICON: Record<string, React.ReactNode> = {
  Organization: <Building2 size={15} />, 'Project setup': <FolderKanban size={15} />, Methodology: <Workflow size={15} />,
  Checklists: <ListChecks size={15} />, Notifications: <Bell size={15} />, Templates: <LayoutTemplate size={15} />,
};

/** /admin/settings/* — one page per setting, chosen from the menu on the left. */
export default function SettingsLayout() {
  const path = useParams()['*'] || '';
  const section = findSection(path);
  const masterCodes = useStore((s) => s.masterCodes);
  const effortLines = useStore((s) => s.effortLines);
  const [topics, setTopics] = React.useState<ProjectChecklistTopic[] | null>(null);
  const navigate = useNavigate();
  const [narrow, setNarrow] = React.useState(() => typeof window !== 'undefined' && window.innerWidth < 900);
  React.useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 900);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const mainRef = React.useRef<HTMLElement | null>(null);
  // A new setting starts at the top of the content pane.
  React.useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [path]);

  const reloadTopics = React.useCallback(async () => {
    try { setTopics(await fetchChecklistTopics(true)); } catch { setTopics([]); } // fresh: runs after every edit
    // Open project checklists refresh their topic list.
    window.dispatchEvent(new Event('checklist-topics-updated'));
  }, []);
  React.useEffect(() => { void reloadTopics(); }, [reloadTopics]);

  if (!section) return <Navigate to="/admin/settings/project-status" replace />;

  const countFor = (s: (typeof SETTINGS_GROUPS)[number]['sections'][number]) => {
    if (s.kind === 'lookup') return masterCodes.filter((c) => c.codeType === s.codeType).length;
    if (s.kind === 'checklist') return topics ? topics.filter((t) => t.category === s.category).length : '';
    if (s.kind === 'effort-items') return effortLines.length;
    return '';
  };

  const content = (
    <>
      {section.kind === 'lookup' && <LookupListPage key={section.path} section={section} />}
      {section.kind === 'checklist' && <ChecklistTopicsPage key={section.path} section={section} topics={topics} onChanged={reloadTopics} />}
      {section.kind === 'methodology' && <MethodologySettingsPage key={section.path} mode={section.mode} eyebrow={`Settings › ${section.group}`} />}
      {section.kind === 'notifications' && <NotificationRulesPage eyebrow={`Settings › ${section.group}`} />}
      {section.kind === 'golive' && <GoLiveTopicsPage eyebrow={`Settings › ${section.group}`} description={section.description} />}
      {section.kind === 'teams' && <TeamsPage eyebrow={`Settings › ${section.group}`} description={section.description} />}
      {section.kind === 'effort-items' && <EffortItemsPage eyebrow={`Settings › ${section.group}`} description={section.description} />}
      {section.kind === 'templates' && <>
        <div className="text-[11px] text-ink-2 -mb-2">Settings › {section.group} · {section.description}</div>
        <TaskTemplateModal inline only="templates" onClose={noop} />
      </>}
    </>
  );

  const menu = (
    <nav aria-label="Settings" className="pt-6 pr-3 pb-6 pl-6 flex flex-col gap-[18px] box-border">
      <h1 className="mt-0 mr-0 mb-0.5 ml-2.5 text-[20px] font-extrabold text-ink">Settings</h1>
      {SETTINGS_GROUPS.map((group) => (
        <div key={group.title} className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2 pt-0 px-2.5 pb-1.5 text-[11px] font-bold tracking-[0.06em] text-ink-2 uppercase">
            <span aria-hidden="true" className="w-6 h-6 rounded-[7px] grid place-items-center bg-brand-light text-brand shrink-0">{GROUP_ICON[group.title]}</span>
            {group.title}
          </div>
          {group.sections.map((s) => (
            <NavLink key={s.path} to={`/admin/settings/${s.path}`}
              style={({ isActive }) => ({
                height: 34, padding: '0 10px 0 39px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderRadius: 8, flexShrink: 0,
                fontSize: 13, textDecoration: 'none', color: isActive ? '#0A3F68' : C.text, fontWeight: isActive ? 600 : 400,
                background: isActive ? C.white : 'transparent', boxShadow: isActive ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                borderLeft: `3px solid ${isActive ? C.primary : 'transparent'}`,
              })}>
              <span>{s.label}</span>
              <span className="text-[11px] text-ink-3">{countFor(s)}</span>
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );

  // Phone / small tablet: the menu becomes a picker on top; the page scrolls as one.
  if (narrow) {
    return (
      <div className="h-full overflow-y-auto font-sans">
        <div className="sticky top-0 z-[5] bg-page py-3.5 px-4 border-b border-b-line">
          <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-3 tracking-[0.06em]">SETTINGS
            <select value={section.path} onChange={(e) => navigate(`/admin/settings/${e.target.value}`)}
              className="h-[38px] border border-line rounded-lg py-0 px-2.5 font-sans text-[14px] font-semibold text-ink bg-white">
              {SETTINGS_GROUPS.map((g) => (
                <optgroup key={g.title} label={g.title}>
                  {g.sections.map((s) => <option key={s.path} value={s.path}>{s.label}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
        </div>
        <main className="p-4"><div className="settings-content">{content}</div></main>
      </div>
    );
  }

  // PC: the menu stays put (its own scroll if very long); only the setting on the right scrolls.
  return (
    <div className="flex h-full overflow-hidden font-sans">
      <aside className="flex-[0_0_248px] h-full overflow-y-auto border-r border-r-line">{menu}</aside>
      <main ref={mainRef} className="flex-1 min-w-0 h-full overflow-y-auto pt-6 pr-8 pb-12 pl-6 box-border">
        <div className="settings-content">{content}</div>
      </main>
    </div>
  );
}
