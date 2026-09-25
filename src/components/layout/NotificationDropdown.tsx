'use client';

import { useEffect, useRef, useState } from 'react';
import Icon from './NavIcons';

/** A row from /api/platform/notification/inbox (NotificationInApp). */
interface Notification {
  id: number;
  eventCode: string;
  title: string;
  body: string | null;
  linkPath: string | null;
  isRead: boolean;
  createdAt: string;
}

const PAGE_SIZE = 10;

// Only the codes whose raw form reads badly. Anything unmapped falls back to
// a title-cased version of the code, so a newly added event still renders
// sensibly without a deploy.
const EVENT_LABELS: Record<string, string> = {
  VISITOR_SUBMITTED: 'Visitor Submitted',
  VISITOR_APPROVED: 'Visitor Approved',
  VISITOR_REJECTED: 'Visitor Rejected',
  VISITOR_CHECKED_IN: 'Checked In',
  VISITOR_CHECKED_OUT: 'Checked Out',
  VISITOR_OVERDUE: 'Visitor Overdue',
  GNR_CREATED: 'GNR Created',
  GNR_AUTHORIZED: 'GNR Authorized',
  GNR_INWARD: 'GNR Inward',
  GNR_OUTWARD: 'GNR Outward',
};

function eventLabel(code: string): string {
  return EVENT_LABELS[code] ?? code.toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

export default function NotificationDropdown() {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // Discards a stale response rather than letting it clobber a later one —
  // this dropdown is mounted on every page via the shared layout, so React
  // dev-mode's StrictMode double-invoke fired two real requests on every
  // page load. Same fetchSeqRef pattern as Daily Attendance / Shift Change
  // Notifications.
  const fetchSeqRef = useRef(0);

  const fetchNotifications = async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      // The platform inbox — every module's notifications, not just visitor
      // passes. The bell previously polled /api/visitor/notifications, which
      // 403s for role EMP, so employees saw nothing at all.
      const res = await fetch(`/api/platform/notification/inbox?unread=true&limit=${PAGE_SIZE}`);
      const json = await res.json().catch(() => null);
      if (seq !== fetchSeqRef.current) return;
      if (!res.ok) {
        // An error response used to be treated the same as "zero
        // notifications" — the bell just quietly showed "No new
        // notifications," with no signal that the request had actually
        // failed. Surface it like the exception-catch below does.
        throw new Error(json?.error ?? 'Failed to load notifications');
      }
      setNotifications(json?.data ?? []);
      setTotal(json?.unreadCount ?? 0);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications();

    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const markRead = async (id: number) => {
    const res = await fetch(`/api/platform/notification/inbox/${id}/read`, { method: 'POST' });
    if (!res.ok) return;
    fetchNotifications();
  };

  const markAllRead = async () => {
    const res = await fetch('/api/platform/notification/inbox/read-all', { method: 'POST' });
    if (!res.ok) return;
    fetchNotifications();
  };

  const countText = total > 99 ? '99+' : total > 0 ? String(total) : null;

  return (
    <div ref={ref} className="relative hidden sm:block">
      <button
        type="button"
        aria-label="Notifications"
        onClick={() => setOpen((v) => !v)}
        className="relative grid h-11 w-11 place-items-center rounded-full border transition hover:bg-[color:var(--surface-hover)]"
        style={{ borderColor: 'var(--border)', color: 'var(--foreground-muted)' }}
      >
        <Icon name="bell" size={18} />
        {countText && (
          <span
            className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[10px] font-bold ring-2"
            style={{ background: 'var(--danger)', color: '#fff', ['--tw-ring-color' as string]: 'var(--surface)' }}
          >
            {countText}
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-80 rounded-xl border p-2 shadow-lg"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between border-b px-3 py-2" style={{ borderColor: 'var(--border)' }}>
            <h3 className="text-sm font-semibold" style={{ color: 'var(--foreground)' }}>Notifications</h3>
            {notifications.length > 0 && (
              <button
                onClick={markAllRead}
                className="text-xs font-medium"
                style={{ color: 'var(--accent)' }}
              >
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto">
            {loading && (
              <div className="px-3 py-4 text-sm" style={{ color: 'var(--foreground-muted)' }}>Loading...</div>
            )}
            {!loading && error && (
              <div className="px-3 py-4 text-sm" style={{ color: 'var(--danger)' }}>{error}</div>
            )}
            {!loading && !error && notifications.length === 0 && (
              <div className="px-3 py-4 text-sm" style={{ color: 'var(--foreground-muted)' }}>No new notifications.</div>
            )}
            {!loading &&
              notifications.map((n) => (
                <div
                  key={n.id}
                  className="group flex items-start justify-between gap-2 border-b px-3 py-2 last:border-b-0"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold" style={{ color: 'var(--foreground)' }}>
                      {eventLabel(n.eventCode)}
                    </p>
                    <p className="truncate text-xs" style={{ color: 'var(--foreground-muted)' }}>
                      {n.title ?? n.body ?? ''}
                    </p>
                    <p className="mt-0.5 text-[10px]" style={{ color: 'var(--foreground-muted)' }}>
                      {new Date(n.createdAt).toLocaleString('en-IN')}
                    </p>
                  </div>
                  {!n.isRead && (
                    <button
                      onClick={() => markRead(n.id)}
                      className="shrink-0 text-[10px] font-medium opacity-0 group-hover:opacity-100"
                      style={{ color: 'var(--accent)' }}
                    >
                      Mark read
                    </button>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
