/**
 * Employee Self Service — Comp-Off. View-only: applying for Compensatory
 * Off now happens through the regular "Apply for Leave" form (Services >
 * Leave), which already lists Compensatory Off as a leave type once it's
 * been credited — one entry point instead of two. This page shows the
 * balance (credited / used / remaining) and the history of comp-off claims,
 * for continuity. Self-service: employeeId is resolved from the session.
 */

'use client';

import { Suspense, useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import OtConversionPanel from '@/components/ess/OtConversionPanel';
import CompOffDaysPanel from '@/components/ess/CompOffDaysPanel';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { DataTable, KPICard, KPIGrid, PageBreadcrumb, StatusBadge, StatusFilterTabs, statusTone, useToast, type Column } from '@/components/ui';

interface CompOffRow {
  id: number;
  // null for a Comp-Off applied through the regular Apply for Leave form —
  // that path (LeaveApplication) has no worked-date column of its own, only
  // the dedicated Comp-Off request form does.
  workedDate: string | null;
  // null for a day credited through OT Approval — there is no separate day-taken date.
  requestedDate: string | null;
  reason: string | null;
  status: string;
  rejectionReason: string | null;
  createdAt: string;
}

interface CompOffBalance {
  available: number;
  earned: number;
  used: number;
  expired: number;
  encashed: number;
}

const STATUS_LABEL: Record<string, string> = {
  // The dedicated Comp-Off request form (CompOffRequest table) has a single
  // 'pending' stage. Comp-Off applied through the regular Apply for Leave
  // calendar (LeaveApplication) has two — pending_manager/pending_hr — kept
  // distinct here instead of collapsed, same coloring as the Leave page's
  // own status chips, so it's clear which stage a request is actually at.
  pending: 'Pending',
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

// The tab filter collapses the two-stage pending states into one 'Pending' tab
// (the row badge still shows which stage); the statuses are a union of the
// dedicated form's single stage and the leave-calendar flow's two stages.
const COMPOFF_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'];
const COMPOFF_PILL_TONES = { cancelled: 'neutral' } as const;
const getCompOffTab = (r: { status: string }) => (r.status === 'pending_manager' || r.status === 'pending_hr' ? 'pending' : r.status);

// Month of the comp-off day itself (the Comp-Off Date column).
const COMPOFF_FILTER_DEFS: FilterDef<CompOffRow>[] = [
  { key: 'month', label: 'Months', get: (r) => monthKey(r.requestedDate ?? r.workedDate ?? r.createdAt), format: formatMonthKey, sort: 'desc' },
];

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'UTC' }) : '—');

function EssCompOffInner() {
  const searchParams = useSearchParams();
  const openId = Number(searchParams.get('open')) || undefined;
  const [records, setRecords] = useState<CompOffRow[]>([]);
  const [balance, setBalance] = useState<CompOffBalance | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const tabs = useStatusTabs(records, getCompOffTab, { statuses: COMPOFF_STATUSES, labels: STATUS_LABEL, tones: COMPOFF_PILL_TONES });
  const f = useTableFilters(tabs.filtered, COMPOFF_FILTER_DEFS);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/comp-off-request');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to fetch');
      const json: { data: CompOffRow[]; balance: CompOffBalance | null } = await res.json();
      setRecords(json.data ?? []);
      setBalance(json.balance ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData();
  }, [fetchData]);

  const columns: Column<CompOffRow>[] = [
    { key: 'workedDate', label: 'Worked On', render: (r) => fmtDate(r.workedDate) },
    { key: 'requestedDate', label: 'Comp-Off Date', render: (r) => fmtDate(r.requestedDate) },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={statusTone(r.status)}>{STATUS_LABEL[r.status] ?? r.status}</StatusBadge>
      ),
    },
    { key: 'rejectionReason', label: 'Rejection Reason', render: (r) => r.rejectionReason ?? '—' },
  ];

  const credited = balance ? balance.earned : 0;
  const used = balance ? balance.used : 0;
  const remaining = balance ? balance.available : 0;

  return (
    <div className="space-y-5">
      <div>
        <PageBreadcrumb items={[{ label: 'Dashboard', href: '/ess/dashboard' }, { label: 'Comp-Off' }]} />
        <h1 className="mt-1 text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>Comp-Off</h1>
        <p className="mt-0.5 text-sm" style={{ color: 'var(--text-muted)' }}>
          To take a comp-off day, apply through <strong>Leave</strong> and pick <strong>Compensatory Off</strong> as the leave type,
          once it&apos;s been credited to your balance. This page shows your balance and comp-off history only.
        </p>
      </div>

      {!loading && balance && balance.earned > 0 && (
        <KPIGrid columns={3}>
          <KPICard label="Earned" value={credited} suffix="days" tone="info" />
          <KPICard label="Used" value={used} suffix="days" tone="warning" />
          <KPICard label="Remaining" value={remaining} suffix="days" tone={remaining > 0 ? 'success' : 'danger'} />
        </KPIGrid>
      )}

      <CompOffDaysPanel />

      <div>
        <h2 className="mb-2 text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Comp-off history</h2>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <StatusFilterTabs tabs={tabs} className="" />
          {f.controls}
        </div>
        <DataTable
          variant="card"
          columns={columns}
          data={f.filtered}
          loading={loading}
          emptyMessage={tabs.value ? `No ${(STATUS_LABEL[tabs.value] ?? tabs.value).toLowerCase()} comp-off requests.` : 'No comp-off history yet.'}
          highlightKey={openId}
        />
      </div>

      <OtConversionPanel />
    </div>
  );
}

export default function EssCompOffPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={null}>
      <EssCompOffInner />
    </Suspense>
  );
}
