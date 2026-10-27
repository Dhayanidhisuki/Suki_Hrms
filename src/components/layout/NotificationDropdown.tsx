'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Bell, CalendarDays, Check, Clock, FileText, Filter, Megaphone, MessageCircle, RotateCcw, UserCheck, Wallet, X,
  type LucideIcon,
} from 'lucide-react';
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
/** The All tab shows a little more history than the unread list. */
const ALL_PAGE_SIZE = 20;
/** How often the bell re-checks the inbox without a page reload. */
const POLL_MS = 60_000;

const TOASTED_IDS_KEY = 'hrms_notif_toasted_ids';
// Bounded so the sessionStorage entry can't grow without limit across a long day.
const MAX_REMEMBERED = 200;

type Tab = 'all' | 'unread';

/**
 * Notifications carry no sender, so the avatar is the module the event came
 * from. First prefix match wins — longer prefixes first.
 */
const CATEGORIES: { key: string; label: string; prefixes: string[]; icon: LucideIcon; color: string }[] = [
  { key: 'leave', label: 'Leave', prefixes: ['LEAVE_', 'COMP_OFF_'], icon: CalendarDays, color: '#0ea5e9' },
  { key: 'attendance', label: 'Attendance', prefixes: ['PERMISSION_', 'MISPUNCH_', 'OT_', 'SHIFT_CHANGE_', 'WFH_', 'ON_DUTY_', 'ATTENDANCE_'], icon: Clock, color: '#8b5cf6' },
  { key: 'visitor', label: 'Visitor & Gate', prefixes: ['VISITOR_', 'GNR_', 'GATE_'], icon: UserCheck, color: '#14b8a6' },
  { key: 'announcement', label: 'Announcements', prefixes: ['ANNOUNCEMENT_'], icon: Megaphone, color: '#f59e0b' },
  { key: 'payroll', label: 'Payroll', prefixes: ['PAYSLIP_', 'PAYROLL_', 'LOAN_', 'ADVANCE_', 'SALARY_'], icon: Wallet, color: '#22c55e' },
  { key: 'chat', label: 'Chat', prefixes: ['CHAT_'], icon: MessageCircle, color: '#6366f1' },
  { key: 'document', label: 'Documents', prefixes: ['DOCUMENT_'], icon: FileText, color: '#64748b' },
];
const OTHER = { key: 'other', label: 'Other', prefixes: [], icon: Bell, color: '#94a3b8' };

const categoryOf = (code: string) => CATEGORIES.find((c) => c.prefixes.some((p) => code.startsWith(p))) ?? OTHER;

