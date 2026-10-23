/**
 * Administration > Email Configuration — per-event channel toggles over the
 * platform notification engine (NotificationEvent.emailEnabled / inApp etc.
 * via PUT /api/platform/notification/events/[id]) plus the Mail Server the
 * email goes out through (SMTP or Microsoft 365, /api/admin/mail-settings).
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Alert, StatusBadge, Checkbox, DataTable, PageHeader, SectionCard, Spinner, StatusPillTabs, useToast, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useColumnFilters } from '@/components/MasterFilterColumns';
import MailServerCard from '@/components/admin/MailServerCard';

interface NotificationEvent {
  id: number;
  code: string;
  name: string;
  moduleCode: string;
  category: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  smsEnabled: boolean;
  pushEnabled: boolean;
  isActive: boolean;
}

const EVENT_STATUSES = ['active', 'inactive'];
const EVENT_TONES = { active: 'success', inactive: 'neutral' } as const;
const getEventStatus = (r: NotificationEvent) => (r.isActive ? 'active' : 'inactive');
const MODULE_FILTER = [{ key: 'moduleCode', label: 'Modules' }];

export default function EmailConfigurationPage() {
  const toast = useToast();
  const [rows, setRows] = useState<NotificationEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/platform/notification/events?limit=500');
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load notification events');
      setRows(j.data ?? j ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load notification events');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(row: NotificationEvent, field: 'emailEnabled' | 'inAppEnabled' | 'smsEnabled' | 'pushEnabled') {
    setToggling(row.id);
    try {
      const res = await fetch(`/api/platform/notification/events/${row.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: !row[field] }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Update failed');
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, [field]: !r[field] } : r)));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setToggling(null);
    }
  }

  const columns = useMemo<Column<NotificationEvent>[]>(() => [
    { key: 'code', label: 'Event', render: (r) => <div><div className="font-mono text-xs">{r.code}</div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>{r.name}</div></div>, sortable: true },
    { key: 'moduleCode', label: 'Module', render: (r) => <StatusBadge tone="info">{r.moduleCode}</StatusBadge> },
    { key: 'category', label: 'Category', render: (r) => r.category },
    {
      key: 'emailEnabled', label: 'Email',
      render: (r) => <Checkbox checked={r.emailEnabled} disabled={toggling === r.id} onChange={() => toggle(r, 'emailEnabled')} aria-label={`Toggle email for ${r.code}`} />,
    },
    {
      key: 'inAppEnabled', label: 'In-App',
      render: (r) => <Checkbox checked={r.inAppEnabled} disabled={toggling === r.id} onChange={() => toggle(r, 'inAppEnabled')} aria-label={`Toggle in-app for ${r.code}`} />,
    },
    {
      key: 'smsEnabled', label: 'SMS',
      render: (r) => <Checkbox checked={r.smsEnabled} disabled={toggling === r.id} onChange={() => toggle(r, 'smsEnabled')} aria-label={`Toggle SMS for ${r.code}`} />,
    },
    { key: 'isActive', label: 'Status', render: (r) => <StatusBadge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'Active' : 'Inactive'}</StatusBadge> },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toggling is a state id
  ], [toggling]);

  const tabs = useStatusTabs(rows, getEventStatus, { statuses: EVENT_STATUSES, tones: EVENT_TONES, includeUnknown: false });
  // Module options are the moduleCode values actually present (the column renders a badge, so the helper reads the raw field).
  const { filtered, control: moduleFilter } = useColumnFilters(tabs.filtered, MODULE_FILTER, columns, true);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Email Configuration"
        description="Which notification events send email (and in-app/SMS) — the switchboard for every alert the platform raises."
      />

      <MailServerCard />

      <Alert tone="info">
        Channel toggles apply per event. The mail server above is what every enabled email goes out through.
      </Alert>

      <SectionCard title="Notification Events">
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <DataTable
            columns={columns}
            data={filtered}
            filtersLead
            filters={
              <div className="flex flex-wrap items-center gap-2">
                <StatusPillTabs items={tabs.items} value={tabs.value} onChange={tabs.setValue} idPrefix="email-event-status" />
                {moduleFilter}
              </div>
            }
            emptyMessage={rows.length ? 'No notification events match these filters.' : 'No notification events registered for this company.'}
          />
        )}
      </SectionCard>
    </div>
  );
}
