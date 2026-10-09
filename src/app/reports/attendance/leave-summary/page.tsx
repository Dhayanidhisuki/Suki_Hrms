/**
 * Leave Report — leave applications per employee for a selected period
 * with leave type, dates, days, status, and current leave balances.
 * Includes by-leave-type summary and status breakdown.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  Button, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard, Spinner,
  StatusBadge, leaveStatusTone, useToast,
} from '@/components/ui';
import { ReportChartCard, ReportBarChart, ReportDonutChart } from '@/components/ui/ReportCharts';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';

interface AppRow {
  id: number;
  employeeCode: string;
  employeeName: string;
  department: string;
  leaveTypeCode: string;
  leaveTypeName: string;
  isPaid: boolean;
  fromDate: string;
  toDate: string;
  numberOfDays: number;
  isHalfDay: boolean;
  calendarDays: number | null;
  status: string;
  reason: string | null;
  appliedAt: string;
  approvedAt: string | null;
  rejectionReason: string | null;
}

interface BalanceRow {
  employeeCode: string;
  employeeName: string;
  leaveTypeCode: string;
  leaveTypeName: string;
  openingBalance: number;
  accrued: number;
  availed: number;
  adjusted: number;
  closingBalance: number;
  encashed: number;
  lapsed: number;
  expired: number;
  pendingApproval: number;
}

interface ReportData {
  period: { year: number; month: number };
  statusSummary: {
    total: number;
    approved: number;
    pendingManager: number;
    pendingHr: number;
    rejected: number;
    cancelled: number;
  };
  byLeaveType: Array<{ leaveType: string; count: number; days: number; approvedDays?: number; approved: number; pending: number; rejected: number; cancelled?: number }>;
  applications: AppRow[];
  balances: BalanceRow[];
}

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

const statusLabel: Record<string, string> = {
  approved: 'Approved',
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export default function LeaveReportPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [view, setView] = useState<'applications' | 'balances'>('applications');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/attendance/leave-summary?year=${year}&month=${month}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load report');
      }
      setData(await res.json());
    } catch (err) {
      setData(null);
      toast.error(err instanceof Error ? err.message : 'Failed to load report');
    } finally {
      setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  const handleExport = () => {
    downloadUrl(`/api/reports/attendance/leave-summary?year=${year}&month=${month}&format=csv`);
  };
  const handleExportPdf = () => {
    downloadUrl(`/api/reports/attendance/leave-summary?year=${year}&month=${month}&format=pdf`);
  };

  // Excel carries all three views the page shows — applications, balances and
  // the by-leave-type summary — one sheet each, from the already-loaded data.
  const handleExportExcel = () => {
    if (!data) return;
    const apps = data.applications.map((a, i) => ({
      'Sl No': i + 1,
      'Emp Code': a.employeeCode,
      'Employee Name': a.employeeName,
      Department: a.department,
      'Leave Type': a.leaveTypeName,
      Paid: a.isPaid ? 'Yes' : 'No',
      'From Date': a.fromDate,
      'To Date': a.toDate,
      Days: a.numberOfDays,
      'Half Day': a.isHalfDay ? 'Yes' : 'No',
      Status: statusLabel[a.status] ?? a.status,
      Reason: a.reason ?? '',
      'Applied At': a.appliedAt,
      'Approved At': a.approvedAt ?? '',
    }));
    const balances = data.balances.map((b, i) => ({
      'Sl No': i + 1,
      'Emp Code': b.employeeCode,
      'Employee Name': b.employeeName,
      'Leave Type': b.leaveTypeName,
      Opening: b.openingBalance,
      Accrued: b.accrued,
      Availed: b.availed,
      Adjusted: b.adjusted,
      Closing: b.closingBalance,
      Encashed: b.encashed,
      Lapsed: b.lapsed,
      Expired: b.expired,
      'Pending Approval': b.pendingApproval,
    }));
    const byType = data.byLeaveType.map((t) => ({
      'Leave Type': t.leaveType, Applications: t.count, Days: t.days,
      Approved: t.approved, Pending: t.pending, Rejected: t.rejected,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(apps), 'Applications');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(balances), 'Balances');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(byType), 'By Leave Type');
    XLSX.writeFile(wb, `leave_report_${year}_${String(month).padStart(2, '0')}.xlsx`);
  };

  const hasRows = (data?.applications.length ?? 0) > 0 || (data?.balances.length ?? 0) > 0;

  const statusChartData = useMemo(() => {
    if (!data) return [];
    return [
      { name: 'Approved', value: data.statusSummary.approved },
      { name: 'Pending Manager', value: data.statusSummary.pendingManager },
      { name: 'Pending HR', value: data.statusSummary.pendingHr },
      { name: 'Rejected', value: data.statusSummary.rejected },
      { name: 'Cancelled', value: data.statusSummary.cancelled },
    ];
  }, [data]);
  const byTypeChartData = useMemo(
    () => (data?.byLeaveType ?? []).map((t) => ({ name: t.leaveType, days: t.days })),
    [data]
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Leave Report"
        description="Leave applications and balances per employee for the selected month."
        actions={
          <>
            <div className="w-40">
              <SearchableSelect
                value={month}
                options={MONTH_OPTIONS}
                onChange={(v) => { if (v !== '') setMonth(Number(v)); }}
                placeholder="Month"
              />
            </div>
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="form-control w-24"
            />
            <Button variant="primary" size="sm" onClick={handleExport} disabled={!hasRows}>
              Export CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportExcel} disabled={!hasRows}>
              Download Excel
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportPdf} disabled={!hasRows}>
              Download PDF
            </Button>
          </>
        }
      />

      {loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : data ? (
        <div className="space-y-4">
          {/* Status Summary Cards */}
          <KPIGrid columns={3}>
            <KPICard label="Total" value={data.statusSummary.total} tone="accent" />
            <KPICard label="Approved" value={data.statusSummary.approved} tone="success" />
            <KPICard label="Pending Mgr" value={data.statusSummary.pendingManager} tone="warning" />
            <KPICard label="Pending HR" value={data.statusSummary.pendingHr} tone="warning" />
            <KPICard label="Rejected" value={data.statusSummary.rejected} tone="danger" />
            <KPICard label="Cancelled" value={data.statusSummary.cancelled} tone="info" />
          </KPIGrid>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <ReportChartCard title="Applications by Status">
              <ReportDonutChart data={statusChartData} centerSubtext="applications" />
            </ReportChartCard>
            <ReportChartCard title="Days by Leave Type" subtitle="Approved + pending; rejected and cancelled excluded">
              <ReportBarChart data={byTypeChartData} xKey="name" yKey="days" seriesName="Days" />
            </ReportChartCard>
          </div>

          {/* By Leave Type */}
          {data.byLeaveType.length > 0 && (
            <SectionCard title="By Leave Type" flush>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Leave Type</th>
                      <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Count</th>
                      <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }} title="Approved + pending; rejected and cancelled excluded">Days (appr. + pend.)</th>
                      <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Approved Days</th>
                      <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Approved</th>
                      <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Pending</th>
                      <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Rejected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byLeaveType.map((t, i) => (
                      <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                        <td className="px-4 py-2.5" style={{ color: 'var(--text-primary)' }}>{t.leaveType}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{t.count}</td>
                        <td className="px-4 py-2.5 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{t.days.toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{(t.approvedDays ?? 0).toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--color-success)' }}>{t.approved}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--color-warning)' }}>{t.pending}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--color-danger)' }}>{t.rejected}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {/* View Toggle */}
          <SectionCard
            title={view === 'applications' ? 'Leave Applications' : 'Leave Balances'}
            count={view === 'applications' ? data.applications.length : data.balances.length}
            actions={
              <>
                <Button size="xs" variant={view === 'applications' ? 'primary' : 'secondary'} onClick={() => setView('applications')}>
                  Applications
                </Button>
                <Button size="xs" variant={view === 'balances' ? 'primary' : 'secondary'} onClick={() => setView('balances')}>
                  Balances
                </Button>
              </>
            }
            flush
          >
            {/* Applications Table */}
            {view === 'applications' && (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Code</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Name</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Dept</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Leave Type</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>From</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>To</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Days</th>
                      <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Half</th>
                      <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Paid</th>
                      <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Status</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.applications.length === 0 ? (
                      <tr><td colSpan={11} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>No leave applications for this period.</td></tr>
                    ) : data.applications.map((a, i) => (
                      <tr key={a.id} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                        <td className="px-3 py-3 font-medium" style={{ color: 'var(--text-primary)' }}>{a.employeeCode}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{a.employeeName}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{a.department}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{a.leaveTypeName}</td>
                        <td className="px-3 py-3 tabular-nums" style={{ color: 'var(--text-primary)' }}>{a.fromDate}</td>
                        <td className="px-3 py-3 tabular-nums" style={{ color: 'var(--text-primary)' }}>{a.toDate}</td>
                        <td className="px-3 py-3 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{a.numberOfDays.toFixed(2)}</td>
                        <td className="px-3 py-3 text-center">
                          {a.isHalfDay
                            ? <Icon name="check" size={14} strokeWidth={2.5} className="inline-block" style={{ color: 'var(--color-warning)' }} />
                            : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                        </td>
                        <td className="px-3 py-3 text-center">
                          {a.isPaid
                            ? <Icon name="check" size={14} strokeWidth={2.5} className="inline-block" style={{ color: 'var(--color-success)' }} />
                            : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <StatusBadge tone={leaveStatusTone(a.status)} dot>
                            {statusLabel[a.status] ?? a.status}
                          </StatusBadge>
                        </td>
                        <td className="px-3 py-3 text-xs" style={{ color: 'var(--text-muted)' }}>{a.reason ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Balances Table */}
            {view === 'balances' && (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Code</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Name</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Leave Type</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Opening</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Accrued</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Availed</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Encashed</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Lapsed</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Expired</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Pending</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Closing</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.balances.length === 0 ? (
                      <tr><td colSpan={11} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>No leave balances for this year.</td></tr>
                    ) : data.balances.map((b, i) => (
                      <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                        <td className="px-3 py-3 font-medium" style={{ color: 'var(--text-primary)' }}>{b.employeeCode}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{b.employeeName}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{b.leaveTypeName}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-muted)' }}>{b.openingBalance.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--color-success)' }}>{b.accrued.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--color-danger)' }}>{b.availed.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.encashed.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.lapsed.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.expired.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--color-warning)' }}>{b.pendingApproval.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.closingBalance.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      ) : null}
    </div>
  );
}
