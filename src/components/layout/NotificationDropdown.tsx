'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check, CheckCheck } from 'lucide-react';
import Icon from './NavIcons';
import { NotificationAvatar, NOTIFICATION_CATEGORIES, OTHER_CATEGORY, categoryOf, groupByDay } from '@/components/notifications/notificationVisuals';
import { useToast } from '../ui/Toast';
import {
  eventLabel,
  relativeTime,
  routeFor,
  toastMethodFor,
  type InAppNotification,
} from '@/lib/notificationMeta';

const PAGE_SIZE = 10;
/** The All tab shows a little more history than the unread list. */
const ALL_PAGE_SIZE = 20;
/** How often the bell re-checks the inbox without a page reload. */
const POLL_MS = 60_000;

/** Matches .notif-card-out / .notif-collapse in globals.css. */
const ROW_LEAVE_MS = 320;

const TOASTED_IDS_KEY = 'hrms_notif_toasted_ids';
// Bounded so the sessionStorage entry can't grow without limit across a long day.
const MAX_REMEMBERED = 200;

type Tab = 'all' | 'unread';

/** Reference-style empty state: circled check, headline, sub-line. */
function AllCaughtUp({ unreadTab, filtered }: { unreadTab: boolean; filtered: boolean }) {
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
        {filtered ? 'Nothing of this type' : unreadTab ? "You're all caught up!" : 'No notifications yet'}
      </p>
      <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
        {filtered ? 'Try another filter.' : 'New updates will appear here.'}
      </p>
    </div>
  );
}

