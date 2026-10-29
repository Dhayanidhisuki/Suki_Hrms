/**
 * Shift Change Notifications — employees see notifications when their
 * shift changes (via manual override, shift change request approval, or
 * bulk upload). Unread notifications are highlighted.
 *
 * UI pass (2026-09): unread/all filter, grouped by date, "from → to" shift
 * chips, relative timestamps. Endpoints unchanged.
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { PageHeader, StatusBadge, SectionCard, Tabs, Button, EmptyState, KPICard, KPIGrid, useToast } from '@/components/ui';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import Icon from '@/components/layout/NavIcons';

interface ShiftChangeNotification {
  id: number;
  date: string;
  reason: string | null;
  isRead: boolean;
  createdAt: string;
  oldShiftMaster: { id: number; code: string; startTime: string; endTime: string } | null;
  newShiftMaster: { id: number; code: string; startTime: string; endTime: string };
}

type Filter = 'unread' | 'all';

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

const NOTIFICATION_FILTERS: FilterDef<ShiftChangeNotification>[] = [
  { key: 'newShift', label: 'New Shifts', get: (n) => n.newShiftMaster.code },
  { key: 'oldShift', label: 'Previous Shifts', get: (n) => n.oldShiftMaster?.code },
  { key: 'month', label: 'Months', get: (n) => monthKey(n.date), format: formatMonthKey, sort: 'desc' },
];

const BellIcon = () => <Icon name="bell" size={16} strokeWidth={2} />;

export default function ShiftChangeNotificationsPage() {
  const toast = useToast();
  const [notifications, setNotifications] = useState<ShiftChangeNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = usePersistedState<Filter>('filter', 'unread');

  // Discards a stale response rather than letting it clobber a later one —
  // matters here specifically because dev-mode StrictMode double-invokes
  // this effect on mount, which used to fire two real requests and, on a
  // failure like the 403 below, show the same error toast twice. Same
  // pattern as Daily Attendance's fetchSeqRef.
  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/workforce/shift-change-notifications');
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to fetch notifications');
      if (seq !== fetchSeqRef.current) return;
      setNotifications(json?.data ?? []);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const markAllRead = async () => {
    try {
      await fetch('/api/workforce/shift-change-notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ all: true }),
      });
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    }
  };

  const markRead = async (id: number) => {
    try {
      await fetch('/api/workforce/shift-change-notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [id] }),
      });
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    }
  };

  const unreadCount = useMemo(() => notifications.filter((n) => !n.isRead).length, [notifications]);
  const upcoming = useMemo(() => notifications.filter((n) => new Date(n.date) >= new Date(new Date().toISOString().slice(0, 10))).length, [notifications]);
  const tabbed = useMemo(() => (filter === 'unread' ? notifications.filter((n) => !n.isRead) : notifications), [notifications, filter]);
  const dropdowns = useTableFilters(tabbed, NOTIFICATION_FILTERS);
  const visible = dropdowns.filtered;

  // Group by the shift date (not the created time) so the list reads like a schedule.
  const groups = useMemo(() => {
    const m = new Map<string, ShiftChangeNotification[]>();
    for (const n of visible) {
      const k = n.date.slice(0, 10);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(n);
    }
    return Array.from(m.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [visible]);

  return (
    <div className="space-y-4">
      <MasterGroupTabs moduleLabel="Workforce" groupLabel="Attendance" />
      <PageHeader
        eyebrow="Time Office"
        title="Shift Change Notifications"
        description="You’ll be notified here whenever your shift is changed — via manual override, shift change request approval, or bulk shift upload."
        actions={unreadCount > 0 ? <Button onClick={markAllRead}>Mark all as read</Button> : undefined}
      />

      <KPIGrid columns={3}>
        <KPICard label="Unread" value={unreadCount} tone={unreadCount > 0 ? 'danger' : 'success'} icon={<BellIcon />} />
        <KPICard label="Upcoming Changes" value={upcoming} subtitle="shift dates from today" tone="info" />
        <KPICard label="Total Notifications" value={notifications.length} tone="info" />
      </KPIGrid>

      <SectionCard
        title="Notifications"
        count={loading || error ? undefined : visible.length}
        actions={
          <Tabs<Filter>
            variant="segmented"
            tabs={[{ key: 'unread', label: 'Unread', count: unreadCount }, { key: 'all', label: 'All', count: notifications.length }]}
            active={filter}
            onChange={setFilter}
          />
        }
        flush
      >
        {!loading && !error && notifications.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
            {dropdowns.controls}
          </div>
        )}
        {loading ? (
          <div className="px-4 py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>
        ) : error ? (
          <div className="m-4 rounded-lg border p-4 text-sm" style={{ borderColor: 'var(--color-danger)', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>
            {error}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState
            icon={<BellIcon />}
            title={filter === 'unread' ? 'You’re all caught up' : 'No shift change notifications'}
            description={dropdowns.activeCount > 0 ? 'No notifications match these filters.' : filter === 'unread' && notifications.length > 0 ? 'Switch to “All” to see earlier notifications.' : undefined}
          />
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
            {groups.map(([dateKey, items]) => {
              const d = new Date(dateKey);
              return (
                <div key={dateKey} className="px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    <span className="uppercase tracking-wide">{d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
                    <span className="h-px flex-1" style={{ backgroundColor: 'var(--border-main)' }} />
                  </div>
                  <ul className="space-y-2">
                    {items.map((n) => (
                      <li
                        key={n.id}
                        role={n.isRead ? undefined : 'button'}
                        tabIndex={n.isRead ? -1 : 0}
                        onClick={() => !n.isRead && markRead(n.id)}
                        onKeyDown={(e) => { if (!n.isRead && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); markRead(n.id); } }}
                        className={`flex flex-col gap-2 rounded-lg border px-3 py-2.5 transition sm:flex-row sm:items-center sm:justify-between ${n.isRead ? '' : 'cursor-pointer hover:shadow-sm'}`}
                        style={{
                          borderColor: n.isRead ? 'var(--border-main)' : 'var(--color-info)',
                          backgroundColor: n.isRead ? 'var(--bg-card)' : 'var(--color-info-bg)',
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: n.isRead ? 'transparent' : 'var(--color-info)' }} aria-hidden />
                          <div className="flex flex-wrap items-center gap-2">
                            {n.oldShiftMaster ? (
                              <StatusBadge tone="neutral" title={`${n.oldShiftMaster.startTime}–${n.oldShiftMaster.endTime}`}>{n.oldShiftMaster.code}</StatusBadge>
                            ) : (
                              <StatusBadge tone="neutral">Rotation</StatusBadge>
                            )}
                            <span style={{ color: 'var(--text-secondary)' }} aria-hidden>
                              <Icon name="chevron" size={14} strokeWidth={2} />
                            </span>
                            <StatusBadge tone="accent" size="sm">
                              {n.newShiftMaster.code}
                              <span className="opacity-70 tabular-nums">{n.newShiftMaster.startTime}–{n.newShiftMaster.endTime}</span>
                            </StatusBadge>
                            {n.reason && <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>· {n.reason}</span>}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 pl-5 sm:pl-0">
                          <span className="text-[11px]" title={new Date(n.createdAt).toLocaleString()} style={{ color: 'var(--text-secondary)' }}>{relativeTime(n.createdAt)}</span>
                          {!n.isRead && <StatusBadge tone="info">New</StatusBadge>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
