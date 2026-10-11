/**
 * Notifications — the full inbox history behind the topbar bell.
 *
 * The bell only ever shows the unread top-10; this page is where every
 * notification (read and unread) is browsable: All / Unread / Read status
 * tabs plus per-module category tabs (Requests, Approvals, Visitor, …),
 * grouped by day, server-paginated, and each row can jump to the module it
 * came from via the shared routeFor() mapping.
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Button,
  EmptyState,
  KPICard,
  KPIGrid,
  PageHeader,
  SectionCard,
  TablePager,
  Tabs,
  useToast,
} from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { eventLabel, relativeTime, routeFor, type InAppNotification } from '@/lib/notificationMeta';

const PAGE_SIZE = 20;

type Filter = 'all' | 'unread' | 'read';

const FILTER_PARAM: Record<Filter, string> = { all: '', unread: 'unread=1', read: 'read=1' };

/** Category tabs — matched server-side as comma-separated eventCode prefixes (?event=). */
const CATEGORIES: { key: string; label: string; prefixes: string }[] = [
  { key: 'all', label: 'All', prefixes: '' },
  { key: 'requests', label: 'Requests', prefixes: 'LEAVE_,PERMISSION_,MISPUNCH_,OT_,COMP_OFF_,SHIFT_CHANGE_,WFH_,ON_DUTY_' },
  { key: 'approvals', label: 'Approvals', prefixes: 'WF_' },
  { key: 'visitor', label: 'Visitor', prefixes: 'VISITOR_,GNR_' },
  { key: 'documents', label: 'Documents', prefixes: 'DOCUMENT_' },
  { key: 'training', label: 'Training', prefixes: 'TNA_,NOMINATION_,TRAINING_,CERT_,INDUCTION_,EFFECTIVENESS_,FEEDBACK_,PLAN_,EXTERNAL_' },
  { key: 'payroll', label: 'Payroll & FNF', prefixes: 'FNF_,PAYSLIP_' },
  { key: 'announcements', label: 'Announcements', prefixes: 'ANNOUNCEMENT_' },
  { key: 'people', label: 'People', prefixes: 'EMPLOYEE_' },
];

const BellIcon = () => <Icon name="bell" size={16} strokeWidth={2} />;

/** Small check-in-circle used for the empty state and the unread dot's done state. */
const CaughtUpIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="m8.5 12.5 2.5 2.5 4.5-5" />
  </svg>
);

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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSeqRef = useRef(0);
  const fetchPage = useCallback(
    async (f: Filter, cat: string, p: number, silent = false) => {
      const seq = ++fetchSeqRef.current;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const prefixes = CATEGORIES.find((c) => c.key === cat)?.prefixes ?? '';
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

  const groups = useMemo(() => {
    const m = new Map<string, InAppNotification[]>();
    for (const n of notifications) {
      const k = n.createdAt.slice(0, 10);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(n);
    }
    return Array.from(m.entries());
  }, [notifications]);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Platform"
        title="Notifications"
        description="Everything that has reached your bell — approvals waiting on you, outcomes on your requests, announcements, and module activity."
        actions={unreadCount > 0 ? <Button onClick={markAllRead}>Mark all as read</Button> : undefined}
      />

      <KPIGrid columns={3}>
        <KPICard label="Unread" value={unreadCount} tone={unreadCount > 0 ? 'danger' : 'success'} icon={<BellIcon />} />
        <KPICard label="Read" value={Math.max(0, allTotal - unreadCount)} tone="info" />
        <KPICard label="Total" value={allTotal} tone="info" />
      </KPIGrid>

      <SectionCard
        title="History"
        count={loading || error ? undefined : total}
        actions={
          <Tabs<Filter>
            variant="segmented"
            tabs={[
              { key: 'all', label: 'All', count: filter === 'all' ? total : undefined },
              { key: 'unread', label: 'Unread', count: unreadCount },
              { key: 'read', label: 'Read', count: filter === 'read' ? total : undefined },
            ]}
            active={filter}
            onChange={(f) => {
              setFilter(f);
              setPage(1);
            }}
          />
        }
        flush
      >
        {/* Category tabs — which module family the notification came from */}
        <div
          className="flex gap-1.5 overflow-x-auto border-b px-4 py-2.5"
          style={{ borderColor: 'var(--border-main)' }}
          role="tablist"
          aria-label="Notification category"
        >
          {CATEGORIES.map((c) => {
            const active = category === c.key;
            return (
              <button
                key={c.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setCategory(c.key);
                  setPage(1);
                }}
                className="shrink-0 cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition"
                style={
                  active
                    ? { backgroundColor: 'var(--primary)', borderColor: 'var(--primary)', color: '#fff' }
                    : { backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }
                }
              >
                {c.label}
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="px-4 py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            Loading…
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
              filter === 'unread' && allTotal > 0
                ? 'Switch to “All” to see earlier notifications.'
                : 'New updates will appear here.'
            }
          />
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
            {groups.map(([dateKey, items]) => {
              const d = new Date(`${dateKey}T00:00:00`);
              return (
                <div key={dateKey} className="px-4 py-3">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    <span className="uppercase tracking-wide">
                      {d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                    </span>
                    <span className="h-px flex-1" style={{ backgroundColor: 'var(--border-main)' }} />
                  </div>
                  <ul className="space-y-2">
                    {items.map((n) => {
                      const target = routeFor(n);
                      return (
                        <li
                          key={n.id}
                          className="flex flex-col gap-2 rounded-lg border px-3 py-2.5 transition sm:flex-row sm:items-center sm:justify-between"
                          style={{
                            borderColor: n.isRead ? 'var(--border-main)' : 'var(--color-info)',
                            backgroundColor: n.isRead ? 'transparent' : 'color-mix(in srgb, var(--color-info) 6%, var(--bg-card))',
                          }}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              {!n.isRead && (
                                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: 'var(--color-info)' }} aria-label="Unread" />
                              )}
                              <span
                                className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                              >
                                {eventLabel(n.eventCode)}
                              </span>
                              <span className="text-[10px]" style={{ color: 'var(--text-muted)' }} title={new Date(n.createdAt).toLocaleString('en-IN')}>
                                {relativeTime(n.createdAt)}
                              </span>
                            </div>
                            <p className="mt-1 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                              {n.title}
                            </p>
                            {n.body && (
                              <p className="mt-0.5 line-clamp-2 text-xs whitespace-pre-line" style={{ color: 'var(--text-muted)' }}>
                                {n.body}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                            {!n.isRead && (
                              <Button size="xs" variant="ghost" onClick={() => markRead(n.id)}>
                                Mark read
                              </Button>
                            )}
                            {target && (
                              <Button size="xs" variant="secondary" onClick={() => openNotification(n)}>
                                View →
                              </Button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        )}

        <div className="px-4">
          <TablePager page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} disabled={loading} idPrefix="notif" />
        </div>
      </SectionCard>
    </div>
  );
}