/** Small status mark on the avatar's corner, from the event's outcome. */
function statusMark(code: string): { icon: LucideIcon; color: string } | null {
  if (code.endsWith('_APPROVED') || code.endsWith('_AUTHORIZED') || code.endsWith('_RESOLVED')) return { icon: Check, color: 'var(--color-success)' };
  if (code.endsWith('_REJECTED')) return { icon: X, color: 'var(--color-danger)' };
  if (code.endsWith('_RETURNED')) return { icon: RotateCcw, color: 'var(--color-warning)' };
  if (code.endsWith('_SUBMITTED') || code.endsWith('_CONFLICT') || code.endsWith('_OVERDUE')) return { icon: Clock, color: 'var(--color-warning)' };
  return null;
}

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
  const [tab, setTab] = useState<Tab>('all');
  const [filter, setFilter] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [allRows, setAllRows] = useState<InAppNotification[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [allLoading, setAllLoading] = useState(false);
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
        setFilterOpen(false);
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
    setFilterOpen(false);
    // Fresh All list every time the bell opens — it is not polled while closed.
    if (next) void fetchAll(allRows !== null);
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
    return [...CATEGORIES, OTHER].filter((c) => keys.has(c.key));
  }, [notifications, allRows]);
  const listLoading = tab === 'unread' ? loading : allLoading && allRows === null;

  const renderRow = (n: InAppNotification) => {
    const cat = categoryOf(n.eventCode);
    const mark = statusMark(n.eventCode);
    const CatIcon = cat.icon;
    const title = n.title || eventLabel(n.eventCode);
    return (
      <button
        key={n.id}
        type="button"
        onClick={() => openNotification(n)}
        title={routeFor(n) ? `Open ${title}` : n.isRead ? title : 'Mark as read'}
        className="relative flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-[color:var(--bg-hover)]"
        style={{ backgroundColor: n.isRead ? undefined : 'var(--bg-subtle)' }}
      >
        <span className="relative mt-0.5 shrink-0">
          <span
            className="grid h-10 w-10 place-items-center rounded-full"
            style={{ backgroundColor: `color-mix(in srgb, ${cat.color} 16%, transparent)`, color: cat.color }}
          >
            <CatIcon size={18} />
          </span>
          {mark && (
            <span
              className="absolute -bottom-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full ring-2"
              style={{ backgroundColor: mark.color, color: '#fff', ['--tw-ring-color' as string]: 'var(--bg-card)' }}
            >
              <mark.icon size={9} strokeWidth={3} />
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-start justify-between gap-3">
            <span className={`truncate text-sm ${n.isRead ? 'font-medium' : 'font-semibold'}`} style={{ color: 'var(--text-primary)' }}>
              {title}
            </span>
            {!n.isRead && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: 'var(--color-info)' }} aria-label="Unread" />}
          </span>
          <span className="mt-0.5 flex items-baseline justify-between gap-3">
            <span className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
              {n.body || eventLabel(n.eventCode)}
            </span>
            <span className="shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>{relativeTime(n.createdAt)}</span>
          </span>
        </span>
      </button>
    );
  };

  return (
    <div ref={ref} className="relative hidden sm:block">
      <button
        type="button"
        aria-label={hasUnread ? `Notifications, ${total} unread` : 'Notifications'}
        onClick={toggleOpen}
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
          className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-[420px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border shadow-xl"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
        >
          {/* Title + mark-all */}
          <div className="flex items-center justify-between px-5 pb-2 pt-4">
            <h3 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>Notifications</h3>
            {hasUnread && (
              <button type="button" onClick={markAllRead} className="text-xs font-medium transition hover:underline" style={{ color: 'var(--color-info)' }}>
                Mark all as read
              </button>
            )}
          </div>

          {/* All / Unread tabs + type filter */}
          <div className="relative mx-5 flex items-end justify-between border-b" style={{ borderColor: 'var(--border-main)' }}>
            <div className="flex items-end gap-6" role="tablist">
              {(
                [
                  { key: 'all', label: 'All' },
                  { key: 'unread', label: 'Unread' },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  onClick={() => setTab(t.key)}
                  className="-mb-px border-b-2 px-1 pb-2.5 text-sm transition"
                  style={
                    tab === t.key
                      ? { borderColor: 'var(--text-primary)', color: 'var(--text-primary)', fontWeight: 600 }
                      : { borderColor: 'transparent', color: 'var(--text-muted)' }
                  }
                >
                  {t.label}
                  {t.key === 'unread' && total > 0 && <span className="ml-1 font-normal" style={{ color: 'var(--text-muted)' }}>({countText})</span>}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setFilterOpen((v) => !v)}
              title="Filter by type"
              aria-label="Filter by type"
              aria-expanded={filterOpen}
              className="mb-1.5 rounded-lg p-1.5 transition hover:bg-[color:var(--bg-hover)]"
              style={{ color: filter ? 'var(--primary)' : 'var(--text-secondary)' }}
            >
              <Filter size={17} />
            </button>
            {filterOpen && (
              <div
                className="absolute right-0 top-full z-10 mt-1 w-48 overflow-hidden rounded-xl border py-1 shadow-lg"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
              >
                {[{ key: null as string | null, label: 'All types' }, ...presentCategories.map((c) => ({ key: c.key as string | null, label: c.label }))].map((c) => (
                  <button
                    key={c.key ?? 'all'}
                    type="button"
                    onClick={() => {
                      setFilter(c.key);
                      setFilterOpen(false);
                    }}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium transition hover:bg-[color:var(--bg-hover)]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {c.label}
                    {filter === c.key && <Check size={13} style={{ color: 'var(--primary)' }} />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Body */}
          <div className="scroll-thin max-h-[26rem] space-y-1 overflow-y-auto px-2 py-2">
            {listLoading ? (
              <div className="px-3 py-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading...</div>
            ) : tab === 'unread' && error ? (
              <div className="px-3 py-4 text-sm" style={{ color: 'var(--color-danger)' }}>{error}</div>
            ) : rows.length === 0 ? (
              <AllCaughtUp unreadTab={tab === 'unread'} filtered={!!filter} />
            ) : (
              rows.map(renderRow)
            )}
          </div>

          {/* Footer: full history page */}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              router.push('/notifications');
            }}
            className="flex w-full items-center justify-center gap-1 border-t px-3 py-2.5 text-xs font-semibold transition hover:bg-[color:var(--bg-hover)]"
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
