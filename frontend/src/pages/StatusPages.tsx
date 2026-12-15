import React from 'react';
import { Link } from 'react-router-dom';
import { C } from '../components/Common';

function StatusPage({ title, message }: { title: string; message: string }) {
  return (
    <div className="p-8 font-sans">
      <h2 className="mt-0 mx-0 mb-1.5 text-[16px] text-ink">{title}</h2>
      <p className="mt-0 mx-0 mb-4 text-[13px] text-ink-2">{message}</p>
      <Link to="/" style={{ fontSize: 13, color: C.primary, fontWeight: 600 }}>Back to Dashboard</Link>
    </div>
  );
}

export function ForbiddenPage() {
  return <StatusPage title="403 — No access" message="This page is for administrators. Ask an admin if you need access." />;
}

export function NotFoundPage() {
  return <StatusPage title="Page not found" message="The link may be wrong or the page has moved." />;
}