export default function NotificationDropdown() {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('unread');
  const [filter, setFilter] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [allRows, setAllRows] = useState<InAppNotification[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [allLoading, setAllLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Rows playing their slide-out before they leave the unread list.
  const [leavingIds, setLeavingIds] = useState<Set<number>>(() => new Set());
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
      if (target) setOpen(false);
      if (!n.isRead) {
        // Optimistic: out of the unread list, read in the All list, confirm in the background.
        setNotifications((prev) => prev.filter((x) => x.id !== n.id));
        setAllRows((prev) => prev?.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)) ?? prev);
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
        // jumps straight to the module the event came from. Chat messages are
        // skipped: the chat popup (ChatMessageToaster) already shows them.
        const freshlyToasted: number[] = [];
        for (const n of rows) {
          if (toastedIdsRef.current.has(n.id)) continue;
          toastedIdsRef.current.add(n.id);
          freshlyToasted.push(n.id);
          if (n.eventCode.startsWith('CHAT_')) continue;
          const target = routeFor(n);
          toast[toastMethodFor(n.eventCode)](n.title || eventLabel(n.eventCode), {
            body: n.body ?? eventLabel(n.eventCode),
            action: target ? { label: 'View', onClick: () => openNotification(n) } : undefined,
            notification: true,
          });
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

  // The All tab — read and unread together, loaded when the bell first opens.
  const allSeqRef = useRef(0);
  const fetchAll = useCallback(async (silent = false) => {
    const seq = ++allSeqRef.current;
    if (!silent) setAllLoading(true);
    try {
      const res = await fetch(`/api/platform/notification/inbox?limit=${ALL_PAGE_SIZE}`);
      const json = await res.json().catch(() => null);
      if (seq !== allSeqRef.current) return;
      if (res.ok) setAllRows(json?.data ?? []);
    } catch {
      // list stays as-is
    } finally {
      if (seq === allSeqRef.current) setAllLoading(false);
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
        if (allRows !== null) fetchAll(true);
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
  }, [fetchNotifications, fetchAll, allRows]);

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    // Fresh All list every time the bell opens — it is not polled while closed.
    if (next) void fetchAll(allRows !== null);
  };

  /** Mark one as read without leaving the page. */
  const markOneRead = (n: InAppNotification) => {
    if (tab === 'unread') {
      // Slide the row out and close its gap, then drop it from the list.
      setLeavingIds((prev) => new Set(prev).add(n.id));
      setTimeout(() => {
        setNotifications((prev) => prev.filter((x) => x.id !== n.id));
        setLeavingIds((prev) => {
          const next = new Set(prev);
          next.delete(n.id);
          return next;
        });
      }, ROW_LEAVE_MS);
    } else {
      setNotifications((prev) => prev.filter((x) => x.id !== n.id));
    }
    setAllRows((prev) => prev?.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)) ?? prev);
    setTotal((t) => Math.max(0, t - 1));
    void fetch(`/api/platform/notification/inbox/${n.id}/read`, { method: 'POST' }).catch(() => {});
  };

  const markAllRead = async () => {
    const res = await fetch('/api/platform/notification/inbox/read-all', { method: 'POST' });
    if (!res.ok) return;
    setAllRows((prev) => prev?.map((x) => ({ ...x, isRead: true })) ?? prev);
    fetchNotifications(true);
  };

  const countText = total > 99 ? '99+' : total > 0 ? String(total) : null;
  const hasUnread = total > 0;

  const rows = useMemo(() => {
    const source = tab === 'unread' ? notifications : allRows ?? [];
    return filter ? source.filter((n) => categoryOf(n.eventCode).key === filter) : source;
  }, [tab, notifications, allRows, filter]);
  // Filter choices: only the types present in what is loaded.
  const presentCategories = useMemo(() => {
    const keys = new Set([...notifications, ...(allRows ?? [])].map((n) => categoryOf(n.eventCode).key));
    return [...NOTIFICATION_CATEGORIES, OTHER_CATEGORY].filter((c) => keys.has(c.key));
  }, [notifications, allRows]);
  // Unread per type, from everything loaded (unread list + the unread rows of the All list).
  const unreadByCategory = useMemo(() => {
    const seen = new Map<number, InAppNotification>();
    for (const n of [...notifications, ...(allRows ?? [])]) if (!n.isRead) seen.set(n.id, n);
    const counts: Record<string, number> = {};
    for (const n of seen.values()) {
      const key = categoryOf(n.eventCode).key;
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }, [notifications, allRows]);
  const listLoading = tab === 'unread' ? loading : allLoading && allRows === null;

  const renderRow = (n: InAppNotification, index: number) => {
    const cat = categoryOf(n.eventCode);
    const title = n.title || eventLabel(n.eventCode);
    const target = routeFor(n);
    const leaving = leavingIds.has(n.id);
    return (
      <div key={n.id} className="notif-collapse" data-leaving={leaving}>
      <div>
      <div
        role="button"
        tabIndex={0}
        onClick={() => openNotification(n)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') openNotification(n);
        }}
        title={target ? `Open ${title}` : n.isRead ? title : 'Mark as read'}
        className={`group relative flex w-full cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-[color:var(--bg-hover)] ${leaving ? 'notif-card-out' : 'notif-card-in'}`}
        style={{
          backgroundColor: n.isRead ? undefined : 'color-mix(in srgb, var(--primary) 6%, transparent)',
          // Rows come in one after another; past the first dozen they arrive together.
          animationDelay: leaving ? undefined : `${Math.min(index, 12) * 35}ms`,
        }}
      >
        {!n.isRead && <span className="absolute bottom-3 left-0 top-3 w-[3px] rounded-full" style={{ backgroundColor: 'var(--primary)' }} />}
        <NotificationAvatar code={n.eventCode} size={38} />
        <span className="min-w-0 flex-1">
          <span className={`line-clamp-2 text-[13px] leading-snug ${n.isRead ? 'font-medium' : 'font-semibold'}`} style={{ color: 'var(--text-primary)' }}>
            {title}
          </span>
          <span className="mt-0.5 block truncate text-xs" style={{ color: 'var(--text-muted)' }}>
            {n.body || eventLabel(n.eventCode)}
          </span>
          <span className="mt-1 flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <span className="font-semibold" style={{ color: cat.color }}>{cat.label}</span>
            <span aria-hidden>·</span>
            <span title={new Date(n.createdAt).toLocaleString('en-IN')}>{relativeTime(n.createdAt)}</span>
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {!n.isRead ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                markOneRead(n);
              }}
              title="Mark as read"
              aria-label="Mark as read"
              className="grid h-7 w-7 place-items-center rounded-full opacity-60 transition hover:bg-[color:var(--primary-light)] hover:opacity-100 group-hover:opacity-100"
              style={{ color: 'var(--primary)' }}
            >
              <Check size={14} strokeWidth={2.5} />
            </button>
          ) : (
            target && (
              <ArrowRight size={14} className="mt-1.5 opacity-0 transition group-hover:opacity-60" style={{ color: 'var(--text-muted)' }} />
            )
          )}
        </span>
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
        onClick={toggleOpen}
        className="relative grid h-11 w-11 place-items-center rounded-full border transition hover:bg-[color:var(--bg-hover)]"
        style={{
          borderColor: hasUnread ? 'var(--color-danger)' : 'var(--border-main)',
          color: hasUnread ? 'var(--text-primary)' : 'var(--text-muted)',
          boxShadow: open ? '0 0 0 2px color-mix(in srgb, var(--primary) 45%, transparent)' : undefined,
        }}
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
          className="notif-panel-in absolute right-0 top-[calc(100%+0.5rem)] z-50 w-[420px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border shadow-xl"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
        >
          {/* Title, unread pill, mark-all */}
          <div className="flex items-center gap-2 px-4 pb-3 pt-4">
            <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Notifications</h3>
            {hasUnread && (
              <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>
                {countText} new
              </span>
            )}
            <button
              type="button"
              onClick={markAllRead}
              disabled={!hasUnread}
              title="Mark all as read"
              aria-label="Mark all as read"
              className="ml-auto grid h-8 w-8 place-items-center rounded-full transition hover:bg-[color:var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              style={{ color: 'var(--primary)' }}
            >
              <CheckCheck size={16} />
            </button>
          </div>

          {/* All / Unread switch */}
          <div className="px-4">
            <div className="grid grid-cols-2 rounded-xl p-1" style={{ backgroundColor: 'var(--bg-subtle)' }} role="tablist">
              {(
                [
                  { key: 'unread', label: 'Unread' },
                  { key: 'all', label: 'All' },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  onClick={() => setTab(t.key)}
                  className="rounded-lg py-1.5 text-xs font-semibold transition"
                  style={
                    tab === t.key
                      ? { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', boxShadow: '0 1px 2px rgba(0,0,0,0.12)' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  {t.label}
                  {t.key === 'unread' && total > 0 && <span className="ml-1" style={{ color: 'var(--color-danger)' }}>{countText}</span>}
                </button>
              ))}
            </div>
          </div>

          {/* Type chips — only the types present in what is loaded */}
          {presentCategories.length > 1 && (
            <div className="scroll-thin flex gap-1.5 overflow-x-auto px-4 pb-1 pt-3">
              {[{ key: null as string | null, label: 'All types', color: 'var(--primary)', unread: total }, ...presentCategories.map((c) => ({ key: c.key as string | null, label: c.label, color: c.color, unread: unreadByCategory[c.key] ?? 0 }))].map((c) => {
                const active = filter === c.key;
                return (
                  <button
                    key={c.key ?? 'all'}
                    type="button"
                    onClick={() => setFilter(c.key)}
                    className="shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition"
                    style={
                      active
                        ? { borderColor: c.color, backgroundColor: `color-mix(in srgb, ${c.color} 14%, transparent)`, color: c.color }
                        : { borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }
                    }
                  >
                    {c.label}
                    {c.unread > 0 && <span className="ml-1 font-bold" style={{ color: 'var(--color-danger)' }}>{c.unread > 99 ? '99+' : c.unread}</span>}
                  </button>
                );
              })}
            </div>
          )}

          {/* Body */}
          <div className="scroll-thin max-h-[26rem] overflow-y-auto px-2 py-2">
            {listLoading ? (
              <div className="px-3 py-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading...</div>
            ) : tab === 'unread' && error ? (
              <div className="px-3 py-4 text-sm" style={{ color: 'var(--color-danger)' }}>{error}</div>
            ) : rows.length === 0 ? (
              <AllCaughtUp unreadTab={tab === 'unread'} filtered={!!filter} />
            ) : (
              (() => {
                // One running index across the day groups, for the stagger.
                let index = 0;
                return groupByDay(rows).map(([day, items]) => (
                  <div key={`${tab}-${filter ?? 'all'}-${day}`} className="pb-1">
                    <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{day}</p>
                    <div className="space-y-0.5">{items.map((n) => renderRow(n, index++))}</div>
                  </div>
                ));
              })()
            )}
          </div>

          {/* Footer: full history page */}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              router.push('/notifications');
            }}
            className="flex w-full items-center justify-center gap-1 border-t px-3 py-3 text-xs font-semibold transition hover:bg-[color:var(--bg-hover)]"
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
