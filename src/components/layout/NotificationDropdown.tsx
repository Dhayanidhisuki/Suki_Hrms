'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Icon from './NavIcons';
import { useToast } from '../ui/Toast';
import {
  eventLabel,
  relativeTime,
  routeFor,
  toastMethodFor,
  type InAppNotification,
} from '@/lib/notificationMeta';

const PAGE_SIZE = 10;
/** How often the bell re-checks the inbox without a page reload. */
const POLL_MS = 60_000;

const TOASTED_IDS_KEY = 'hrms_notif_toasted_ids';
// Bounded so the sessionStorage entry can't grow without limit across a long day.
const MAX_REMEMBERED = 200;

type Tab = 'incoming' | 'cleared';

/** Reference-style empty state: circled check, headline, sub-line. */
function AllCaughtUp({ cleared }: { cleared: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      <span
        className="mb-3 flex h-14 w-14 items-center justify-center rounded-full"
        style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
      >
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="5" width="16" height="15" rx="3" />
          <path d="m9 12.5 2.2 2.2 4.3-4.7" />
        </svg>
      </span>
      <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
        {cleared ? 'Nothing cleared yet' : "You're all caught up!"}
      </p>
      <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
        {cleared ? 'Notifications you read move here.' : 'New updates will appear here.'}
      </p>
    </div>
  );
}

