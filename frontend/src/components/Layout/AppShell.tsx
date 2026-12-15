import toast from 'react-hot-toast';
import React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { parseISO, isValid } from 'date-fns';
import {
  Bell, BellRing, BookOpen, ChevronDown, Clock3, FileText, FolderKanban, Wallet, LayoutDashboard, ListChecks, LogOut, Mail, Menu, MoreHorizontal, Moon, PanelLeftClose,
  PanelLeftOpen, Presentation, Search, Settings, StickyNote, Sun, Users, X,
} from 'lucide-react';
import { fmtDate } from '../../utils';
import { useStore } from '../../store';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { C } from '../Common';
import CommandPalette from './CommandPalette';
import { useRolePermissions } from '../../hooks/useRolePermissions';
import { ROLE_LABEL, useProjectsAccess } from '../../services/access';
import type { UserRole } from '../../types';
import { MotionConfig, motion } from 'motion/react';
import GlassBackdrop from '../../theme/GlassBackdrop';
import { createRevealer, fadePage, installRipple, isCalm } from '../../theme/reveal';

const F = 'Poppins, sans-serif';
const SIDEBAR_KEY = 'hmc-sidebar-collapsed';
/** Working pages (project workspace, reports, settings, methodology, timesheet) keep solid white cards: sharp text, no blur. */
const SOLID_PAGES = /^\/(projects\/[^/]+|one-page|external-status|methodology|timesheet|admin\/settings)/;
/** Page identity for the entrance fade: switching tabs inside one project is not a new page. */
const pageKey = (path: string) => (path.match(/^\/projects\/[^/]+/)?.[0] ?? path);

/**
 * Sidebar colours (layout as in project-home "Sage"; project-hmc brand blue #0C4C7D).
 * For project-home's sage green use bg '#4a5652', deep '#414c48', accent '#d6a531'.
 */
