import React from 'react';
import { NavLink, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Bell, Building2, FolderKanban, LayoutTemplate, ListChecks, Workflow } from 'lucide-react';
import { C } from '../../../components/Common';
import { F } from '../../../components/Admin/AdminUi';
import { useStore } from '../../../store';
import { projectChecklistApi } from '../../../services/api';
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
    try { setTopics(await projectChecklistApi.getTopics()); } catch { setTopics([]); }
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
        <div style={{ fontSize: 11, color: C.text2, marginBottom: -8 }}>Settings › {section.group} · {section.description}</div>
        <TaskTemplateModal inline only="templates" onClose={noop} />
      </>}
    </>
  );

  const menu = (
    <nav aria-label="Settings" style={{ padding: '24px 12px 24px 24px', display: 'flex', flexDirection: 'column', gap: 18, boxSizing: 'border-box' }}>
      <h1 style={{ margin: '0 0 2px 10px', fontSize: 20, fontWeight: 800, color: C.text }}>Settings</h1>
      {SETTINGS_GROUPS.map((group) => (
        <div key={group.title} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 10px 6px', fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', color: C.text2, textTransform: 'uppercase' }}>
            <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: 7, display: 'grid', placeItems: 'center', background: C.primaryBg, color: C.primary, flexShrink: 0 }}>{GROUP_ICON[group.title]}</span>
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
              <span style={{ fontSize: 11, color: C.text3 }}>{countFor(s)}</span>
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );

  // Phone / small tablet: the menu becomes a picker on top; the page scrolls as one.
  if (narrow) {
    return (
      <div style={{ height: '100%', overflowY: 'auto', fontFamily: F }}>
        <div style={{ position: 'sticky', top: 0, zIndex: 5, background: C.bg, padding: '14px 16px', borderBottom: `1px solid ${C.border}` }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, fontWeight: 700, color: C.text3, letterSpacing: '0.06em' }}>SETTINGS
            <select value={section.path} onChange={(e) => navigate(`/admin/settings/${e.target.value}`)}
              style={{ height: 38, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0 10px', fontFamily: F, fontSize: 14, fontWeight: 600, color: C.text, background: C.white }}>
              {SETTINGS_GROUPS.map((g) => (
                <optgroup key={g.title} label={g.title}>
                  {g.sections.map((s) => <option key={s.path} value={s.path}>{s.label}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
        </div>
        <main style={{ padding: 16 }}><div className="settings-content">{content}</div></main>
      </div>
    );
  }

  // PC: the menu stays put (its own scroll if very long); only the setting on the right scrolls.
  return (
    <div style={{ display: 'flex', height: '100%', overflow: 'hidden', fontFamily: F }}>
      <aside style={{ flex: '0 0 248px', height: '100%', overflowY: 'auto', borderRight: `1px solid ${C.border}` }}>{menu}</aside>
      <main ref={mainRef} style={{ flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', padding: '24px 32px 48px 24px', boxSizing: 'border-box' }}>
        <div className="settings-content">{content}</div>
      </main>
    </div>
  );
}