export default function NotificationDropdown() {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('incoming');
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [cleared, setCleared] = useState<InAppNotification[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [clearedLoading, setClearedLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // Notification ids already popped as a toast — persisted per tab so a page
  // reload or the 60s poll never shows the same "Leave approved" toast twice,
  // but a genuinely new approval still pops up the moment it's fetched
  // (including the very first fetch right after login).
  const toastedIdsRef = useRef<Set<number>>(new Set());
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(TOASTED_IDS_KEY);
      if (raw) toastedIdsRef.current = new Set(JSON.parse(raw));
    } catch {
      // sessionStorage unavailable (private mode, etc.) — toasts just won't dedupe across reloads.
    }
  }, []);

  /** Open the module the notification is about, marking it read on the way. */
  const openNotification = useCallback(
    (n: InAppNotification) => {
      const target = routeFor(n);
      setOpen(false);
      if (!n.isRead) {
        // Optimistic: drop it from the list and the count now, confirm in the background.
        setNotifications((prev) => prev.filter((x) => x.id !== n.id));
        setTotal((t) => Math.max(0, t - 1));
        void fetch(`/api/platform/notification/inbox/${n.id}/read`, { method: 'POST' }).catch(() => {});
      }
      if (target) router.push(target);
    },
    [router],
  );

  // Discards a stale response rather than letting it clobber a later one —
  // this dropdown is mounted on every page via the shared layout, so React
  // dev-mode's StrictMode double-invoke fired two real requests on every
  // page load. Same fetchSeqRef pattern as Daily Attendance / Shift Change
  // Notifications.
  const fetchSeqRef = useRef(0);

  const fetchNotifications = useCallback(
    async (silent = false) => {
      const seq = ++fetchSeqRef.current;
      if (!silent) setLoading(true);
      setError(null);
      try {
        // The platform inbox — every module's notifications (announcements,
        // approvals awaiting the reader, outcomes on their own requests).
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
        const rows: InAppNotification[] = json?.data ?? [];
        setNotifications(rows);
        setTotal(json?.unreadCount ?? 0);

        // Pop a toast for whichever of these haven't been shown yet this session —
        // this is what makes every notification surface "like a mobile push"
        // instead of waiting for the reader to open the bell. The View button
        // jumps straight to the module the event came from.
        const freshlyToasted: number[] = [];
        for (const n of rows) {
          if (toastedIdsRef.current.has(n.id)) continue;
          const target = routeFor(n);
          toast[toastMethodFor(n.eventCode)](n.title || eventLabel(n.eventCode), {
            body: n.body ?? eventLabel(n.eventCode),
            action: target ? { label: 'View', onClick: () => openNotification(n) } : undefined,
          });
          toastedIdsRef.current.add(n.id);
          freshlyToasted.push(n.id);
        }
        if (freshlyToasted.length > 0) {
          try {
            const ids = Array.from(toastedIdsRef.current).slice(-MAX_REMEMBERED);
            toastedIdsRef.current = new Set(ids);
            sessionStorage.setItem(TOASTED_IDS_KEY, JSON.stringify(ids));
          } catch {
            // best-effort persistence only
          }
        }
      } catch (err) {
        if (seq !== fetchSeqRef.current) return;
        if (!silent) setError(err instanceof Error ? err.message : 'Failed to load');
      } finally {
        if (seq === fetchSeqRef.current && !silent) setLoading(false);
      }
    },
    [toast, openNotification],
  );

  // The Cleared tab — read history, loaded lazily the first time it's opened.
  const clearedSeqRef = useRef(0);
  const fetchCleared = useCallback(async (silent = false) => {
    const seq = ++clearedSeqRef.current;
    if (!silent) setClearedLoading(true);
    try {
      const res = await fetch(`/api/platform/notification/inbox?read=1&limit=${PAGE_SIZE}`);
      const json = await res.json().catch(() => null);
      if (seq !== clearedSeqRef.current) return;
      if (res.ok) setCleared(json?.data ?? []);
    } catch {
      // cleared list stays as-is
    } finally {
      if (seq === clearedSeqRef.current) setClearedLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchNotifications();

    // Keep the bell live: a poll while the tab is visible, and a refresh the
    // moment the reader comes back to it.
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchNotifications(true);
        if (cleared !== null) fetchCleared(true);
      }
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchNotifications(true);
    };
    document.addEventListener('visibilitychange', onVisible);

    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('mousedown', handleClick);
    };
  }, [fetchNotifications, fetchCleared, cleared]);

  const markRead = async (id: number) => {
    const res = await fetch(`/api/platform/notification/inbox/${id}/read`, { method: 'POST' });
    if (!res.ok) return;
    fetchNotifications(true);
    if (cleared !== null) fetchCleared(true);
  };

  const markAllRead = async () => {
    const res = await fetch('/api/platform/notification/inbox/read-all', { method: 'POST' });
    if (!res.ok) return;
    setCleared(null); // force a reload next time the Cleared tab opens
    fetchNotifications(true);
  };

  const switchTab = (t: Tab) => {
    setTab(t);
    if (t === 'cleared' && cleared === null) void fetchCleared();
  };

  const countText = total > 99 ? '99+' : total > 0 ? String(total) : null;
  const hasUnread = total > 0;

  const renderRow = (n: InAppNotification) => {
    const target = routeFor(n);
    return (
      <div
        key={n.id}
        className="group border-b px-3 py-2.5 last:border-b-0"
        style={{ borderColor: 'var(--border-main)' }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              {!n.isRead && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: 'var(--color-info)' }} />}
              <span className="truncate">{n.title || eventLabel(n.eventCode)}</span>
            </p>
            <p className="mt-0.5 line-clamp-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {eventLabel(n.eventCode)} · {relativeTime(n.createdAt)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {!n.isRead && (
              <button
                type="button"
                onClick={() => markRead(n.id)}
                className="rounded-md px-1.5 py-1 text-[10px] font-medium opacity-0 transition group-hover:opacity-100"
                style={{ color: 'var(--text-secondary)' }}
              >
                Mark read
              </button>
            )}
            {target && (
              <button
                type="button"
                onClick={() => openNotification(n)}
                title={`Open ${target}`}
                className="rounded-md px-2 py-1 text-[10px] font-bold text-white transition hover:opacity-90"
                style={{ backgroundColor: 'var(--primary)' }}
              >
                View
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div ref={ref} className="relative hidden sm:block">
      <button
        type="button"
        aria-label={hasUnread ? `Notifications, ${total} unread` : 'Notifications'}
        onClick={() => setOpen((v) => !v)}
        className="relative grid h-11 w-11 place-items-center rounded-full border transition hover:bg-[color:var(--bg-hover)]"
        style={{ borderColor: hasUnread ? 'var(--color-danger)' : 'var(--border-main)', color: hasUnread ? 'var(--text-primary)' : 'var(--text-muted)' }}
      >
        <span className={hasUnread ? 'bell-ringing inline-flex' : 'inline-flex'}>
          <Icon name="bell" size={18} />
        </span>
        {countText && (
          <span
            className="bell-badge-live absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[10px] font-bold ring-2"
            style={{ background: 'var(--color-danger)', color: '#fff', ['--tw-ring-color' as string]: 'var(--bg-card)' }}
          >
            {countText}
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-96 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border shadow-lg"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
        >
          {/* Header: Incoming / Cleared tabs + mark-all action */}
          <div className="flex items-center justify-between border-b px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
            <div className="flex items-center gap-1" role="tablist">
              {(
                [
                  { key: 'incoming', label: 'Incoming' },
                  { key: 'cleared', label: 'Cleared' },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  onClick={() => switchTab(t.key)}
                  className="rounded-lg px-2.5 py-1 text-xs font-semibold transition"
                  style={
                    tab === t.key
                      ? { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  {t.label}
                  {t.key === 'incoming' && total > 0 && (
                    <span className="ml-1.5 rounded-full px-1.5 text-[10px] font-bold" style={{ backgroundColor: 'var(--color-danger)', color: '#fff' }}>
                      {countText}
                    </span>
                  )}
                </button>
              ))}
            </div>
            {tab === 'incoming' && notifications.length > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                title="Mark all as read"
                aria-label="Mark all as read"
                className="rounded-lg p-1.5 transition hover:bg-[color:var(--bg-hover)]"
                style={{ color: 'var(--primary)' }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m3 12 4 4L17 6" />
                  <path d="m13 16 2 2 6-6" />
                  <path d="m13 8 2 2 4-4" />
                </svg>
              </button>
            )}
          </div>

          {/* Body */}
          <div className="max-h-96 overflow-y-auto">
            {tab === 'incoming' ? (
              loading ? (
                <div className="px-3 py-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading...</div>
              ) : error ? (
                <div className="px-3 py-4 text-sm" style={{ color: 'var(--color-danger)' }}>{error}</div>
              ) : notifications.length === 0 ? (
                <AllCaughtUp cleared={false} />
              ) : (
                notifications.map(renderRow)
              )
            ) : clearedLoading || cleared === null ? (
              <div className="px-3 py-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading...</div>
            ) : cleared.length === 0 ? (
              <AllCaughtUp cleared />
            ) : (
              cleared.map(renderRow)
            )}
          </div>

          {/* Footer: full history page */}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              router.push('/notifications');
            }}
            className="flex w-full items-center justify-center gap-1 border-t px-3 py-2 text-xs font-semibold transition hover:bg-[color:var(--bg-hover)]"
            style={{ borderColor: 'var(--border-main)', color: 'var(--primary)' }}
          >
            View all notifications
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 6 6 6-6 6" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