const SIDE = {
  bg: '#0C4C7D',
  deep: '#093A60',
  accent: '#F5B83D',
  activeText: (isDark: boolean) => (isDark ? '#B8D3EA' : C.primary),
};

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
const TEAM_ITEMS = [{ to: '/admin/users', label: 'Team members', icon: <Users size={18} /> }];
const ADMIN_ITEMS: NavItem[] = [
  { to: '/admin/users', label: 'Users', icon: <Users size={18} /> },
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
  const permissions = useRolePermissions();
  // One Page follows the project "onepage" screen permission.
  const accessMap = useProjectsAccess();
  const canBudget = ['admin', 'sponsor', 'team_lead'].includes(profile?.role || '') || [...(accessMap?.values() || [])].some((a) => a.canViewBudget);
  const workspaceItems = WORKSPACE_ITEMS.filter((item) => (!['/one-page', '/external-status'].includes(item.to) || permissions.isTabVisible('onepage')) && (!['/budget', '/notifications'].includes(item.to) || canBudget));
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const searchPages = React.useMemo(
    () => [...workspaceItems, ...(isAdmin ? ADMIN_ITEMS : isTeamLead ? TEAM_ITEMS : [])].map(({ to, label }) => ({ to, label })),
    [isAdmin, workspaceItems.length], // eslint-disable-line react-hooks/exhaustive-deps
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
    ...(isAdmin ? [{ label: 'Admin', items: ADMIN_ITEMS }] : isTeamLead ? [{ label: 'Team', items: TEAM_ITEMS }] : []),
  ];
  const isActivePath = (item: NavItem) => (item.end ? location.pathname === item.to : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`));
  // The group of the current page starts open; other foldable groups start closed.
  const [openGroup, setOpenGroup] = React.useState<string | null>(() => groups.find((g) => !g.fixed && g.items.some(isActivePath))?.label ?? null);

  /** Sidebar menu (project-home "Sage" style). `rail` = icons only, labels as tooltips. */
  const renderNav = (rail: boolean, onNavigate?: () => void) => (
    <nav aria-label="Main menu" className="hmc-side-scroll" onScroll={() => setTip(null)}
      style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '22px 0 16px' }}>
      {groups.map((g, gi) => {
        const foldable = !g.fixed;
        const open = !foldable || openGroup === g.label || rail;
        const here = g.items.some(isActivePath);
        return (
          <div key={g.label} style={{ marginTop: gi > 0 ? 6 : 0 }}>
            {rail ? (
              gi > 0 && <div aria-hidden="true" style={{ height: 1, margin: '8px 18px', background: 'rgb(255 255 255 / 0.25)' }} />
            ) : (
              <button type="button" disabled={!foldable} aria-expanded={foldable ? open : undefined}
                onClick={() => foldable && setOpenGroup((x) => (x === g.label ? null : g.label))}
                style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '10px 20px 10px 26px', border: 0, background: 'transparent',
                  color: '#fff', fontFamily: F, fontSize: 13, fontWeight: 600, textAlign: 'left', cursor: foldable ? 'pointer' : 'default' }}>
                <span style={{ flex: 1 }}>{g.label}</span>
                {foldable && !open && here && <span aria-label="Current page is in this group" style={{ width: 6, height: 6, borderRadius: '50%', background: '#fff' }} />}
                {foldable && <ChevronDown size={14} style={{ transition: 'transform 0.2s', transform: open ? 'rotate(180deg)' : 'none' }} aria-hidden="true" />}
              </button>
            )}
            {open && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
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
                      <span className="press-child" style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: 13, minWidth: 0, flex: 1 }}>
                        <span style={{ display: 'inline-flex', flexShrink: 0 }} aria-hidden="true">{item.icon}</span>
                        {!rail && <span style={{ minWidth: 0, flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>}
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
    <div style={{ flexShrink: 0, background: SIDE.deep, borderBottomRightRadius: 36, padding: rail ? '14px 0 16px' : '14px 14px 16px 16px' }}>
      <div style={{ display: 'flex', flexDirection: rail ? 'column' : 'row', alignItems: 'center', gap: 10 }}>
        <button type="button" onClick={() => navigate('/')} title="Dashboard" aria-label="Project Tracking System – Dashboard"
          style={{ display: 'flex', alignItems: 'center', gap: 10, flex: rail ? undefined : 1, minWidth: 0, border: 0, background: 'transparent', cursor: 'pointer', padding: 0, textAlign: 'left' }}>
          <span style={{ width: 40, height: 40, borderRadius: 11, background: `linear-gradient(135deg, ${C.primary}, #5E99C9)`, color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 14, fontFamily: F, flexShrink: 0, boxShadow: '0 0 0 2px rgb(255 255 255 / 0.15)' }}>PT</span>
          {!rail && (
            <span style={{ minWidth: 0, fontFamily: F }}>
              <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#fff', lineHeight: 1.25, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Project Tracking</span>
              <span style={{ display: 'block', fontSize: 11, color: 'rgb(255 255 255 / 0.6)', whiteSpace: 'nowrap' }}>HMC · Build {commitId}</span>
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
      style={{ width: 34, height: 34, flexShrink: 0, display: 'grid', placeItems: 'center', borderRadius: 10, border: 0, cursor: 'pointer',
        background: 'transparent', color: 'rgb(255 255 255 / 0.85)', boxShadow: 'inset 0 0 0 1px rgb(255 255 255 / 0.18)' }}>
      {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
    </button>
  );

  const searchButton = isMobile ? (
    <button type="button" onClick={() => setSearchOpen(true)} aria-label="Search" title="Search" style={{ ...iconButton(isDark), background: 'transparent', border: 0, color: '#fff' }}>
      <Search size={17} />
    </button>
  ) : (
    <button type="button" onClick={() => setSearchOpen(true)} aria-label="Search projects and pages" title="Search"
      style={{
        display: 'flex', alignItems: 'center', gap: 8, height: 36, width: 260, padding: '0 12px', borderRadius: 999, cursor: 'pointer', fontFamily: F,
        background: surface, border: `1px solid ${border}`, color: textMuted, fontSize: 13, boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
      }}>
      <Search size={15} />
      <span>Search…</span>
      <kbd style={{ marginLeft: 'auto', fontFamily: F, fontSize: 11, padding: '1px 6px', borderRadius: 5, border: `1px solid ${border}`, color: textMuted }}>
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
        <aside className="hmc-ease" style={{ width: isRail ? 84 : 256, flexShrink: 0, display: 'flex', flexDirection: 'column', background: SIDE.bg, color: '#fff', position: 'relative', zIndex: 30 }}>
          {sideHeader(isRail, railToggle)}
          {renderNav(isRail)}
        </aside>
      )}

      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', position: 'relative', zIndex: 1 }}>
        {/* ── Top bar: phone = coloured bar with menu; tablet / PC = search, notifications, profile on the right ── */}
        {isMobile ? (
          <header style={{ display: 'flex', alignItems: 'center', gap: 4, height: 56, padding: '0 6px', flexShrink: 0, background: SIDE.bg, color: '#fff', fontFamily: F, zIndex: 100 }}>
            <button type="button" onClick={() => setDrawerOpen(true)} aria-label="Open menu" style={{ ...iconButton(isDark), width: 42, height: 42, background: 'transparent', border: 0, color: '#fff' }}>
              <Menu size={20} />
            </button>
            <button type="button" onClick={() => navigate('/')} style={{ display: 'flex', alignItems: 'center', gap: 8, border: 0, background: 'transparent', padding: 0, cursor: 'pointer', color: '#fff', fontFamily: F }}>
              <span style={{ width: 30, height: 30, borderRadius: 8, background: `linear-gradient(135deg, ${C.primary}, #5E99C9)`, display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 12 }}>PT</span>
              <span style={{ fontSize: 13, fontWeight: 700 }}>Project Tracking</span>
            </button>
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 2 }}>
              {searchButton}
              <NotificationBell isDark={isDark} isMobile onDark />
              {userMenu}
            </div>
          </header>
        ) : (
          <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, height: 60, padding: '0 24px', flexShrink: 0, background: isDark ? page : 'transparent', fontFamily: F, zIndex: 100 }}>
            {searchButton}
            <NotificationBell isDark={isDark} isMobile={false} round />
            <button type="button" onClick={toggle} aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'} title={isDark ? 'Light mode' : 'Dark mode'}
              style={{ ...iconButton(isDark), borderRadius: 999, background: surface, boxShadow: '0 1px 2px rgba(0,0,0,0.06)' }}>
              {isDark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            {userMenu}
          </header>
        )}

        {/* ── Page ───────────────────────────────────────────────────────── */}
        {profile?.role === 'sponsor' && (
          <div role="status" style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, padding: '6px 16px', fontSize: 12, fontFamily: F, background: '#F3E8FF', color: '#6B21A8', borderBottom: '1px solid #E9D5FF' }}>
            <b>View only</b> · Acting as Project Sponsor: every project and report is visible, nothing can be changed.
            {(profile.roles || []).length > 1 && <span style={{ color: '#7E22CE' }}>Switch role from your user menu to edit.</span>}
          </div>
        )}
        <main style={{ flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
          <div ref={pageRef} data-solid={SOLID_PAGES.test(location.pathname) ? '' : undefined} style={{ height: '100%' }}>
            <Outlet />
          </div>
        </main>

        {/* ── Phone bottom bar (white, rounded top; the current page's icon sits in a coloured pill) ── */}
        {isMobile && (
          <nav aria-label="Quick menu" style={{
            display: 'flex', flexShrink: 0, padding: '6px 8px', paddingBottom: 'max(6px, env(safe-area-inset-bottom))', fontFamily: F,
            background: surface, borderRadius: '22px 22px 0 0', boxShadow: '0 -6px 24px rgba(30, 27, 75, 0.12)',
          }}>
            {workspaceItems.filter((item) => !['/one-page', '/external-status', '/budget', '/methodology', '/notifications'].includes(item.to)).map((item) => {
              const on = isActivePath(item);
              return (
                <NavLink key={item.to} to={item.to} end={item.end}
                  style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, height: 54,
                    textDecoration: 'none', fontSize: 11, fontWeight: on ? 600 : 500, color: on ? SIDE.bg : textMuted }}>
                  <span aria-hidden="true" className="press-child" style={{ position: 'relative', display: 'grid', placeItems: 'center', width: 46, height: 30, borderRadius: 999, color: on ? '#fff' : textMuted, transformOrigin: 'center' }}>
                    {on && <motion.span layoutId="tab-active" style={{ position: 'absolute', inset: 0, borderRadius: 999, background: SIDE.bg }} transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                    <span style={{ position: 'relative', display: 'grid' }}>{item.icon}</span>
                  </span>
                  <span style={{ maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>
                </NavLink>
              );
            })}
            <button type="button" onClick={() => setDrawerOpen(true)} aria-label="More menu"
              style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, height: 54, border: 0, background: 'transparent', cursor: 'pointer', fontSize: 11, fontWeight: 500, color: textMuted, fontFamily: F }}>
              <span aria-hidden="true" style={{ display: 'grid', placeItems: 'center', width: 46, height: 30 }}><MoreHorizontal size={18} /></span>
              More
            </button>
          </nav>
        )}
      </div>

      {/* Menu name next to an icon in the rail (fixed, so the scrolling menu does not cut it off) */}
      {tip && (
        <div role="tooltip" style={{ position: 'fixed', left: tip.x, top: tip.y, transform: 'translateY(-50%)', zIndex: 600, pointerEvents: 'none',
          background: '#1E293B', color: '#fff', fontFamily: F, fontSize: 13, fontWeight: 500, padding: '6px 12px', borderRadius: 8, whiteSpace: 'nowrap', boxShadow: C.shadow2 }}>
          {tip.label}
        </div>
      )}

      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} pages={searchPages} />

      {/* ── Phone drawer ──────────────────────────────────────────────── */}
      {isMobile && drawerOpen && (
        <div role="dialog" aria-modal="true" aria-label="Menu" style={{ position: 'fixed', inset: 0, zIndex: 400 }}>
          <div className="animate-fade-in" onClick={() => setDrawerOpen(false)} style={{ position: 'absolute', inset: 0, background: 'rgba(15,23,42,0.45)' }} />
          <div className="animate-drawer-in" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: 290, maxWidth: '88%', background: SIDE.bg, color: '#fff', display: 'flex', flexDirection: 'column', boxShadow: C.shadow2 }}>
            {sideHeader(false, (
              <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Close menu"
                style={{ width: 40, height: 40, display: 'grid', placeItems: 'center', border: 0, borderRadius: 10, background: 'transparent', color: '#fff', cursor: 'pointer' }}>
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

function iconButton(isDark: boolean): React.CSSProperties {
  return {
    width: 34, height: 34, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10,
    background: isDark ? '#334155' : '#F8FAFC', border: `1px solid ${isDark ? '#475569' : '#E2E8F0'}`,
    cursor: 'pointer', color: isDark ? '#F8FAFC' : '#475569', flexShrink: 0,
  };
}

/** Due / overdue tasks and milestones from the data currently loaded (same rules as before). */
function NotificationBell({ isDark, isMobile, onDark = false, round = false }: { isDark: boolean; isMobile: boolean; /** on the coloured phone bar */ onDark?: boolean; /** white circle (PC bar) */ round?: boolean }) {
  const tasks = useStore((state) => state.tasks);
  const milestones = useStore((state) => state.milestones);
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const parseDate = (value: string) => {
    if (!value) return null;
    const d = parseISO(value);
    return isValid(d) ? d : null;
  };
  // Due dates are date-only, so compare with the start of today: "due today" is upcoming.
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const endIn7 = new Date(today);
  endIn7.setDate(endIn7.getDate() + 7);
  const dueIn10 = new Date(today);
  dueIn10.setDate(dueIn10.getDate() + 10);

  const open_ = tasks.filter((t) => t.percentComplete < 100);
  const overdue = open_.filter((t) => { const due = parseDate(t.endDate); return due && due < today; })
    .map((t) => ({ id: t.id, title: `Task: ${t.taskName}`, subtitle: `Due ${fmtDate(t.endDate)}`, overdue: true }));
  const upcoming = open_.filter((t) => { const due = parseDate(t.endDate); return due && due >= today && due <= endIn7; })
    .map((t) => ({ id: t.id, title: `Task: ${t.taskName}`, subtitle: `Due ${fmtDate(t.endDate)}`, overdue: false }));
  const dueMilestones = milestones
    .filter((m) => String(m.status).toLowerCase() === 'pending')
    .filter((m) => { const due = parseDate(m.dueDate); return due && due <= dueIn10; })
    .map((m) => {
      const due = parseDate(m.dueDate);
      return { id: m.id, title: `Milestone: ${m.name}`, subtitle: m.billingDate ? `Billing ${fmtDate(m.billingDate)}` : `Due ${fmtDate(m.dueDate)}`, overdue: !!due && due < today };
    });
  const items = [...overdue, ...upcoming, ...dueMilestones];

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" onClick={() => setOpen((value) => !value)} aria-label={`Notifications, ${items.length}`} title="Notifications"
        style={{ ...iconButton(isDark), position: 'relative',
          ...(onDark ? { background: 'transparent', border: 0, color: '#fff' } : {}),
          ...(round ? { borderRadius: 999, background: isDark ? '#1E293B' : C.white, boxShadow: '0 1px 2px rgba(0,0,0,0.06)' } : {}) }}>
        <Bell size={17} />
        {items.length > 0 && (
          <span style={{ position: 'absolute', top: -4, right: -4, minWidth: 16, height: 16, padding: '0 4px', borderRadius: 999, background: C.red, color: '#fff', fontSize: 11, fontWeight: 700, display: 'grid', placeItems: 'center' }}>
            {items.length > 99 ? '99+' : items.length}
          </span>
        )}
      </button>
      {open && (
        <div className="glass-pop animate-drop-in" style={{
          position: isMobile ? 'fixed' : 'absolute', top: isMobile ? 56 : 42, right: isMobile ? 12 : 0, left: isMobile ? 12 : 'auto',
          width: isMobile ? 'auto' : 320, background: C.white, border: `1px solid ${C.border}`, borderRadius: 14,
          boxShadow: C.shadow2, zIndex: 300, padding: 12, maxHeight: 360, overflowY: 'auto', fontFamily: F,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>Notifications</div>
            <span style={{ fontSize: 11, color: C.text3 }}>{items.length} items</span>
          </div>
          {items.length === 0 ? (
            <div style={{ color: C.text2, fontSize: 13 }}>No new notifications.</div>
          ) : items.map((item) => (
            <div key={item.id} style={{
              padding: '10px 12px', borderRadius: 12, marginBottom: 8, display: 'flex', flexDirection: 'column', gap: 4,
              border: `1px solid ${item.overdue ? C.red : C.green}`, background: item.overdue ? '#FEF2F2' : '#ECFDF5',
            }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{item.title}</div>
              <div style={{ fontSize: 11, color: C.text2 }}>{item.subtitle}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function UserMenu({ name, email, role, roles, isDark, isMobile, onDark = false, onTimesheet, onSignOut, onSwitch }: {
  name: string; email: string; role: string; roles: UserRole[]; isDark: boolean; isMobile: boolean; /** on the coloured phone bar */ onDark?: boolean;
  onTimesheet: () => void; onSignOut: () => void; onSwitch: (role: UserRole) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const roleLabel = ROLE_LABEL[role as UserRole] || role;
  const menuButton: React.CSSProperties = { display: 'block', width: '100%', textAlign: 'left', padding: '10px 14px', border: 0, background: 'transparent', fontSize: 13, cursor: 'pointer', color: C.text, fontFamily: F };

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      {/* Avatar in a ring (as in project-home); on PC a white pill with name and role */}
      <button type="button" onClick={() => setOpen((value) => !value)} aria-label="Account menu" aria-expanded={open}
        style={{ display: 'flex', alignItems: 'center', gap: 10, height: 44, padding: isMobile ? 4 : '0 12px 0 3px', border: 0, borderRadius: 999, cursor: 'pointer', fontFamily: F,
          background: isMobile ? 'transparent' : isDark ? '#1E293B' : C.white, boxShadow: isMobile ? 'none' : '0 1px 2px rgba(0,0,0,0.06)' }}>
        <span className="hmc-ring" style={{ width: 38, height: 38, borderRadius: '50%', padding: 2.5, display: 'grid', flexShrink: 0 }}>
          <span style={{ borderRadius: '50%', padding: 2, display: 'grid', background: onDark ? SIDE.bg : isDark ? '#1E293B' : C.white }}>
            <span style={{ borderRadius: '50%', background: C.primaryBg, color: C.primary, display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 700 }}>
              {name.substring(0, 2).toUpperCase()}
            </span>
          </span>
        </span>
        {!isMobile && (
          <>
            <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.25, minWidth: 0 }}>
              <span style={{ maxWidth: 180, fontSize: 13, fontWeight: 600, color: isDark ? '#F1F5F9' : C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
              <span style={{ fontSize: 11, fontWeight: 500, padding: '0 8px', borderRadius: 999, background: C.primaryBg, color: C.primary }}>{roleLabel}</span>
            </span>
            <ChevronDown size={14} color={isDark ? '#94A3B8' : C.text3} style={{ transition: 'transform 0.2s', transform: open ? 'rotate(180deg)' : 'none' }} />
          </>
        )}
      </button>
      {open && (
        <div className="glass-pop animate-drop-in" style={{ position: 'absolute', right: 0, top: 52, width: 230, background: C.white, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: C.shadow2, overflow: 'hidden', zIndex: 300 }}>
          <div style={{ padding: '10px 14px', borderBottom: `1px solid ${C.border}`, fontFamily: F }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</div>
            <div style={{ fontSize: 11, color: C.text2, overflow: 'hidden', textOverflow: 'ellipsis' }}>{email}</div>
            <div style={{ fontSize: 11, color: C.text2 }}>Acting as: <b style={{ color: C.primary }}>{roleLabel}</b></div>
          </div>
          {roles.length > 1 && (
            <div role="group" aria-label="Switch role" style={{ padding: '6px 0', borderBottom: `1px solid ${C.border}` }}>
              <div style={{ padding: '2px 14px 4px', fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', color: C.text3 }}>SWITCH ROLE</div>
              {roles.map((r) => (
                <button key={r} type="button" disabled={r === role} aria-pressed={r === role}
                  onClick={() => { setOpen(false); onSwitch(r); }}
                  style={{ ...menuButton, padding: '7px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: r === role ? 'default' : 'pointer', fontWeight: r === role ? 700 : 400, color: r === role ? C.primary : C.text }}>
                  {ROLE_LABEL[r]}{r === role && <span style={{ fontSize: 11 }}>✓</span>}
                </button>
              ))}
            </div>
          )}
          <button type="button" onClick={() => { setOpen(false); onTimesheet(); }} style={menuButton}>My Timesheet</button>
          <button type="button" onClick={() => { setOpen(false); onSignOut(); }} style={{ ...menuButton, borderTop: `1px solid ${C.border}`, color: C.red, display: 'flex', alignItems: 'center', gap: 8 }}>
            <LogOut size={14} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
