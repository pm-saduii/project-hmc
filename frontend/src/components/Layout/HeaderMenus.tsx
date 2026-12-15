import { cx } from '../../utils/cx';
import React from 'react';
import { parseISO, isValid } from 'date-fns';
import { Bell, ChevronDown, LogOut } from 'lucide-react';
import { fmtDate } from '../../utils';
import { milestones as msData, tasks as tasksData } from '../../queries/projectData';
import type { Milestone, Task, UserRole } from '../../types';
import { C } from '../Common';
import { ROLE_LABEL } from '../../services/access';

/* The header menus of AppShell: notification bell and user menu. */
const NO_MILESTONES: Milestone[] = [];
const NO_TASKS: Task[] = [];
export const F = 'Poppins, sans-serif';
/** Sidebar colours (shared with AppShell). */
export const SIDE = {
  bg: '#0C4C7D',
  deep: '#093A60',
  accent: '#F5B83D',
  activeText: (isDark: boolean) => (isDark ? '#B8D3EA' : C.primary),
};

export function iconButton(isDark: boolean): React.CSSProperties {
  return {
    width: 34, height: 34, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10,
    background: isDark ? '#334155' : '#F8FAFC', border: `1px solid ${isDark ? '#475569' : '#E2E8F0'}`,
    cursor: 'pointer', color: isDark ? '#F8FAFC' : '#475569', flexShrink: 0,
  };
}

/** Due / overdue tasks and milestones from the data currently loaded (same rules as before). */
export function NotificationBell({ isDark, isMobile, onDark = false, round = false }: { isDark: boolean; isMobile: boolean; /** on the coloured phone bar */ onDark?: boolean; /** white circle (PC bar) */ round?: boolean }) {
  const tasks = tasksData.useAllLoaded().data ?? NO_TASKS;
  const milestones = msData.useAllLoaded().data ?? NO_MILESTONES;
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
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((value) => !value)} aria-label={`Notifications, ${items.length}`} title="Notifications"
        className="relative" style={{ ...iconButton(isDark), ...(onDark ? { background: 'transparent', border: 0, color: '#fff' } : {}), ...(round ? { borderRadius: 999, background: isDark ? '#1E293B' : C.white, boxShadow: '0 1px 2px rgba(0,0,0,0.06)' } : {}) }}>
        <Bell size={17} />
        {items.length > 0 && (
          <span className="absolute -top-1 -right-1 min-w-4 h-4 py-0 px-1 rounded-full bg-red-500 text-[#fff] text-[11px] font-bold grid place-items-center">
            {items.length > 99 ? '99+' : items.length}
          </span>
        )}
      </button>
      {open && (
        <div className={cx('glass-pop animate-drop-in', 'bg-white border border-line rounded-[14px] shadow-[0_4px_16px_rgba(0,0,0,0.10)] z-[300] p-3 max-h-[360px] overflow-y-auto font-sans')}  style={{ position: isMobile ? 'fixed' : 'absolute', top: isMobile ? 56 : 42, right: isMobile ? 12 : 0, left: isMobile ? 12 : 'auto', width: isMobile ? 'auto' : 320 }}>
          <div className="flex items-center justify-between mb-2.5">
            <div className="text-[13px] font-bold text-ink">Notifications</div>
            <span className="text-[11px] text-ink-3">{items.length} items</span>
          </div>
          {items.length === 0 ? (
            <div className="text-ink-2 text-[13px]">No new notifications.</div>
          ) : items.map((item) => (
            <div key={item.id} className="py-2.5 px-3 rounded-xl mb-2 flex flex-col gap-1" style={{ border: `1px solid ${item.overdue ? C.red : C.green}`, background: item.overdue ? '#FEF2F2' : '#ECFDF5' }}>
              <div className="text-[13px] font-bold text-ink">{item.title}</div>
              <div className="text-[11px] text-ink-2">{item.subtitle}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function UserMenu({ name, email, role, roles, isDark, isMobile, onDark = false, onTimesheet, onSignOut, onSwitch }: {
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
    <div ref={ref} className="relative">
      {/* Avatar in a ring (as in project-home); on PC a white pill with name and role */}
      <button type="button" onClick={() => setOpen((value) => !value)} aria-label="Account menu" aria-expanded={open}
        className="flex items-center gap-2.5 h-11 border-0 rounded-full cursor-pointer font-sans" style={{ padding: isMobile ? 4 : '0 12px 0 3px', background: isMobile ? 'transparent' : isDark ? '#1E293B' : C.white, boxShadow: isMobile ? 'none' : '0 1px 2px rgba(0,0,0,0.06)' }}>
        <span className="hmc-ring w-[38px] h-[38px] rounded-full p-[2.5px] grid shrink-0" >
          <span className="rounded-full p-0.5 grid" style={{ background: onDark ? SIDE.bg : isDark ? '#1E293B' : C.white }}>
            <span className="rounded-full bg-brand-light text-brand grid place-items-center text-[11px] font-bold">
              {name.substring(0, 2).toUpperCase()}
            </span>
          </span>
        </span>
        {!isMobile && (
          <>
            <span className="flex flex-col items-start leading-tight min-w-0">
              <span className="max-w-[180px] text-[13px] font-semibold whitespace-nowrap overflow-hidden text-ellipsis" style={{ color: isDark ? '#F1F5F9' : C.text }}>{name}</span>
              <span className="text-[11px] font-medium py-0 px-2 rounded-full bg-brand-light text-brand">{roleLabel}</span>
            </span>
            <ChevronDown size={14} color={isDark ? '#94A3B8' : C.text3} style={{ transition: 'transform 0.2s', transform: open ? 'rotate(180deg)' : 'none' }} />
          </>
        )}
      </button>
      {open && (
        <div className={cx('glass-pop animate-drop-in', 'absolute right-0 top-[52px] w-[230px] bg-white border border-line rounded-xl shadow-[0_4px_16px_rgba(0,0,0,0.10)] overflow-hidden z-[300]')} >
          <div className="py-2.5 px-3.5 border-b border-b-line font-sans">
            <div className="text-[13px] font-semibold text-ink overflow-hidden text-ellipsis">{name}</div>
            <div className="text-[11px] text-ink-2 overflow-hidden text-ellipsis">{email}</div>
            <div className="text-[11px] text-ink-2">Acting as: <b className="text-brand">{roleLabel}</b></div>
          </div>
          {roles.length > 1 && (
            <div role="group" aria-label="Switch role" className="py-1.5 px-0 border-b border-b-line">
              <div className="pt-0.5 px-3.5 pb-1 text-[10px] font-bold tracking-[0.06em] text-ink-3">SWITCH ROLE</div>
              {roles.map((r) => (
                <button key={r} type="button" disabled={r === role} aria-pressed={r === role}
                  onClick={() => { setOpen(false); onSwitch(r); }}
                  className="py-[7px] px-3.5 flex justify-between items-center" style={{ ...menuButton, cursor: r === role ? 'default' : 'pointer', fontWeight: r === role ? 700 : 400, color: r === role ? C.primary : C.text }}>
                  {ROLE_LABEL[r]}{r === role && <span className="text-[11px]">✓</span>}
                </button>
              ))}
            </div>
          )}
          <button type="button" onClick={() => { setOpen(false); onTimesheet(); }} style={menuButton}>My Timesheet</button>
          <button type="button" onClick={() => { setOpen(false); onSignOut(); }} className="border-t border-t-line text-red-500 flex items-center gap-2" style={{ ...menuButton }}>
            <LogOut size={14} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
