/**
 * Notifications — the full inbox history behind the topbar bell.
 *
 * The bell only ever shows the latest few; this page is where every
 * notification (read and unread) is browsable. A filter rail on the left —
 * status (All / Unread / Read) and the module it came from — and the timeline
 * on the right, grouped by day, server-paginated. Each row can jump to the
 * module it came from via the shared routeFor() mapping, or just be marked
 * read. Avatars and categories come from notificationVisuals, shared with the bell.
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Bell, Check, CheckCheck, Inbox, MailOpen, type LucideIcon } from 'lucide-react';
import { Button, EmptyState, KPICard, KPIGrid, PageHeader, SectionCard, TablePager, useToast } from '@/components/ui';
import { eventLabel, relativeTime, routeFor, type InAppNotification } from '@/lib/notificationMeta';
import { NotificationAvatar, NOTIFICATION_CATEGORIES, categoryOf, groupByDay } from '@/components/notifications/notificationVisuals';

const PAGE_SIZE = 20;

type Filter = 'all' | 'unread' | 'read';

const FILTER_PARAM: Record<Filter, string> = { all: '', unread: 'unread=1', read: 'read=1' };

const STATUS_ITEMS: { key: Filter; label: string; icon: LucideIcon }[] = [
  { key: 'all', label: 'All notifications', icon: Inbox },
  { key: 'unread', label: 'Unread', icon: Bell },
  { key: 'read', label: 'Read', icon: MailOpen },
];

/** Small check-in-a-tray used for the empty state. */
const CaughtUpIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="m8.5 12.5 2.5 2.5 4.5-5" />
  </svg>
);

/** One entry of the filter rail. */
function RailItem({
  active,
  onClick,
  icon: ItemIcon,
  color,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  icon: LucideIcon;
  color?: string;
  label: string;
  count?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition hover:bg-[color:var(--bg-hover)]"
      style={active ? { backgroundColor: 'var(--primary-light)', color: 'var(--primary)', fontWeight: 600 } : { color: 'var(--text-secondary)' }}
    >
      <span
        className="grid h-7 w-7 shrink-0 place-items-center rounded-lg"
        style={{ backgroundColor: color ? `color-mix(in srgb, ${color} 14%, transparent)` : 'var(--bg-subtle)', color: color ?? 'inherit' }}
      >
        <ItemIcon size={15} />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count != null && count > 0 && (
        <span
          className="rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums"
          style={active ? { backgroundColor: 'var(--primary)', color: '#fff' } : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
        >
          {count}
        </span>
      )}
    </button>
  );
}

