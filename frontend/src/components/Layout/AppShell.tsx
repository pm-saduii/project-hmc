import { cx } from '../../utils/cx';
import toast from 'react-hot-toast';
import React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Contact,  BellRing, BookOpen, ChevronDown, Clock3, FileText, FolderKanban, Wallet, LayoutDashboard, ListChecks, Mail, Menu, MoreHorizontal, Moon, PanelLeftClose,
  PanelLeftOpen, Presentation, Search, Settings, StickyNote, Sun, Users, X,
} from 'lucide-react';

import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { C } from '../Common';
import CommandPalette from './CommandPalette';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import { useEmployeeTeams } from '../../queries';
import { ROLE_LABEL, useProjectsAccess } from '../../services/access';
import { MotionConfig, motion } from 'motion/react';
import GlassBackdrop from '../../theme/GlassBackdrop';
import { createRevealer, fadePage, installRipple, isCalm } from '../../theme/reveal';

import { F, NotificationBell, SIDE, UserMenu, iconButton } from './HeaderMenus';
const SIDEBAR_KEY = 'hmc-sidebar-collapsed';
/** Working pages (project workspace, reports, settings, methodology, timesheet) keep solid white cards: sharp text, no blur. */
const SOLID_PAGES = /^\/(projects\/[^/]+|one-page|external-status|methodology|admin\/settings)/;
/** Page identity for the entrance fade: switching tabs inside one project is not a new page. */
const pageKey = (path: string) => (path.match(/^\/projects\/[^/]+/)?.[0] ?? path);

/**
 * Sidebar colours (layout as in project-home "Sage"; project-hmc brand blue #0C4C7D).
 * For project-home's sage green use bg '#4a5652', deep '#414c48', accent '#d6a531'.
 */

type NavItem = { to: string; label: string; icon: React.ReactNode; end?: boolean };

const WORKSPACE_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: <LayoutDashboard size={18} />, end: true },
  { to: '/projects', label: 'Projects', icon: <FolderKanban size={18} /> },
  { to: '/one-page', label: 'One Page', icon: <FileText size={18} /> },
  { to: '/external-status', label: 'External Status', icon: <Presentation size={18} /> },
  { to: '/my-tasks', label: 'My Tasks', icon: <ListChecks size={18} /> },
  { to: '/budget', label: 'Budget Control', icon: <Wallet size={18} /> },
  { to: '/notifications', label: 'Notifications', icon: <BellRing size={18} /> },
  { to: '/methodology', label: 'Methodology', icon: <BookOpen size={18} /> },
  { to: '/timesheet', label: 'Timesheet', icon: <Clock3 size={18} /> },
];

/** Team Lead (acting): the people of their team. */
const EMPLOYEES_ITEM: NavItem = { to: '/team/employees', label: 'Employees', icon: <Contact size={18} /> };
const TEAM_ITEMS = [{ to: '/admin/users', label: 'Team members', icon: <Users size={18} /> }, EMPLOYEES_ITEM];
const ADMIN_ITEMS: NavItem[] = [
  { to: '/admin/users', label: 'Users', icon: <Users size={18} /> },
  EMPLOYEES_ITEM,
  { to: '/admin/settings', label: 'System Settings', icon: <Settings size={18} /> },
  { to: '/admin/email-logs', label: 'Email Logs', icon: <Mail size={18} /> },
  { to: '/admin/system-notes', label: 'System Notes', icon: <StickyNote size={18} /> },
];

function readCollapsed(): boolean {
  try { return window.localStorage.getItem(SIDEBAR_KEY) === 'true'; } catch { return false; }
}

