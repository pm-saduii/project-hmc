import React from 'react';
import toast from 'react-hot-toast';
import Swal from 'sweetalert2';
import 'sweetalert2/dist/sweetalert2.min.css';
import { Mail } from 'lucide-react';
import { supabase } from '../services/supabase';
import { Btn, C } from '../components/Common';
import { useQueryClient } from '@tanstack/react-query';
import { errorText, qk, useEmailLogs } from '../queries';
import { cx } from '../utils/cx';

export default function EmailLogsPage() {
  const [sendingAll, setSendingAll] = React.useState(false);

  const sendRemindersNow = async () => {
    setSendingAll(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      const res = await fetch('/api/send-task-reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
        body: JSON.stringify({ force: true }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result?.error || 'Send email failed');
      const results = Array.isArray(result.results) ? result.results : [];
      const sentCount = results.filter((r: any) => r.recipient && !r.error).length;
      const failedCount = results.filter((r: any) => r.recipient && r.error).length;
      if (failedCount) toast.error(`Failed to send to ${failedCount} recipient(s)`);
      toast.success(`Sent reminders to ${sentCount} recipient(s)`);
      await reloadLogs();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to send email reminders');
    } finally {
      setSendingAll(false);
    }
  };
  const qc = useQueryClient();
  const logsQ = useEmailLogs();
  const logs = logsQ.data ?? [];
  const loading = logsQ.isPending || logsQ.isFetching;
  const [actionError, setError] = React.useState<string | null>(null);
  const error = actionError ?? (logsQ.error ? errorText(logsQ.error, 'Failed to load') : null);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [filterProject, setFilterProject] = React.useState('');
  const [deleting, setDeleting] = React.useState(false);

  const reloadLogs = async () => {
    setError(null);
    setSelectedIds([]);
    await qc.invalidateQueries({ queryKey: qk.emailLogs });
  };

  const handleDeleteSelected = async () => {
    if (!selectedIds.length) return;
    const confirmation = await Swal.fire({
      title: 'Delete selected email logs?',
      text: `${selectedIds.length} log(s) will be permanently deleted.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Delete logs',
      cancelButtonText: 'Cancel',
      confirmButtonColor: C.red,
      cancelButtonColor: C.text3,
      reverseButtons: true,
      focusCancel: true,
    });
    if (!confirmation.isConfirmed) return;
    setDeleting(true);
    try {
      const { error } = await supabase.from('email_reminder_logs').delete().in('id', selectedIds);
      if (error) throw new Error(error.message);
      await reloadLogs();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete logs');
    } finally {
      setDeleting(false);
    }
  };

  const filteredLogs = filterProject
    ? logs.filter((l) =>
        (l.project_name || '').toLowerCase().includes(filterProject.toLowerCase()) ||
        (l.project_code || '').toLowerCase().includes(filterProject.toLowerCase())
      )
    : logs;

  // Status / type badges: sent = green, failed = red, skipped = grey.
  const statusClass = (s: string) => (s === 'sent' ? 'bg-emerald-100 text-emerald-500' : s === 'failed' ? 'bg-red-100 text-red-500' : 'bg-page-2 text-ink-3');

  const fmtTime = (iso: string | null) => {
    if (!iso) return '-';
    try {
      return new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch {
      return iso;
    }
  };

  return (
    <div className="p-6">
      <div className="flex w-full flex-col rounded-xl border border-line bg-white shadow-[0_1px_3px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.04)]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex items-center gap-2">
            <Mail size={16} color={C.primary} />
            <span className="font-sans text-[16px] font-bold text-ink">Email Logs</span>
            <span className="text-[13px] text-ink-2">({filteredLogs.length} records)</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              placeholder="Filter by project..."
              value={filterProject}
              onChange={(e) => setFilterProject(e.target.value)}
              className="w-[180px] rounded-lg border border-line px-2.5 py-1.5 text-[13px] text-ink outline-none"
            />
            <button
              type="button"
              disabled={!selectedIds.length || deleting}
              onClick={handleDeleteSelected}
              className={cx('whitespace-nowrap rounded-lg border px-3 py-2 text-[13px] font-bold',
                selectedIds.length ? 'cursor-pointer border-red-500 bg-red-100 text-red-500' : 'cursor-not-allowed border-line bg-page-2 text-ink-2')}
            >
              {deleting ? 'Deleting…' : `Delete ${selectedIds.length ? `(${selectedIds.length})` : ''}`}
            </button>
            <Btn small onClick={sendRemindersNow} disabled={sendingAll} title="Send reminder emails for all projects now">{sendingAll ? 'Sending…' : 'Send reminders now'}</Btn>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto">
          {loading && (
            <div className="p-10 text-center text-[13px] text-ink-2">Loading…</div>
          )}
          {!loading && error && (
            <div className="p-10 text-center text-[13px] text-red-500">{error}</div>
          )}
          {!loading && !error && filteredLogs.length === 0 && (
            <div className="p-10 text-center text-[13px] text-ink-2">No logs found.</div>
          )}
          {!loading && !error && filteredLogs.length > 0 && (
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="sticky top-0 z-[1] bg-page">
                  <th className="whitespace-nowrap border-b border-line px-3 py-2.5 text-left font-bold text-ink-2">
                    <input
                      type="checkbox"
                      checked={filteredLogs.length > 0 && selectedIds.length === filteredLogs.length}
                      onChange={(e) => {
                        if (e.currentTarget.checked) setSelectedIds(filteredLogs.map((log) => log.id));
                        else setSelectedIds([]);
                      }}
                    />
                  </th>
                  {['Project ID', 'Project Name', 'Type', 'Scheduled', 'Sent At', 'Recipient', 'Tasks', 'Status', 'Error'].map((h) => (
                    <th key={h} className="whitespace-nowrap border-b border-line px-3 py-2.5 text-left font-bold text-ink-2">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="border-b border-line hover:bg-[#F8FAFF]">
                    <td className="px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(log.id)}
                        onChange={(e) => {
                          if (e.currentTarget.checked) {
                            setSelectedIds((prev) => [...prev, log.id]);
                          } else {
                            setSelectedIds((prev) => prev.filter((id) => id !== log.id));
                          }
                        }}
                      />
                    </td>
                    <td className="px-3 py-[9px] whitespace-nowrap font-sans font-bold text-brand">{log.project_code || '-'}</td>
                    <td className="px-3 py-[9px] max-w-[200px] text-ink">{log.project_name || '-'}</td>
                    <td className="px-3 py-[9px]">
                      <span className={cx('whitespace-nowrap rounded-md px-[7px] py-0.5 text-[11px] font-semibold', log.type === 'manual' ? 'bg-brand-light text-brand' : 'bg-page-2 text-ink-2')}>
                        {log.type === 'manual' ? 'Manual' : 'Auto'}
                      </span>
                    </td>
                    <td className="px-3 py-[9px] whitespace-nowrap text-ink-2">{log.scheduled_time || '-'}</td>
                    <td className="px-3 py-[9px] whitespace-nowrap text-ink-2">{fmtTime(log.sent_at)}</td>
                    <td className="px-3 py-[9px] max-w-[180px] truncate text-ink">{log.recipient || '-'}</td>
                    <td className="px-3 py-[9px] text-center text-ink">{log.tasks_count}</td>
                    <td className="px-3 py-[9px]">
                      <span className={cx('whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-bold', statusClass(log.status))}>
                        {log.status.charAt(0).toUpperCase() + log.status.slice(1)}
                      </span>
                    </td>
                    <td className="px-3 py-[9px] max-w-[200px] truncate text-[11px] text-red-500" title={log.error_message || ''}>{log.error_message || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
