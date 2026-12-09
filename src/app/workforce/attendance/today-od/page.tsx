'use client';

/**
 * Workforce › Attendance › Today's OD — who went out on live On-Duty on a day
 * (default today), with OD out / OD in, place, purpose and approval status.
 * Data: GET /api/workforce/attendance/live-od (src/lib/liveOnDuty.ts).
 * Approving stays in On-Duty Approvals; this page links there.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { DataTable, KPICard, KPIGrid, PageHeader, useToast, type Column } from '@/components/ui';
import DateInput from '@/components/ui/DateInput';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import type { LiveOdRow } from '@/components/attendance/LiveOdLine';
import { LiveOdProof } from '@/components/attendance/LiveOdProof';
import { LIVE_OD_ENDED_LABEL, LIVE_OD_STATE_LABEL, liveOdState, liveOdStripStyle, liveOdTimeStyle, odDuration, odHm } from '@/lib/liveOdDisplay';

function todayIst(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

export default function TodayOdPage() {
  const toast = useToast();
  const [date, setDate] = useState(todayIst);
  const [rows, setRows] = useState<LiveOdRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/live-od?from=${date}&to=${date}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to load');
      setRows(json.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [date, toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const counts = useMemo(() => {
    let onNow = 0, back = 0, pending = 0, rejected = 0;
    for (const r of rows) {
      const st = liveOdState(r.status);
      if (r.onNow) onNow++;
      else back++;
      if (st === 'pending') pending++;
      if (st === 'rejected') rejected++;
    }
    return { onNow, back, pending, rejected };
  }, [rows]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => `${r.employeeCode} ${r.employeeName} ${r.location} ${r.purpose}`.toLowerCase().includes(q));
  }, [rows, search]);

  const columns: Column<LiveOdRow>[] = [
    {
      key: 'employeeName',
      label: 'Employee',
      render: (r) => (
        <div>
          <div className="font-medium">{r.employeeName}</div>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{r.employeeCode}</div>
        </div>
      ),
    },
    {
      key: 'location',
      label: 'Going to',
      render: (r) => (
        <div>
          <div>{r.location}{r.isOthers ? <span style={{ color: 'var(--text-muted)' }}> (any location)</span> : null}</div>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{r.purpose}</div>
        </div>
      ),
    },
    { key: 'odOutAt', label: 'OD out', render: (r) => <span style={liveOdTimeStyle(liveOdState(r.status))}>{odHm(r.odOutAt)}</span> },
    {
      key: 'odInAt',
      label: 'OD in',
      render: (r) =>
        r.onNow ? (
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>On OD now</span>
        ) : (
          <div>
            <span style={liveOdTimeStyle(liveOdState(r.status))}>{odHm(r.odInAt)}</span>
            {r.endedBy && r.endedBy !== 'employee' && (
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{LIVE_OD_ENDED_LABEL[r.endedBy] ?? ''}</div>
            )}
          </div>
        ),
    },
    {
      key: 'proof',
      label: 'Location proof',
      render: (r) => <LiveOdProof p={{ place: r.siteName ?? r.location, startGeo: r.startGeo, startDistanceM: r.startDistanceM, startLat: r.startLat, startLng: r.startLng, endGeo: r.endGeo, endDistanceM: r.endDistanceM, endLat: r.endLat, endLng: r.endLng, ended: !r.onNow }} />,
    },
    { key: 'duration', label: 'Time on OD', render: (r) => (r.odInAt ? odDuration(r.odOutAt, r.odInAt) : '—') },
    {
      key: 'status',
      label: 'Status',
      render: (r) => {
        const st = liveOdState(r.status);
        return (
          <span className="inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold" style={liveOdStripStyle(st)}>
            {LIVE_OD_STATE_LABEL[st]}
          </span>
        );
      },
    },
    {
      key: 'open',
      label: '',
      render: (r) =>
        liveOdState(r.status) === 'pending' ? (
          <Link href={`/approvals/workforce/on-duty?open=${r.id}`} className="text-xs font-medium" style={{ color: 'var(--primary)' }}>
            Review
          </Link>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <MasterGroupTabs moduleLabel="Workforce" groupLabel="Attendance" />
      <PageHeader
        eyebrow="Attendance"
        title="Today's OD"
        description="Employees who went out on On-Duty after checking in. Red = waiting for approval, green = approved."
        actions={
          <div className="w-44">
            <DateInput value={date} onChange={(e) => setDate(e.target.value || todayIst())} />
          </div>
        }
      />
      <KPIGrid columns={4}>
        <KPICard label="On OD now" value={counts.onNow} tone="info" />
        <KPICard label="Returned" value={counts.back} tone="success" />
        <KPICard label="Pending approval" value={counts.pending} tone={counts.pending > 0 ? 'danger' : 'success'} />
        <KPICard label="Rejected" value={counts.rejected} tone="warning" />
      </KPIGrid>
      <DataTable
        variant="card"
        columns={columns}
        data={shown}
        loading={loading}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by name, code or place"
        emptyMessage={date === todayIst() ? 'No one has gone out on OD today.' : 'No OD on this day.'}
      />
    </div>
  );
}
