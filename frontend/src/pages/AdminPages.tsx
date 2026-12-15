import React from 'react';
import { Outlet } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { ForbiddenPage } from './StatusPages';

/** Route guard for /admin/*: non-admins get a 403 page instead of an empty screen. */
export function AdminOnly() {
  const { profile } = useAuth();
  if (profile?.role !== 'admin') return <ForbiddenPage />;
  return <Outlet />;
}

/** /admin/users: Super Admins, and Team Leads for the people of their own team. */
export function UsersGuard({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  if (profile?.role !== 'admin' && profile?.role !== 'team_lead') return <ForbiddenPage />;
  return <>{children}</>;
}

/** Scrollable page body used by the routed screens. */
export function PageBody({ children }: { children: React.ReactNode }) {
  return <div className="h-full overflow-y-auto p-6 box-border">{children}</div>;
}
