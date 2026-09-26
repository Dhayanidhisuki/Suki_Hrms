/**
 * Employee Self Service — Attendance. Self-service: always the logged-in
 * user's own daily attendance, resolved server-side. Read-only — an
 * employee raises corrections via Mis-Punch Requests, not here.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { attendanceStatusTone, Button, DataTable, KPICard, PageHeader, SearchableSelect, Spinner, StatusBadge, useToast, type Column } from '@/components/ui';
import { handleExport } from '@/lib/export-utils';

interface DayRow {
  id: number;
  date: string;
  status: string;
  inTime: string | null;
  outTime: string | null;
  workingMinutes: number;
  lateMinutes: number;
  earlyOutMinutes: number;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
  otApprovalStatus: string | null;
  shiftMaster: { code: string; name: string } | null;
}

interface Summary {
  totalWorkingDays: number;
  payableDays: string;
  presentDays: string;
  absentDays: string;
  leaveDays: string;
  lopDays: string;
  otMinutesTotal: number;
  lateMinutesTotal: number;
  earlyOutMinutesTotal: number;
  status: string;
}

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

function hm(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function wallClock(iso: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
}

export default function EssAttendancePage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [days, setDays] = useState<DayRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/my-attendance?year=${year}&month=${month}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load attendance');
      }
      const json = await res.json();
      setDays(json.data ?? []);
      setSummary(json.summary);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load attendance');
    } finally {
      setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  function exportAttendanceData(format: 'csv' | 'excel' | 'pdf') {
    const exportData = days.map(d => ({
      Date: new Date(d.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }),
      Status: d.status,
      Shift: d.shiftMaster?.code ?? '—',
      'In Time': d.inTime ? wallClock(d.inTime) : '—',
      'Out Time': d.outTime ? wallClock(d.outTime) : '—',
      'Working Hrs': d.workingMinutes > 0 ? hm(d.workingMinutes) : '—',
      'Late (min)': d.lateMinutes > 0 ? d.lateMinutes : '—',
      'Early Out (min)': d.earlyOutMinutes > 0 ? d.earlyOutMinutes : '—',
      'OT': d.otApprovalStatus === 'approved' ? hm(d.otMinutesApproved ?? 0) : hm(d.otMinutesCalculated),
    }));

    handleExport({
      filename: `attendance_${year}-${String(month).padStart(2, '0')}`,
      data: exportData,
      format,
      title: `Attendance Report - ${new Date(2024, month - 1).toLocaleString('default', { month: 'long', year: 'numeric' })}`,
    });
  }

  const columns: Column<DayRow>[] = [
    {
      key: 'date',
      label: 'Date',
      render: (d) => new Date(d.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', weekday: 'short', timeZone: 'UTC' }),
    },
    {
      key: 'status',
      label: 'Status',
      render: (d) => <StatusBadge tone={attendanceStatusTone(d.status)}>{d.status}</StatusBadge>,
    },
    {
      key: 'shift',
      label: 'Shift',
      render: (d) => <span style={{ color: 'var(--text-muted)' }}>{d.shiftMaster?.code ?? '—'}</span>,
    },
    { key: 'inTime', label: 'In', render: (d) => wallClock(d.inTime) },
    { key: 'outTime', label: 'Out', render: (d) => wallClock(d.outTime) },
    {
      key: 'workingMinutes',
      label: 'Working Hrs',
      render: (d) => (d.workingMinutes > 0 ? hm(d.workingMinutes) : '—'),
    },
    {
      key: 'lateMinutes',
      label: 'Late',
      render: (d) =>
        d.lateMinutes > 0 ? (
          <span style={{ color: 'var(--color-danger)' }}>{d.lateMinutes}m</span>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
    {
      key: 'earlyOutMinutes',
      label: 'Early Out',
      render: (d) =>
        d.earlyOutMinutes > 0 ? (
          <span style={{ color: 'var(--color-danger)' }}>{d.earlyOutMinutes}m</span>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
    {
      key: 'ot',
      label: 'OT',
      render: (d) => {
        const otMinutes = d.otApprovalStatus === 'approved' ? (d.otMinutesApproved ?? 0) : d.otMinutesCalculated;
        return otMinutes > 0 ? hm(otMinutes) : '—';
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="My Attendance"
        description="Your daily attendance for the selected month."
        actions={
          <>
            {(['csv', 'excel', 'pdf'] as const).map((fmt) => (
              <Button
                key={fmt}
                variant="primary"
                size="sm"
                onClick={() => exportAttendanceData(fmt)}
                disabled={days.length === 0}
                title={`Download as ${fmt.toUpperCase()}`}
              >
                {fmt.toUpperCase()}
              </Button>
            ))}
            <div className="w-40">
              <SearchableSelect
                value={month}
                options={MONTH_OPTIONS}
                onChange={(v) => {
                  if (v !== '') setMonth(Number(v));
                }}
                placeholder="Month"
              />
            </div>
            <div className="w-24">
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="form-control"
              />
            </div>
          </>
        }
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : (
        <>
          {summary && (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
              <KPICard label="Present" value={summary.presentDays} tone="success" />
              <KPICard label="Absent" value={summary.absentDays} tone={Number(summary.absentDays) > 0 ? 'danger' : 'success'} />
              <KPICard label="Leave" value={summary.leaveDays} tone="info" />
              <KPICard label="LOP" value={summary.lopDays} tone={Number(summary.lopDays) > 0 ? 'danger' : 'success'} />
              <KPICard label="Late" value={hm(summary.lateMinutesTotal)} tone={summary.lateMinutesTotal > 0 ? 'warning' : 'success'} />
              <KPICard label="OT" value={hm(summary.otMinutesTotal)} tone="accent" />
            </div>
          )}

          <DataTable
            variant="card"
            columns={columns}
            data={days}
            emptyMessage="No attendance records for this month."
          />
        </>
      )}
    </div>
  );
}
