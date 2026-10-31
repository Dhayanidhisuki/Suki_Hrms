/**
 * Comp-Off Report — comp-off balances, transactions, and requests
 * matching with OT payroll (COMP_OFF settlements). Shows per-employee
 * balance, transaction log, requests, and OT days settled as comp-off.
 */

'use client';

import { Fragment, useState, useEffect, useCallback, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  Button, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard, Spinner,
  StatusBadge, statusTone, useToast, type BadgeTone,
} from '@/components/ui';
import { ReportChartCard } from '@/components/ui/ReportCharts';
import { ReportRankedList } from '@/components/ui/ReportRanked';
import { ReportLollipopChart } from '@/components/ui/ReportVariety';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

interface TxnRow {
  id: number;
  date: string;
  type: string; // CREDIT | DEBIT | EXPIRE | ENCASH
  days: number;
  balanceAfter: number;
  reason: string | null;
  sourceType: string | null; // OT_APPROVAL | LEAVE | MANUAL | EXPIRY
  sourceId: number | null;
}

interface ReqRow {
  id: number;
  workedDate: string;
  requestedDate: string;
  status: string;
  reason: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
}

interface OtCompOffRow {
  id: number;
  date: string;
  dayOfWeek: string;
  shiftCode: string;
  shiftName: string;
  status: string;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
  isHolidayWorked: boolean;
  isWeeklyOffWorked: boolean;
  otManagerActionAt: string | null;
  otHrActionAt: string | null;
}

interface CompOffRow {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  employeeName: string;
  department: string;
  currentBalance: number;
  totalEarned: number;
  totalUsed: number;
  totalExpired: number;
  totalEncashed: number;
  txnCount: number;
  creditsThisMonth: number;
  debitsThisMonth: number;
  expiredThisMonth: number;
  encashedThisMonth: number;
  requestCount: number;
  approvedRequests: number;
  pendingRequests: number;
  rejectedRequests: number;
  otCompOffCount: number;
  otCompOffMinutes: number;
  txnBreakdown: TxnRow[];
  reqBreakdown: ReqRow[];
  otCompOffBreakdown: OtCompOffRow[];
}

interface ReportData {
  policy: {
    minQualifyingHours: number;
    qualifyingDayTypes: string;
    expiryMonths: number;
    allowEncashment: boolean;
    encashmentRatePerDay: number | null;
    autoCreditOnApproval: boolean;
  } | null;
  rows: CompOffRow[];
  totals: {
    currentBalance: number;
    totalEarned: number;
    totalUsed: number;
    creditsThisMonth: number;
    debitsThisMonth: number;
    expiredThisMonth: number;
    encashedThisMonth: number;
    otCompOffCount: number;
    otCompOffMinutes: number;
    pendingRequests: number;
  };
}

const txnTypeTone: Record<string, BadgeTone> = {
  CREDIT: 'success',
  DEBIT: 'danger',
  EXPIRE: 'warning',
  ENCASH: 'info',
};

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