/** Phone (< 768 px) and tablet (768–1023 px) widths. */
function useScreen(): { isMobile: boolean; isTablet: boolean } {
  const read = () => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
    return { isMobile: w < 768, isTablet: w >= 768 && w < 1024 };
  };
  const [screen, setScreen] = React.useState(read);
  React.useEffect(() => {
    const onResize = () => setScreen(read());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return screen;
}

/** Layout after sign-in: top bar, sidebar (collapsible; a drawer on phones) and the routed page. */
export default function AppShell() {
  const { user, profile, signOut, switchRole } = useAuth();
  const { theme, toggle } = useTheme();
  const isDark = theme === 'dark';
  const { isMobile, isTablet } = useScreen();
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = React.useState(readCollapsed);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [tip, setTip] = React.useState<{ label: string; x: number; y: number } | null>(null);
  const showTip = (el: HTMLElement, label: string) => {
    const r = el.getBoundingClientRect();
    setTip({ label, x: r.right + 10, y: r.top + r.height / 2 });
  };
  const isAdmin = profile?.role === 'admin';
  const isTeamLead = profile?.role === 'team_lead';
  // PMs of a team's projects manage that team's employee list too (Team group with Employees only).
  const employeeTeams = useEmployeeTeams(!!profile && !isAdmin && !isTeamLead);
  const pmItems: NavItem[] = !isAdmin && !isTeamLead && (employeeTeams.data || []).length ? [EMPLOYEES_ITEM] : [];
  const permissions = useRolePermissions();
  // One Page follows the project "onepage" screen permission.
  const accessMap = useProjectsAccess();
  const canBudget = ['admin', 'sponsor', 'team_lead'].includes(profile?.role || '') || [...(accessMap?.values() || [])].some((a) => a.canViewBudget);
  const workspaceItems = WORKSPACE_ITEMS.filter((item) => (!['/one-page', '/external-status'].includes(item.to) || permissions.isTabVisible('onepage')) && (!['/budget', '/notifications'].includes(item.to) || canBudget));
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const searchPages = React.useMemo(
    () => [...workspaceItems, ...(isAdmin ? ADMIN_ITEMS : isTeamLead ? TEAM_ITEMS : pmItems)].map(({ to, label }) => ({ to, label })),
    [isAdmin, isTeamLead, pmItems.length, workspaceItems.length], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Ctrl+K / ⌘K opens search from anywhere (also while typing in a field).
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  React.useEffect(() => {
    try { window.localStorage.setItem(SIDEBAR_KEY, String(collapsed)); } catch { /* storage unavailable */ }
  }, [collapsed]);

  // Fetch the project workspace code in the background so opening a project does not show "Loading…" first.
  React.useEffect(() => {
    const t = window.setTimeout(() => { void import('../../pages/ProjectPage').catch(() => undefined); }, 2000);
    return () => window.clearTimeout(t);
  }, []);

  // Close the phone drawer and search after navigating.
  React.useEffect(() => { setDrawerOpen(false); setSearchOpen(false); setTip(null); }, [location.pathname]);

  // KMS Theme: ripple on buttons and clickable cards, one listener for the app.
  React.useEffect(() => installRipple(), []);

  // KMS Theme page entrance: a new page fades in softly; its cards ([data-card]) on screen rise into place
  // row by row, cards further down rise as they scroll into view. Content that arrives a moment later
  // (after loading) is caught for 1.5 s; nested cards move with their parent. Off for OS reduced motion.
  const pageRef = React.useRef<HTMLDivElement>(null);
  const lastPage = React.useRef('');
  React.useLayoutEffect(() => {
    const root = pageRef.current;
    if (!root || isCalm()) return;
    const key = pageKey(location.pathname);
    if (key !== lastPage.current) fadePage(root);
    lastPage.current = key;
    const seen = new WeakSet<Element>();
    const rv = createRevealer();
    const run = () => {
      const cards = [...root.querySelectorAll<HTMLElement>('[data-card]')]
        .filter((el) => !seen.has(el) && !el.parentElement?.closest('[data-card]'));
      cards.forEach((el) => seen.add(el));
      if (cards.length) rv.add(cards);
    };
    run();
    const mo = new MutationObserver(run);
    mo.observe(root, { childList: true, subtree: true });
    const stop = window.setTimeout(() => mo.disconnect(), 1500);
    return () => { mo.disconnect(); window.clearTimeout(stop); rv.stop(); };
  }, [location.pathname]);

  const surface = isDark ? '#1E293B' : C.white;
  const border = isDark ? '#334155' : C.border;
  const textMuted = isDark ? '#94A3B8' : C.text2;
  // Page background: the active menu tab is drawn in this colour so it runs into the page.
  const page = isDark ? '#0F172A' : C.bg;
  const commitId = String(import.meta.env.VITE_COMMIT_ID || 'local').slice(0, 8);
  // Tablet: icon rail always; PC: expanded unless the user collapsed it.
  const isRail = isTablet || collapsed;
  const userName = profile?.fullName || user?.email?.split('@')[0] || 'User';

  const groups: { label: string; fixed?: boolean; items: NavItem[] }[] = [
    { label: 'Workspace', fixed: true, items: workspaceItems },
    ...(isAdmin ? [{ label: 'Admin', items: ADMIN_ITEMS }] : isTeamLead ? [{ label: 'Team', items: TEAM_ITEMS }] : pmItems.length ? [{ label: 'Team', items: pmItems }] : []),
  ];
  const isActivePath = (item: NavItem) => (item.end ? location.pathname === item.to : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`));
  // The group of the current page starts open; other foldable groups start closed.
  const [openGroup, setOpenGroup] = React.useState<string | null>(() => groups.find((g) => !g.fixed && g.items.some(isActivePath))?.label ?? null);

  /** Sidebar menu (project-home "Sage" style). `rail` = icons only, labels as tooltips. */
  const renderNav = (rail: boolean, onNavigate?: () => void) => (
    <nav aria-label="Main menu" className="hmc-side-scroll flex-1 overflow-y-auto overflow-x-hidden pt-[22px] px-0 pb-4" onScroll={() => setTip(null)}
      >
      {groups.map((g, gi) => {
        const foldable = !g.fixed;
        const open = !foldable || openGroup === g.label || rail;
        const here = g.items.some(isActivePath);
        return (
          <div key={g.label} style={{ marginTop: gi > 0 ? 6 : 0 }}>
            {rail ? (
              gi > 0 && <div aria-hidden="true" className="h-px my-2 mx-[18px]" style={{ background: 'rgb(255 255 255 / 0.25)' }} />
            ) : (
              <button type="button" disabled={!foldable} aria-expanded={foldable ? open : undefined}
                onClick={() => foldable && setOpenGroup((x) => (x === g.label ? null : g.label))}
                className="flex items-center gap-2 w-full pt-2.5 pr-5 pb-2.5 pl-[26px] border-0 bg-transparent text-[#fff] font-sans text-[13px] font-semibold text-left" style={{ cursor: foldable ? 'pointer' : 'default' }}>
                <span className="flex-1">{g.label}</span>
                {foldable && !open && here && <span aria-label="Current page is in this group" className="w-1.5 h-1.5 rounded-full bg-[#fff]" />}
                {foldable && <ChevronDown size={14} style={{ transition: 'transform 0.2s', transform: open ? 'rotate(180deg)' : 'none' }} aria-hidden="true" />}
              </button>
            )}
            {open && (
              <div className="flex flex-col gap-1">
                {g.items.map((item) => {
                  const on = isActivePath(item);
                  return (
                    <NavLink key={item.to} to={item.to} end={item.end} aria-label={item.label}
                      className={on ? undefined : 'hmc-nav-link'}
                      onMouseEnter={(e) => rail && showTip(e.currentTarget, item.label)}
                      onMouseLeave={() => setTip(null)}
                      onFocus={(e) => rail && showTip(e.currentTarget, item.label)}
                      onBlur={() => setTip(null)}
                      onClick={() => { setTip(null); onNavigate?.(); }}
                      style={{
                        position: 'relative', display: 'flex', alignItems: 'center', gap: 13, height: 42, marginLeft: 12, marginRight: on ? 0 : 12,
                        padding: rail ? '0 0 0 17px' : '0 16px 0 17px', borderRadius: on ? '999px 0 0 999px' : 999,
                        textDecoration: 'none', fontFamily: F, fontSize: 13, fontWeight: on ? 600 : 500,
                        color: on ? SIDE.activeText(isDark) : 'rgb(255 255 255 / 0.9)',
                      }}>
                      {/* KMS Theme: the light "tab" slides from the old menu item to the new one */}
                      {on && <motion.span layoutId={onNavigate ? 'side-active-drawer' : 'side-active'} className="hmc-pill" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                      <span className="press-child relative z-[1] flex items-center gap-[13px] min-w-0 flex-1" >
                        <span className="inline-flex shrink-0" aria-hidden="true">{item.icon}</span>
                        {!rail && <span className="min-w-0 flex-1 whitespace-nowrap overflow-hidden text-ellipsis">{item.label}</span>}
                      </span>
                    </NavLink>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  // Brand block at the top of the sidebar (darker, rounded bottom-right corner) with the collapse button.
  const sideHeader = (rail: boolean, extra?: React.ReactNode) => (
    <div className="shrink-0" style={{ background: SIDE.deep, borderBottomRightRadius: 36, padding: rail ? '14px 0 16px' : '14px 14px 16px 16px' }}>
      <div className="flex items-center gap-2.5" style={{ flexDirection: rail ? 'column' : 'row' }}>
        <button type="button" onClick={() => navigate('/')} title="Dashboard" aria-label="Project Tracking System – Dashboard"
          className="flex items-center gap-2.5 min-w-0 border-0 bg-transparent cursor-pointer p-0 text-left" style={{ flex: rail ? undefined : 1 }}>
          <span className="w-10 h-10 rounded-[11px] text-[#fff] grid place-items-center font-bold text-[14px] font-sans shrink-0 shadow-[0_0_0_2px_rgb(255_255_255_/_0.15)]" style={{ background: `linear-gradient(135deg, ${C.primary}, #5E99C9)` }}>PT</span>
          {!rail && (
            <span className="min-w-0 font-sans">
              <span className="block text-[13px] font-bold text-[#fff] leading-tight whitespace-nowrap overflow-hidden text-ellipsis">Project Tracking</span>
              <span className="block text-[11px] whitespace-nowrap" style={{ color: 'rgb(255 255 255 / 0.6)' }}>HMC · Build {commitId}</span>
            </span>
          )}
        </button>
        {extra}
      </div>
    </div>
  );

  const railToggle = !isTablet && (
    <button type="button" onClick={() => setCollapsed((value) => !value)}
      aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} title={collapsed ? 'Expand menu' : 'Collapse menu'}
      className="w-[34px] h-[34px] shrink-0 grid place-items-center rounded-[10px] border-0 cursor-pointer bg-transparent shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.18)]" style={{ color: 'rgb(255 255 255 / 0.85)' }}>
      {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
    </button>
  );

  const searchButton = isMobile ? (
    <button type="button" onClick={() => setSearchOpen(true)} aria-label="Search" title="Search" className="bg-transparent border-0 text-[#fff]" style={{ ...iconButton(isDark) }}>
      <Search size={17} />
    </button>
  ) : (
    <button type="button" onClick={() => setSearchOpen(true)} aria-label="Search projects and pages" title="Search"
      className="flex items-center gap-2 h-9 w-[260px] py-0 px-3 rounded-full cursor-pointer font-sans text-[13px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]" style={{ background: surface, border: `1px solid ${border}`, color: textMuted }}>
      <Search size={15} />
      <span>Search…</span>
      <kbd className="ml-auto font-sans text-[11px] py-px px-1.5 rounded-[5px]" style={{ border: `1px solid ${border}`, color: textMuted }}>
        {isMac ? '⌘K' : 'Ctrl K'}
      </kbd>
    </button>
  );

  const userMenu = user && (
    <UserMenu name={userName} email={user.email || ''} role={profile?.role || 'member'} roles={profile?.roles || []} isDark={isDark} isMobile={isMobile} onDark={isMobile}
      onTimesheet={() => navigate('/timesheet')} onSignOut={signOut}
      onSwitch={async (r) => {
        try { await switchRole(r); toast.success(`Now acting as ${ROLE_LABEL[r]}`); navigate('/'); }
        catch (e) { toast.error(e instanceof Error ? e.message : 'Could not switch role'); }
      }} />
  );

  return (
    <MotionConfig reducedMotion="user">
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden', background: page,
      ['--hmc-page' as string]: page, ['--hmc-accent' as string]: SIDE.accent } as React.CSSProperties}>
      {/* KMS Theme: soft spheres behind the page for the frosted cards (light mode only) */}
      <GlassBackdrop />
      {/* ── Sidebar (tablet = icon rail, PC = full or collapsed) ────────── */}
      {!isMobile && (
        <aside className="hmc-ease shrink-0 flex flex-col text-[#fff] relative z-[30]"  style={{ width: isRail ? 84 : 256, background: SIDE.bg }}>
          {sideHeader(isRail, railToggle)}
          {renderNav(isRail)}
        </aside>
      )}

      <div className="flex-1 min-w-0 flex flex-col relative z-[1]">
        {/* ── Top bar: phone = coloured bar with menu; tablet / PC = search, notifications, profile on the right ── */}
        {isMobile ? (
          <header className="flex items-center gap-1 h-14 py-0 px-1.5 shrink-0 text-[#fff] font-sans z-[100]" style={{ background: SIDE.bg }}>
            <button type="button" onClick={() => setDrawerOpen(true)} aria-label="Open menu" className="w-[42px] h-[42px] bg-transparent border-0 text-[#fff]" style={{ ...iconButton(isDark) }}>
              <Menu size={20} />
            </button>
            <button type="button" onClick={() => navigate('/')} className="flex items-center gap-2 border-0 bg-transparent p-0 cursor-pointer text-[#fff] font-sans">
              <span className="w-[30px] h-[30px] rounded-lg grid place-items-center font-bold text-[12px]" style={{ background: `linear-gradient(135deg, ${C.primary}, #5E99C9)` }}>PT</span>
              <span className="text-[13px] font-bold">Project Tracking</span>
            </button>
            <div className="ml-auto flex items-center gap-0.5">
              {searchButton}
              <NotificationBell isDark={isDark} isMobile onDark />
              {userMenu}
            </div>
          </header>
        ) : (
          <header className="flex items-center justify-end gap-2.5 h-[52px] py-0 px-6 shrink-0 font-sans z-[100] relative pointer-events-none [&>*]:pointer-events-auto" style={{ background: isDark ? page : 'transparent' }}>
            {searchButton}
            <NotificationBell isDark={isDark} isMobile={false} round />
            <button type="button" onClick={toggle} aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'} title={isDark ? 'Light mode' : 'Dark mode'}
              className="rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.06)]" style={{ ...iconButton(isDark), background: surface }}>
              {isDark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            {userMenu}
          </header>
        )}

        {/* ── Page ───────────────────────────────────────────────────────── */}
        {profile?.role === 'sponsor' && (
          <div role="status" className="shrink-0 flex items-center gap-2 py-1.5 px-4 text-[12px] font-sans bg-[#F3E8FF] text-[#6B21A8] border-b border-b-[#E9D5FF]">
            <b>View only</b> · Acting as Project Sponsor: every project and report is visible, nothing can be changed.
            {(profile.roles || []).length > 1 && <span className="text-[#7E22CE]">Switch role from your user menu to edit.</span>}
          </div>
        )}
        {/* PC / tablet: the page starts under the top bar's empty left side, so titles sit higher */}
        <main className={`flex-1 min-h-0 min-w-0 overflow-hidden${!isMobile && profile?.role !== 'sponsor' ? ' -mt-3' : ''}`}>
          <div ref={pageRef} data-solid={SOLID_PAGES.test(location.pathname) ? '' : undefined} className="h-full">
            <Outlet />
          </div>
        </main>

        {/* ── Phone bottom bar (white, rounded top; the current page's icon sits in a coloured pill) ── */}
        {isMobile && (
          <nav aria-label="Quick menu" className="flex shrink-0 py-1.5 px-2 font-sans shadow-[0_-6px_24px_rgba(30,27,75,0.12)]" style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom))', background: surface, borderRadius: '22px 22px 0 0' }}>
            {workspaceItems.filter((item) => !['/one-page', '/external-status', '/budget', '/methodology', '/notifications'].includes(item.to)).map((item) => {
              const on = isActivePath(item);
              return (
                <NavLink key={item.to} to={item.to} end={item.end}
                  style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, height: 54,
                    textDecoration: 'none', fontSize: 11, fontWeight: on ? 600 : 500, color: on ? SIDE.bg : textMuted }}>
                  <span aria-hidden="true" className="press-child relative grid place-items-center w-[46px] h-[30px] rounded-full"  style={{ color: on ? '#fff' : textMuted, transformOrigin: 'center' }}>
                    {on && <motion.span layoutId="tab-active" className="absolute inset-0 rounded-full" style={{ background: SIDE.bg }} transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                    <span className="relative grid">{item.icon}</span>
                  </span>
                  <span className="max-w-full whitespace-nowrap overflow-hidden text-ellipsis">{item.label}</span>
                </NavLink>
              );
            })}
            <button type="button" onClick={() => setDrawerOpen(true)} aria-label="More menu"
              className="flex-1 flex flex-col items-center justify-center gap-0.5 h-[54px] border-0 bg-transparent cursor-pointer text-[11px] font-medium font-sans" style={{ color: textMuted }}>
              <span aria-hidden="true" className="grid place-items-center w-[46px] h-[30px]"><MoreHorizontal size={18} /></span>
              More
            </button>
          </nav>
        )}
      </div>

      {/* Menu name next to an icon in the rail (fixed, so the scrolling menu does not cut it off) */}
      {tip && (
        <div role="tooltip" className="fixed z-[600] pointer-events-none bg-[#1E293B] text-[#fff] font-sans text-[13px] font-medium py-1.5 px-3 rounded-lg whitespace-nowrap shadow-[0_4px_16px_rgba(0,0,0,0.10)]" style={{ left: tip.x, top: tip.y, transform: 'translateY(-50%)' }}>
          {tip.label}
        </div>
      )}

      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} pages={searchPages} />

      {/* ── Phone drawer ──────────────────────────────────────────────── */}
      {isMobile && drawerOpen && (
        <div role="dialog" aria-modal="true" aria-label="Menu" className="fixed inset-0 z-[400]">
          <div className={cx('animate-fade-in', 'absolute inset-0 bg-[rgba(15,23,42,0.45)]')} onClick={() => setDrawerOpen(false)}  />
          <div className={cx('animate-drawer-in', 'absolute top-0 bottom-0 left-0 w-[290px] max-w-[88%] text-[#fff] flex flex-col shadow-[0_4px_16px_rgba(0,0,0,0.10)]')}  style={{ background: SIDE.bg }}>
            {sideHeader(false, (
              <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Close menu"
                className="w-10 h-10 grid place-items-center border-0 rounded-[10px] bg-transparent text-[#fff] cursor-pointer">
                <X size={20} />
              </button>
            ))}
            {renderNav(false, () => setDrawerOpen(false))}
          </div>
        </div>
      )}
    </div>
    </MotionConfig>
  );
}
