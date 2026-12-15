import { cx } from '../../utils/cx';
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { CornerDownLeft, FileText, FolderKanban, Search } from 'lucide-react';
import { useStore } from '../../store';
import { useProjects } from '../../queries/projects';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import { PROJECT_GROUPS } from '../../utils/projectRoutes';
import { C } from '../Common';

const F = 'Poppins, sans-serif';

interface Command {
  id: string;
  kind: 'Page' | 'Project' | 'Screen';
  label: string;
  hint?: string;
  to: string;
  keywords: string;
}

export interface PageLink {
  to: string;
  label: string;
}

/**
 * Ctrl+K / ⌘K: jump to any page, any project, or a screen of the open project.
 * `open` is owned by the shell so the top-bar search button can open it too.
 */
export default function CommandPalette({ open, onClose, pages }: { open: boolean; onClose: () => void; pages: PageLink[] }) {
  const navigate = useNavigate();
  const projects = useProjects();
  const activeProject = useStore((state) => state.activeProject);
  const permissions = useRolePermissions();
  const [query, setQuery] = React.useState('');
  const [cursor, setCursor] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const listRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setQuery('');
    setCursor(0);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  // Rebuilt each render: permissions can change after load and the lists are small.
  const commands: Command[] = (() => {
    const list: Command[] = pages.map((page) => ({ id: `page:${page.to}`, kind: 'Page', label: page.label, to: page.to, keywords: page.label }));
    if (activeProject) {
      const base = `/projects/${encodeURIComponent(activeProject.id)}`;
      PROJECT_GROUPS.forEach((group) => group.subs.forEach((sub) => {
        const allowed = sub.screen === 'portfolio-overview'
          ? permissions.getScreenAccess('portfolio-overview') === 'full'
          : permissions.isTabVisible(sub.screen);
        if (!allowed) return;
        list.push({
          id: `screen:${group.key}/${sub.key}`, kind: 'Screen', label: sub.label,
          hint: `${activeProject.code || activeProject.name} › ${group.label}`,
          to: `${base}/${group.key}/${sub.key}`, keywords: `${sub.label} ${group.label}`,
        });
      }));
    }
    projects.forEach((project) => list.push({
      id: `project:${project.id}`, kind: 'Project', label: `${project.code} · ${project.name}`,
      hint: project.client, to: `/projects/${encodeURIComponent(project.id)}`,
      keywords: `${project.code} ${project.name} ${project.client} ${project.customerAbbreviation}`,
    }));
    return list;
  })();

  const results = (() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matched = words.length
      ? commands.filter((cmd) => { const text = `${cmd.label} ${cmd.keywords} ${cmd.hint || ''}`.toLowerCase(); return words.every((w) => text.includes(w)); })
      : commands;
    return matched.slice(0, 50);
  })();

  React.useEffect(() => { setCursor(0); }, [query]);
  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  if (!open) return null;

  const go = (cmd: Command | undefined) => {
    if (!cmd) return;
    onClose();
    navigate(cmd.to);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setCursor((c) => Math.min(c + 1, results.length - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
    else if (event.key === 'Enter') { event.preventDefault(); go(results[cursor]); }
    else if (event.key === 'Escape') { event.preventDefault(); onClose(); }
  };

  const icon = (kind: Command['kind']) => (kind === 'Project'
    ? <FolderKanban size={16} />
    : kind === 'Screen' ? <FileText size={16} /> : <CornerDownLeft size={16} />);

  return (
    <div role="dialog" aria-modal="true" aria-label="Search" className="fixed inset-0 z-[500] font-sans" onKeyDown={onKeyDown}>
      <div className={cx('glass-overlay animate-fade-in', 'absolute inset-0 bg-[rgba(15,23,42,0.45)]')} onClick={onClose}  />
      <div className={cx('glass-pop animate-pop-in', 'absolute left-0 right-0 ml-auto mr-auto w-[min(600px,_calc(100vw_-_32px))] bg-white rounded-[14px] shadow-[0_20px_50px_rgba(0,0,0,0.25)] overflow-hidden border border-line')}  style={{ top: '12vh' }}>
        <div className="flex items-center gap-2.5 py-0 px-3.5 border-b border-b-line">
          <Search size={16} color={C.text3} aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects and pages…"
            aria-label="Search projects and pages"
            aria-controls="command-results"
            aria-activedescendant={results[cursor] ? `cmd-${cursor}` : undefined}
            className="flex-1 h-12 border-0 outline-none text-[13px] font-sans bg-transparent text-ink"
          />
          <kbd style={kbd}>Esc</kbd>
        </div>
        <div id="command-results" ref={listRef} role="listbox" className="max-h-[min(420px,_60vh)] overflow-y-auto p-1.5">
          {results.length === 0 ? (
            <div className="p-4 text-[13px] text-ink-2">No results.</div>
          ) : results.map((cmd, index) => {
            const active = index === cursor;
            const prev = results[index - 1];
            return (
              <React.Fragment key={cmd.id}>
                {(!prev || prev.kind !== cmd.kind) && (
                  <div className="pt-2 px-2.5 pb-1 text-[11px] font-bold tracking-[0.06em] uppercase text-ink-3">
                    {cmd.kind === 'Page' ? 'Pages' : cmd.kind === 'Screen' ? 'This project' : 'Projects'}
                  </div>
                )}
                <div
                  id={`cmd-${index}`}
                  data-index={index}
                  role="option"
                  aria-selected={active}
                  onMouseMove={() => setCursor(index)}
                  onClick={() => go(cmd)}
                  className="flex items-center gap-2.5 py-2 px-2.5 rounded-lg cursor-pointer" style={{ background: active ? C.primaryBg : 'transparent', color: active ? C.primary : C.text }}
                >
                  <span className="inline-flex" style={{ color: active ? C.primary : C.text3 }} aria-hidden="true">{icon(cmd.kind)}</span>
                  <span className="text-[13px] font-medium whitespace-nowrap overflow-hidden text-ellipsis">{cmd.label}</span>
                  {cmd.hint && <span className="ml-auto text-[11px] text-ink-3 whitespace-nowrap overflow-hidden text-ellipsis max-w-[40%]">{cmd.hint}</span>}
                </div>
              </React.Fragment>
            );
          })}
        </div>
        <div className="flex gap-3.5 py-2 px-3.5 border-t border-t-line text-[11px] text-ink-3">
          <span><kbd style={kbd}>↑</kbd> <kbd style={kbd}>↓</kbd> move</span>
          <span><kbd style={kbd}>Enter</kbd> open</span>
        </div>
      </div>
    </div>
  );
}

const kbd: React.CSSProperties = {
  fontFamily: F, fontSize: 11, padding: '1px 6px', borderRadius: 5, border: `1px solid ${C.border}`, background: C.bg, color: C.text2,
};