export default function NotificationsPage() {
  const router = useRouter();
  const toast = useToast();
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [allTotal, setAllTotal] = useState(0);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<Filter>('all');
  const [category, setCategory] = useState('all');
  const [catUnread, setCatUnread] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSeqRef = useRef(0);
  const fetchPage = useCallback(
    async (f: Filter, cat: string, p: number, silent = false) => {
      const seq = ++fetchSeqRef.current;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const prefixes = NOTIFICATION_CATEGORIES.find((c) => c.key === cat)?.prefixes.join(',') ?? '';
        const qs = [FILTER_PARAM[f], prefixes ? `event=${prefixes}` : '', `page=${p}`, `limit=${PAGE_SIZE}`].filter(Boolean).join('&');
        const res = await fetch(`/api/platform/notification/inbox?${qs}`);
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error ?? 'Failed to load notifications');
        if (seq !== fetchSeqRef.current) return;
        setNotifications(json?.data ?? []);
        setUnreadCount(json?.unreadCount ?? 0);
        setTotal(json?.total ?? 0);
      } catch (err) {
        if (seq !== fetchSeqRef.current) return;
        const message = err instanceof Error ? err.message : 'Failed to load notifications';
        setError(message);
        if (!silent) toast.error(message);
      } finally {
        if (seq === fetchSeqRef.current) setLoading(false);
      }
    },
    [toast],
  );

  // Unread per category for the rail — one count-only request each, refreshed whenever the unread total moves.
  useEffect(() => {
    let live = true;
    Promise.all(
      NOTIFICATION_CATEGORIES.map((c) =>
        fetch(`/api/platform/notification/inbox?unread=1&event=${c.prefixes.join(',')}&page=1&limit=1`)
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => [c.key, j?.total ?? 0] as const)
          .catch(() => [c.key, 0] as const),
      ),
    ).then((pairs) => live && setCatUnread(Object.fromEntries(pairs)));
    return () => {
      live = false;
    };
  }, [unreadCount]);

  const refresh = useCallback(() => fetchPage(filter, category, page), [fetchPage, filter, category, page]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchPage(filter, category, page);
  }, [fetchPage, filter, category, page]);

  // One count-only fetch for the lifetime totals (Read = All - Unread).
  useEffect(() => {
    fetch('/api/platform/notification/inbox?page=1&limit=1')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setAllTotal(j.total ?? 0))
      .catch(() => {});
  }, []);

  const markRead = useCallback(
    async (id: number) => {
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
      const res = await fetch(`/api/platform/notification/inbox/${id}/read`, { method: 'POST' });
      if (!res.ok) refresh();
      else if (filter === 'unread') fetchPage(filter, category, page, true);
    },
    [filter, category, page, fetchPage, refresh],
  );

  const markAllRead = async () => {
    const res = await fetch('/api/platform/notification/inbox/read-all', { method: 'POST' });
    if (!res.ok) {
      toast.error('Failed to mark all as read');
      return;
    }
    setUnreadCount(0);
    refresh();
  };

  const openNotification = async (n: InAppNotification) => {
    const target = routeFor(n);
    if (!n.isRead) void markRead(n.id);
    if (target) router.push(target);
  };

  const groups = useMemo(() => groupByDay(notifications), [notifications]);
  const readCount = Math.max(0, allTotal - unreadCount);
  const activeCategory = NOTIFICATION_CATEGORIES.find((c) => c.key === category);
  const statusLabel = STATUS_ITEMS.find((s) => s.key === filter)!.label;
  const listTitle = activeCategory ? `${activeCategory.label}${filter === 'all' ? '' : ` · ${filter === 'unread' ? 'Unread' : 'Read'}`}` : statusLabel;

  const pick = (f: Filter, cat: string) => {
    setFilter(f);
    setCategory(cat);
    setPage(1);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Platform"
        title="Notifications"
        description="Everything that has reached your bell — approvals waiting on you, outcomes on your requests, announcements, and module activity."
        actions={
          <Button onClick={markAllRead} disabled={unreadCount === 0} leftIcon={<CheckCheck size={16} />}>
            Mark all as read
          </Button>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Unread" value={unreadCount} subtitle={unreadCount > 0 ? 'Waiting for you' : "You're all caught up"} tone={unreadCount > 0 ? 'danger' : 'success'} icon={<Bell size={16} />} />
        <KPICard label="Read" value={readCount} tone="info" icon={<MailOpen size={16} />} />
        <KPICard label="Total" value={allTotal} subtitle="All time" tone="accent" icon={<Inbox size={16} />} />
      </KPIGrid>

      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Filter rail */}
        <aside className="space-y-4 self-start rounded-2xl border p-3 lg:sticky lg:top-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <div>
            <p className="px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Status</p>
            <div className="space-y-0.5">
              {STATUS_ITEMS.map((s) => (
                <RailItem
                  key={s.key}
                  active={filter === s.key}
                  onClick={() => pick(s.key, category)}
                  icon={s.icon}
                  label={s.label}
                  count={s.key === 'all' ? allTotal : s.key === 'unread' ? unreadCount : readCount}
                />
              ))}
            </div>
          </div>
          <div>
            <p className="px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Category</p>
            <div className="space-y-0.5">
              <RailItem active={category === 'all'} onClick={() => pick(filter, 'all')} icon={Inbox} label="Every module" count={unreadCount} />
              {NOTIFICATION_CATEGORIES.map((c) => (
                <RailItem key={c.key} active={category === c.key} onClick={() => pick(filter, c.key)} icon={c.icon} color={c.color} label={c.label} count={catUnread[c.key]} />
              ))}
            </div>
          </div>
        </aside>

        {/* Timeline */}
        <SectionCard title={listTitle} count={loading || error ? undefined : total} flush>
          {loading ? (
            <div className="space-y-3 p-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex animate-pulse items-start gap-3">
                  <span className="h-10 w-10 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }} />
                  <span className="flex-1 space-y-2">
                    <span className="block h-3 w-2/3 rounded" style={{ backgroundColor: 'var(--bg-subtle)' }} />
                    <span className="block h-3 w-1/3 rounded" style={{ backgroundColor: 'var(--bg-subtle)' }} />
                  </span>
                </div>
              ))}
            </div>
          ) : error ? (
            <div
              className="m-4 rounded-lg border p-4 text-sm"
              style={{ borderColor: 'var(--color-danger)', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}
            >
              {error}
            </div>
          ) : notifications.length === 0 ? (
            <EmptyState
              icon={<CaughtUpIcon />}
              title={filter === 'read' ? 'Nothing read yet' : filter === 'unread' ? "You're all caught up" : 'No notifications yet'}
              description={
                activeCategory
                  ? `No ${activeCategory.label.toLowerCase()} notifications here — pick another category.`
                  : filter === 'unread' && allTotal > 0
                    ? 'Switch to “All notifications” to see earlier ones.'
                    : 'New updates will appear here.'
              }
            />
          ) : (
            <div>
              {groups.map(([day, items]) => (
                <div key={day}>
                  <div
                    className="sticky top-0 z-[1] flex items-center gap-2 border-b px-4 py-2 text-[11px] font-bold uppercase tracking-wider backdrop-blur"
                    style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)', backgroundColor: 'color-mix(in srgb, var(--bg-card) 85%, transparent)' }}
                  >
                    {day}
                    <span className="font-semibold normal-case tracking-normal">· {items.length}</span>
                  </div>
                  <ul>
                    {items.map((n) => {
                      const target = routeFor(n);
                      const cat = categoryOf(n.eventCode);
                      return (
                        <li
                          key={n.id}
                          className="group relative flex items-start gap-3 border-b px-4 py-3.5 transition last:border-b-0 hover:bg-[color:var(--bg-hover)]"
                          style={{
                            borderColor: 'var(--border-main)',
                            backgroundColor: n.isRead ? undefined : 'color-mix(in srgb, var(--primary) 5%, transparent)',
                          }}
                        >
                          {!n.isRead && <span className="absolute bottom-3 left-0 top-3 w-[3px] rounded-r-full" style={{ backgroundColor: 'var(--primary)' }} />}
                          <NotificationAvatar code={n.eventCode} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="text-[11px] font-semibold" style={{ color: cat.color }}>{cat.label}</span>
                              <span
                                className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                              >
                                {eventLabel(n.eventCode)}
                              </span>
                              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }} title={new Date(n.createdAt).toLocaleString('en-IN')}>
                                {relativeTime(n.createdAt)}
                              </span>
                              {!n.isRead && <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--primary)' }} aria-label="Unread" />}
                            </div>
                            <p className={`mt-1 text-sm ${n.isRead ? 'font-medium' : 'font-semibold'}`} style={{ color: 'var(--text-primary)' }}>
                              {n.title || eventLabel(n.eventCode)}
                            </p>
                            {n.body && (
                              <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                                {n.body}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5 self-center">
                            {!n.isRead && (
                              <button
                                type="button"
                                onClick={() => markRead(n.id)}
                                title="Mark as read"
                                aria-label="Mark as read"
                                className="grid h-8 w-8 cursor-pointer place-items-center rounded-full transition hover:bg-[color:var(--primary-light)]"
                                style={{ color: 'var(--primary)' }}
                              >
                                <Check size={15} strokeWidth={2.5} />
                              </button>
                            )}
                            {target && (
                              <Button size="xs" variant="secondary" onClick={() => openNotification(n)}>
                                Open <ArrowRight size={13} />
                              </Button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}

          <div className="border-t px-4" style={{ borderColor: 'var(--border-main)' }}>
            <TablePager page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} disabled={loading} idPrefix="notif" />
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