export default function CompOffReportPage() {
  const [year, setYear] = usePersistedState('year', new Date().getFullYear());
  const [month, setMonth] = usePersistedState('month', new Date().getMonth() + 1);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/attendance/comp-off?year=${year}&month=${month}`);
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

  // Department comes from the row; designation / employee type from the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<CompOffRow>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    ...(directory.byCode.size > 0
      ? ([
          { key: 'designation', label: 'Designations', get: (r) => directory.byCode.get(r.employeeCode)?.designation },
          { key: 'employeeType', label: 'Employee Types', get: (r) => directory.byCode.get(r.employeeCode)?.employeeType },
        ] as FilterDef<CompOffRow>[])
      : []),
    {
      key: 'activity',
      label: 'Comp-Off Activity',
      options: [
        { value: 'balance', label: 'Has balance', test: (r) => r.currentBalance > 0 },
        { value: 'pending', label: 'Pending requests', test: (r) => r.pendingRequests > 0 },
        { value: 'ot', label: 'OT settled as comp-off', test: (r) => r.otCompOffCount > 0 },
        { value: 'expired', label: 'Expired this month', test: (r) => r.expiredThisMonth > 0 },
      ],
    },
  ], [directory]);
  const tableFilters = useTableFilters(data?.rows ?? [], filterDefs);
  const shownRows = tableFilters.filtered;

  const toggleRow = (id: number) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => {
    if (!data) return;
    setExpandedRows(new Set(data.rows.map((r) => r.id)));
  };

  const collapseAll = () => setExpandedRows(new Set());

  const openExport = (format: 'csv' | 'pdf', detail: boolean) => {
    const params = new URLSearchParams({ year: String(year), month: String(month), format });
    if (detail) params.set('detail', '1');
    downloadUrl(`/api/reports/attendance/comp-off?${params.toString()}`);
  };
  const handleExport = (detail: boolean) => openExport('csv', detail);

  // One workbook covering both views: the per-employee summary and the flat
  // transaction log the detail export uses, built from the loaded rows.
  const handleExportExcel = () => {
    if (!data) return;
    const summary = shownRows.map((r, i) => ({
      'Sl No': i + 1,
      [EMP_ID_LABEL]: empId(r),
      'Employee Name': r.employeeName,
      Department: r.department,
      'Current Balance': r.currentBalance,
      'Total Earned': r.totalEarned,
      'Total Used': r.totalUsed,
      'Total Expired': r.totalExpired,
      'Total Encashed': r.totalEncashed,
      'Credits (This Month)': r.creditsThisMonth,
      'Debits (This Month)': r.debitsThisMonth,
      'Expired (This Month)': r.expiredThisMonth,
      'Encashed (This Month)': r.encashedThisMonth,
      Requests: r.requestCount,
      Approved: r.approvedRequests,
      Pending: r.pendingRequests,
      Rejected: r.rejectedRequests,
      'OT Comp-Off Days': r.otCompOffCount,
      'OT Comp-Off Minutes': r.otCompOffMinutes,
    }));
    const txns = shownRows.flatMap((r) =>
      r.txnBreakdown.map((t) => ({
        [EMP_ID_LABEL]: empId(r),
        'Employee Name': r.employeeName,
        Department: r.department,
        Date: t.date,
        Type: t.type,
        Days: t.days,
        'Balance After': t.balanceAfter,
        'Source Type': t.sourceType ?? '',
        Reason: t.reason ?? '',
      }))
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), 'Summary');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txns), 'Transactions');
    XLSX.writeFile(wb, `comp_off_${year}_${String(month).padStart(2, '0')}.xlsx`);
  };

  const hasRows = (data?.rows.length ?? 0) > 0;

  const movementChartData = useMemo(() => {
    if (!data) return [];
    return [
      { name: 'Credits', value: data.totals.creditsThisMonth },
      { name: 'Debits', value: data.totals.debitsThisMonth },
      { name: 'Expired', value: data.totals.expiredThisMonth },
      { name: 'Encashed', value: data.totals.encashedThisMonth },
    ];
  }, [data]);
  const topBalanceChartData = useMemo(
    () =>
      (data?.rows ?? [])
        .slice()
        .sort((a, b) => b.currentBalance - a.currentBalance)
        .slice(0, 10)
        .map((r) => ({ name: empId(r), balance: r.currentBalance })),
    [data]
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Comp-Off Report"
        description="Per-employee comp-off balances, transaction log, and requests matched against OT days settled as comp-off in payroll."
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
              type="number" step="any"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="form-control w-24"
            />
            <Button variant="primary" size="sm" onClick={() => handleExport(false)} disabled={!hasRows}>
              Export Summary CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleExport(true)} disabled={!hasRows}>
              Export Detail CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportExcel} disabled={!hasRows}>
              Download Excel
            </Button>
            <Button variant="secondary" size="sm" onClick={() => openExport('pdf', false)} disabled={!hasRows}>
              Summary PDF
            </Button>
            <Button variant="secondary" size="sm" onClick={() => openExport('pdf', true)} disabled={!hasRows}>
              Detail PDF
            </Button>
          </>
        }
      />

      {loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : data ? (
        <div className="space-y-4">
          {/* Comp-Off Policy */}
          {data.policy && (
            <SectionCard title="Comp-Off Policy">
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Min Qualifying Hours</div><div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.policy.minQualifyingHours}</div></div>
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Qualifying Day Types</div><div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.policy.qualifyingDayTypes}</div></div>
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Expiry Months</div><div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.policy.expiryMonths}</div></div>
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Encashment</div><div className="text-sm font-medium" style={{ color: data.policy.allowEncashment ? 'var(--color-success)' : 'var(--color-danger)' }}>{data.policy.allowEncashment ? 'Allowed' : 'Not Allowed'}</div></div>
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Encashment Rate/Day</div><div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.policy.encashmentRatePerDay != null ? `₹${data.policy.encashmentRatePerDay.toFixed(2)}` : '—'}</div></div>
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Auto-Credit on Approval</div><div className="text-sm font-medium" style={{ color: data.policy.autoCreditOnApproval ? 'var(--color-success)' : 'var(--color-danger)' }}>{data.policy.autoCreditOnApproval ? 'Yes' : 'No'}</div></div>
              </div>
            </SectionCard>
          )}

          {/* Summary Cards */}
          <KPIGrid columns={4}>
            <KPICard label="Employees with Comp-Off" value={data.rows.length} tone="info" />
            <KPICard label="Total Current Balance" value={data.totals.currentBalance.toFixed(2)} tone="accent" />
            <KPICard label="Credits (This Month)" value={data.totals.creditsThisMonth.toFixed(2)} tone="success" />
            <KPICard label="Debits (This Month)" value={data.totals.debitsThisMonth.toFixed(2)} tone="danger" />
            <KPICard label="OT Comp-Off Days" value={data.totals.otCompOffCount} tone="accent" />
          </KPIGrid>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ReportChartCard title="Balance Movement (This Month)">
              <ReportLollipopChart data={movementChartData} xKey="name" yKey="value" seriesName="Days" />
            </ReportChartCard>
            <ReportChartCard title="Top 10 Current Balances">
              <ReportRankedList data={topBalanceChartData} labelKey="name" valueKey="balance" unit="day" />
            </ReportChartCard>
          </div>

          {/* Summary Table */}
          <SectionCard
            title="Per-Employee Comp-Off"
            count={shownRows.length}
            actions={
              <>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{data.totals.pendingRequests} pending requests</span>
                <Button size="xs" variant="secondary" onClick={expandAll}>Expand All</Button>
                <Button size="xs" variant="secondary" onClick={collapseAll}>Collapse All</Button>
              </>
            }
            flush
          >
            <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
              {tableFilters.controls}
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}></th>
                    <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>{EMP_ID_LABEL}</th>
                    <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Name</th>
                    <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Dept</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Current Bal</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Total Earned</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Total Used</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Credits<br />(Month)</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Debits<br />(Month)</th>
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>OT Comp-Off<br />Days</th>
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Requests</th>
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Pending</th>
                  </tr>
                </thead>
                <tbody>
                  {shownRows.length === 0 ? (
                    <tr><td colSpan={12} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>{data.rows.length === 0 ? 'No comp-off activity for this period.' : 'No employees match the selected filters.'}</td></tr>
                  ) : shownRows.map((r, idx) => (
                    <Fragment key={r.id}>
                      <tr
                        className="transition-colors cursor-pointer"
                        style={{ borderTop: '1px solid var(--border-main)', backgroundColor: idx % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = idx % 2 === 1 ? 'var(--bg-subtle)' : 'transparent')}
                        onClick={() => toggleRow(r.id)}
                      >
                        <td className="px-3 py-3 text-center">
                          <Icon
                            name={expandedRows.has(r.id) ? 'chevron-down' : 'chevron'}
                            size={14}
                            strokeWidth={2}
                            className="inline-block"
                            style={{ color: 'var(--primary)' }}
                          />
                        </td>
                        <td className="px-3 py-3 font-medium" style={{ color: 'var(--text-primary)' }}>{empId(r)}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{r.employeeName}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{r.department}</td>
                        <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.currentBalance.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--color-success)' }}>{r.totalEarned.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--color-danger)' }}>{r.totalUsed.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--color-success)' }}>{r.creditsThisMonth.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--color-danger)' }}>{r.debitsThisMonth.toFixed(2)}</td>
                        <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--primary)' }}>{r.otCompOffCount}</td>
                        <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.requestCount}</td>
                        <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--color-warning)' }}>{r.pendingRequests}</td>
                      </tr>
                      {expandedRows.has(r.id) && (
                        <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                          <td colSpan={12} className="px-6 py-4">
                            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                              {/* Transactions */}
                              <div>
                                <h3 className="mb-2 text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>
                                  Transactions (This Month)
                                </h3>
                                {r.txnBreakdown.length === 0 ? (
                                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>No transactions this month.</div>
                                ) : (
                                  <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                                    <table className="min-w-full text-xs">
                                      <thead>
                                        <tr style={{ borderBottom: '1px solid var(--border-main)' }}>
                                          <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Date</th>
                                          <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Type</th>
                                          <th className="px-2 py-1 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Days</th>
                                          <th className="px-2 py-1 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Bal After</th>
                                          <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Source</th>
                                          <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Reason</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {r.txnBreakdown.map((t, i) => (
                                          <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                                            <td className="px-2 py-1 tabular-nums" style={{ color: 'var(--text-primary)' }}>{t.date}</td>
                                            <td className="px-2 py-1"><StatusBadge tone={txnTypeTone[t.type] ?? 'neutral'}>{t.type}</StatusBadge></td>
                                            <td className="px-2 py-1 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{t.days.toFixed(2)}</td>
                                            <td className="px-2 py-1 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{t.balanceAfter.toFixed(2)}</td>
                                            <td className="px-2 py-1" style={{ color: 'var(--text-muted)' }}>{t.sourceType ?? '—'}</td>
                                            <td className="px-2 py-1" style={{ color: 'var(--text-muted)' }}>{t.reason ?? '—'}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </div>

                              {/* Requests */}
                              <div>
                                <h3 className="mb-2 text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>
                                  Comp-Off Requests
                                </h3>
                                {r.reqBreakdown.length === 0 ? (
                                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>No requests this month.</div>
                                ) : (
                                  <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                                    <table className="min-w-full text-xs">
                                      <thead>
                                        <tr style={{ borderBottom: '1px solid var(--border-main)' }}>
                                          <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Worked Date</th>
                                          <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Requested Date</th>
                                          <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Status</th>
                                          <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Reason</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {r.reqBreakdown.map((q, i) => (
                                          <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                                            <td className="px-2 py-1 tabular-nums" style={{ color: 'var(--text-primary)' }}>{q.workedDate}</td>
                                            <td className="px-2 py-1 tabular-nums" style={{ color: 'var(--text-primary)' }}>{q.requestedDate}</td>
                                            <td className="px-2 py-1"><StatusBadge tone={statusTone(q.status)}>{q.status}</StatusBadge></td>
                                            <td className="px-2 py-1" style={{ color: 'var(--text-muted)' }}>{q.reason ?? '—'}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </div>

                              {/* OT Comp-Off Matching */}
                              <div>
                                <h3 className="mb-2 text-xs font-semibold uppercase" style={{ color: 'var(--primary)' }}>
                                  OT Settled as Comp-Off (Payroll Matching)
                                </h3>
                                {r.otCompOffBreakdown.length === 0 ? (
                                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>No OT comp-off settlements this month.</div>
                                ) : (
                                  <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                                    <table className="min-w-full text-xs">
                                      <thead>
                                        <tr style={{ borderBottom: '1px solid var(--border-main)' }}>
                                          <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Date</th>
                                          <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Day</th>
                                          <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Shift</th>
                                          <th className="px-2 py-1 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>OT Calc Min</th>
                                          <th className="px-2 py-1 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>OT Appr Min</th>
                                          <th className="px-2 py-1 text-center font-semibold" style={{ color: 'var(--text-secondary)' }}>H/W</th>
                                          <th className="px-2 py-1 text-center font-semibold" style={{ color: 'var(--text-secondary)' }}>WO/W</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {r.otCompOffBreakdown.map((d, i) => (
                                          <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                                            <td className="px-2 py-1 tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.date}</td>
                                            <td className="px-2 py-1" style={{ color: 'var(--text-muted)' }}>{d.dayOfWeek}</td>
                                            <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>{d.shiftCode}</td>
                                            <td className="px-2 py-1 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.otMinutesCalculated}</td>
                                            <td className="px-2 py-1 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.otMinutesApproved ?? '—'}</td>
                                            <td className="px-2 py-1 text-center" style={{ color: d.isHolidayWorked ? 'var(--primary)' : 'var(--text-muted)' }}>{d.isHolidayWorked ? '✓' : '—'}</td>
                                            <td className="px-2 py-1 text-center" style={{ color: d.isWeeklyOffWorked ? 'var(--color-info)' : 'var(--text-muted)' }}>{d.isWeeklyOffWorked ? '✓' : '—'}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
                {data.rows.length > 0 && (
                  <tfoot>
                    <tr style={{ borderTop: '2px solid var(--border-main)', backgroundColor: 'var(--bg-hover)' }}>
                      <td colSpan={4}></td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{data.totals.currentBalance.toFixed(2)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--color-success)' }}>{data.totals.totalEarned.toFixed(2)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--color-danger)' }}>{data.totals.totalUsed.toFixed(2)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--color-success)' }}>{data.totals.creditsThisMonth.toFixed(2)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--color-danger)' }}>{data.totals.debitsThisMonth.toFixed(2)}</td>
                      <td className="px-3 py-3 text-center font-bold tabular-nums" style={{ color: 'var(--primary)' }}>{data.totals.otCompOffCount}</td>
                      <td colSpan={2}></td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </SectionCard>
        </div>
      ) : null}
    </div>
  );
}
