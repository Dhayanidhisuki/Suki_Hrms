/**
 * Attendance Statement Report — per-employee daily attendance for a month,
 * week or day.
 *
 * Two views of the same rows:
 *  - Muster (default): dates across the top, one block of lines per employee
 *    (Status, In, Out, Hrs, Late, Early, OT …) and the totals after the days.
 *  - List: one row per employee with the totals; a row opens the day-by-day
 *    detail (shift, OT approval, settlement, LOM, day-type flags).
 * Export Excel and Preview follow the view on screen.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { PeriodFilter, Button, Checkbox, DataTable, EmptyState, PageHeader, PreviewButton, SectionCard, Spinner, StatusBadge, TablePager, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { exportMatch } from '@/lib/reportXlsx';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import Icon from '@/components/layout/NavIcons';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { usePersistedState } from '@/hooks/usePersistedState';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { saveBlob } from '@/lib/downloadUrl';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import StatementMuster, { StatementLegend } from '@/components/reports/StatementMuster';
import {
  DEFAULT_LINES,
  OPTIONAL_LINES,
  STATEMENT_LEGEND,
  datesBetween,
  lateMinOf,
  otMinOf,
  statementMusterFileName,
  statementMusterXlsxBlob,
  type StatementLineKey,
  type StatementMusterSheet,
  type StatementRow,
} from '@/lib/attendanceStatementMuster';

type EmpRow = StatementRow;

interface ReportData {
  period: { year: number; month: number; from?: string; to?: string; label?: string };
  employees: number;
  rows: EmpRow[];
}

type StatementView = 'muster' | 'list';
const VIEWS: { key: StatementView; label: string }[] = [
  { key: 'muster', label: 'Muster' },
  { key: 'list', label: 'List' },
];
/** Employees per page in the muster (each one is several lines tall). */
const MUSTER_PAGE = 50;
const LINE_KEYS = new Set<string>(OPTIONAL_LINES.map((l) => l.key));

const statusColor: Record<string, string> = {
  Present: '#166534',
  Absent: '#dc2626',
  HalfDay: '#b45309',
  WeeklyOff: '#6b7280',
  Holiday: '#7c3aed',
  Leave: '#2563eb',
  OnDuty: '#0891b2',
  LOP: '#dc2626',
  MissingPunch: '#dc2626',
  Permission: '#b45309',
};

export default function AttendanceStatementReportPage() {
  const { period, setPeriod, query: periodQs, label: periodText, fileTag: periodTag, from: periodFrom, to: periodTo } = useReportPeriod();
  // Muster or List, and which lines the muster shows — remembered for the tab like the period.
  const [storedView, setView] = usePersistedState<StatementView>('view', 'muster');
  const view: StatementView = storedView === 'list' ? 'list' : 'muster';
  const [storedLines, setLines] = usePersistedState<StatementLineKey[]>('lines', DEFAULT_LINES);
  const lines = useMemo(() => (Array.isArray(storedLines) ? storedLines.filter((k) => LINE_KEYS.has(k)) : DEFAULT_LINES), [storedLines]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  // Excel drops the columns hidden on screen (the file's own names differ for two of them).
  const arrangeCsv = useReportExportOrder().csv({ aliases: { 'Employee Name': 'Name', Department: 'Dept' } });
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/attendance/statement?${periodQs}`);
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
  }, [periodQs, toast]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  // Department / designation come from the row; employee type from the employee
  // directory. Each employee row is a month, so the Exceptions flags mean
  // "had at least one such day in the month".
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<EmpRow>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    ...(directory.byCode.size > 0
      ? ([{ key: 'employeeType', label: 'Employee Types', get: (r) => directory.byCode.get(r.employeeCode)?.employeeType }] as FilterDef<EmpRow>[])
      : []),
    { key: 'status', label: 'Statuses', get: (r) => r.summary?.status },
    {
      key: 'exceptions',
      label: 'Exceptions',
      options: [
        { value: 'late', label: 'Late', test: (r) => (r.summary?.lateMinutesTotal ?? 0) > 0 || r.dailyBreakdown.some((d) => d.lateMinutes > 0) },
        { value: 'early', label: 'Early Out', test: (r) => (r.summary?.earlyOutMinutesTotal ?? 0) > 0 || r.dailyBreakdown.some((d) => d.earlyOutMinutes > 0) },
        { value: 'lom', label: 'LOM', test: (r) => r.dailyBreakdown.some((d) => d.lomApprovalStatus !== '—' && d.lomApprovalStatus !== 'not_applicable') },
        { value: 'ot', label: 'OT', test: (r) => (r.summary?.otMinutesTotal ?? 0) > 0 || r.dailyBreakdown.some((d) => d.otMinutesCalculated > 0) },
        { value: 'missing', label: 'Missing Punch', test: (r) => r.missingPunchDays > 0 },
      ],
    },
  ], [directory]);
  const tableFilters = useTableFilters(data?.rows ?? [], filterDefs);
  const shownRows = tableFilters.filtered;

  // ── Muster view ──
  // The day columns: the dates the server reported on (a salary cycle may not be the calendar month).
  const dates = useMemo(
    () => datesBetween(data?.period.from ?? periodFrom, data?.period.to ?? periodTo),
    [data, periodFrom, periodTo],
  );
  const musterRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return shownRows;
    return shownRows.filter((r) => `${r.employeeCode} ${r.oldEmployeeCode ?? ''} ${r.employeeName}`.toLowerCase().includes(q));
  }, [shownRows, search]);
  const musterPage = Math.min(page, Math.max(1, Math.ceil(musterRows.length / MUSTER_PAGE)));
  const pageRows = useMemo(() => musterRows.slice((musterPage - 1) * MUSTER_PAGE, musterPage * MUSTER_PAGE), [musterRows, musterPage]);
  const toggleLine = (key: StatementLineKey, on: boolean) => setLines(on ? [...lines.filter((k) => k !== key), key] : lines.filter((k) => k !== key));

  /** The file holds every employee left after the search and filters (not just this page), with the lines ticked. */
  const musterSheet = (): StatementMusterSheet => ({
    title: `Attendance Statement — ${periodText}`,
    subtitle: data?.period.label && data.period.label !== periodText ? data.period.label : undefined,
    filters: [...(search.trim() ? [{ label: 'Search', value: search.trim() }] : []), ...tableFilters.active],
    dates,
    lines,
    rows: musterRows,
  });
  const exportMuster = async () => {
    if (!musterRows.length) {
      toast.error('There is nothing to export for this selection.');
      return;
    }
    setExporting(true);
    try {
      const s = musterSheet();
      saveBlob(await statementMusterXlsxBlob(s), statementMusterFileName(s));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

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
    setExpandedRows(new Set(shownRows.map((r) => r.id)));
  };

  const collapseAll = () => setExpandedRows(new Set());

  const columns = useMemo<Column<EmpRow>[]>(() => [
    {
      key: 'expand',
      label: '',
      icon: false,
      className: 'w-8',
      render: (r) => <Icon name={expandedRows.has(r.id) ? 'chevron-down' : 'chevron'} size={14} style={{ color: 'var(--primary)' }} />,
    },
    { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, render: (r) => <span className="font-medium">{empId(r)}</span> },
    { key: 'employeeName', label: 'Name', sortable: true },
    { key: 'department', label: 'Dept', sortable: true },
    { key: 'totalDays', label: 'Days', numeric: true, numericValue: (r) => r.totalDays },
    { key: 'presentDays', label: 'Present', numeric: true, numericValue: (r) => r.presentDays, render: (r) => <span className="text-green-600">{r.presentDays}</span> },
    { key: 'absentDays', label: 'Absent', numeric: true, numericValue: (r) => r.absentDays, render: (r) => <span className="text-red-500">{r.absentDays}</span> },
    { key: 'leaveDays', label: 'Leave', numeric: true, numericValue: (r) => r.leaveDays },
    { key: 'lopDays', label: 'LOP', numeric: true, numericValue: (r) => r.lopDays, render: (r) => <span className="text-red-500">{r.lopDays}</span> },
    { key: 'weeklyOffDays', label: 'W/Off', numeric: true, numericValue: (r) => r.weeklyOffDays },
    { key: 'holidayDays', label: 'Holiday', numeric: true, numericValue: (r) => r.holidayDays },
    // A week / day has no monthly summary: total the days shown instead.
    { key: 'otMin', label: 'OT Min', numeric: true, numericValue: (r) => otMinOf(r), render: (r) => otMinOf(r) },
    { key: 'lateMin', label: 'Late Min', numeric: true, numericValue: (r) => lateMinOf(r), render: (r) => lateMinOf(r) },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={r.summary?.status === 'FINALIZED' ? 'success' : r.summary?.status === 'FROZEN' ? 'danger' : 'warning'} dot>
          {r.summary?.status ?? '—'}
        </StatusBadge>
      ),
    },
  ], [expandedRows]);

  const renderDetail = (r: EmpRow) => (
    <>
    {/* Monthly summary */}
    {r.summary && (
      <div className="mb-3 grid grid-cols-4 gap-2 md:grid-cols-8 text-xs">
        <div><span style={{ color: 'var(--text-muted)' }}>WD:</span> <span className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.summary.totalWorkingDays}</span></div>
        <div><span style={{ color: 'var(--text-muted)' }}>PD:</span> <span className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.summary.payableDays}</span></div>
        <div><span style={{ color: 'var(--text-muted)' }}>LOP:</span> <span className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.summary.lopDays}</span></div>
        <div><span style={{ color: 'var(--text-muted)' }}>EL:</span> <span className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.summary.elDays}</span></div>
        <div><span style={{ color: 'var(--text-muted)' }}>CL:</span> <span className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.summary.clDays}</span></div>
        <div><span style={{ color: 'var(--text-muted)' }}>SL:</span> <span className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.summary.slDays}</span></div>
        <div><span style={{ color: 'var(--text-muted)' }}>CompOff:</span> <span className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.summary.compOffDays}</span></div>
        <div><span style={{ color: 'var(--text-muted)' }}>Holiday Worked:</span> <span className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.summary.holidayWorkedDays}</span></div>
      </div>
    )}
    {/* Daily detail */}
    <div className="overflow-x-auto">
      <table className="min-w-full text-xs">
        <thead>
          <tr style={{ borderBottom: '1px solid var(--border-main)' }}>
            <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Date</th>
            <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Day</th>
            <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Shift</th>
            <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Status</th>
            <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>In</th>
            <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Out</th>
            <th className="px-2 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Hrs</th>
            <th className="px-2 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Late</th>
            <th className="px-2 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Early</th>
            <th className="px-2 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>OT Calc</th>
            <th className="px-2 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>OT Appr</th>
            <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Approval</th>
            <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Settlement</th>
            <th className="px-2 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>LOM</th>
            <th className="px-2 py-2 text-center font-medium" style={{ color: 'var(--text-secondary)' }}>H/W</th>
            <th className="px-2 py-2 text-center font-medium" style={{ color: 'var(--text-secondary)' }}>WO/W</th>
          </tr>
        </thead>
        <tbody>
          {r.dailyBreakdown.map((d, i) => (
            <tr key={i} style={{ borderTop: '1px solid var(--border-main)' }}>
              <td className="px-2 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.date}</td>
              <td className="px-2 py-2" style={{ color: 'var(--text-muted)' }}>{d.dayOfWeek}</td>
              <td className="px-2 py-2" style={{ color: 'var(--text-primary)' }}>{d.shiftCode}</td>
              <td className="px-2 py-2"><span style={{ color: statusColor[d.status] ?? 'var(--text-primary)' }}>{d.status}</span></td>
              <td className="px-2 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.inTime}</td>
              <td className="px-2 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.outTime}</td>
              <td className="px-2 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.workingHours.toFixed(2)}</td>
              <td className="px-2 py-2 text-right tabular-nums" style={{ color: d.lateMinutes > 0 ? '#dc2626' : 'var(--text-muted)' }}>{d.lateMinutes}</td>
              <td className="px-2 py-2 text-right tabular-nums" style={{ color: d.earlyOutMinutes > 0 ? '#dc2626' : 'var(--text-muted)' }}>{d.earlyOutMinutes}</td>
              <td className="px-2 py-2 text-right tabular-nums" style={{ color: d.otMinutesCalculated > 0 ? '#166534' : 'var(--text-muted)' }}>{d.otMinutesCalculated}</td>
              <td className="px-2 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.otMinutesApproved ?? '—'}</td>
              <td className="px-2 py-2" style={{ color: 'var(--text-primary)' }}>{d.otApprovalStatus}</td>
              <td className="px-2 py-2" style={{ color: 'var(--text-primary)' }}>{d.otSettlementType}</td>
              <td className="px-2 py-2" style={{ color: d.lomApprovalStatus !== '—' && d.lomApprovalStatus !== 'not_applicable' ? '#b45309' : 'var(--text-muted)' }}>
                {d.lomApprovalStatus !== '—' ? `${d.lomApprovalStatus}${d.lomApprovedMinutes ? ` (${d.lomApprovedMinutes})` : ''}` : '—'}
              </td>
              <td className="px-2 py-2 text-center" style={{ color: d.isHolidayWorked ? '#7c3aed' : 'var(--text-muted)' }}>{d.isHolidayWorked ? <Icon name="check" size={14} /> : '—'}</td>
              <td className="px-2 py-2 text-center" style={{ color: d.isWeeklyOffWorked ? '#2563eb' : 'var(--text-muted)' }}>{d.isWeeklyOffWorked ? <Icon name="check" size={14} /> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );

  const listTitle = `Attendance Statement — ${periodText}`;
  const listFile = `attendance-statement-${periodTag}.xlsx`;
  const listCsv = `/api/reports/attendance/statement?${periodQs}&format=csv`;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Attendance Reports"
        title="Attendance Statement"
        description="Per-employee daily attendance for a month, week or day. Muster shows the dates across the top with status, in/out times, hours, late, early-out and OT for each day; List shows one row per employee with the day-by-day detail and approval status."
        actions={
          <>
            <PeriodFilter value={period} onChange={setPeriod} />
            {view === 'muster' ? (
              <>
                <PreviewButton size="md" disabled={loading || !musterRows.length} source={() => statementMusterXlsxBlob(musterSheet())} title={listTitle} fileName={statementMusterFileName(musterSheet())} />
                <Button data-tour-auto="export" variant="primary" size="md" loading={exporting} disabled={loading || !musterRows.length} onClick={() => void exportMuster()} leftIcon={<Icon name="export" size={14} />}>
                  Export Excel
                </Button>
              </>
            ) : (
              <>
                <PreviewButton size="md" source={xlsxPreviewSource(listCsv, { title: listTitle, fileName: listFile, filters: tableFilters.active, match: exportMatch(data?.rows ?? [], tableFilters.filtered), arrange: arrangeCsv })} title={listTitle} fileName={listFile} />
                <ExportExcelButton source={listCsv} title={listTitle} fileName={listFile} variant="primary" size="md" filters={tableFilters.active} match={exportMatch(data?.rows ?? [], tableFilters.filtered)} arrange={arrangeCsv} />
              </>
            )}
          </>
        }
      />

      {loading ? <div className="flex justify-center p-8"><Spinner /></div> : data ? (
        <SectionCard
          title="Statement"
          count={view === 'muster' ? musterRows.length : shownRows.length}
          flush
          actions={
            <>
              <div
                role="radiogroup"
                aria-label="View"
                className="inline-flex items-center rounded-full border p-0.5"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-main)' }}
              >
                {VIEWS.map((v) => {
                  const active = view === v.key;
                  return (
                    <button
                      key={v.key}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setView(v.key)}
                      className={`inline-flex h-7 items-center whitespace-nowrap rounded-full px-3 text-[11px] font-medium transition-colors ${
                        active
                          ? 'bg-[var(--primary)] text-white shadow-sm'
                          : 'cursor-pointer text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {v.label}
                    </button>
                  );
                })}
              </div>
              {view === 'list' && (
                <>
                  <Button variant="secondary" size="xs" onClick={expandAll}>Expand All</Button>
                  <Button variant="secondary" size="xs" onClick={collapseAll}>Collapse All</Button>
                </>
              )}
            </>
          }
        >
          {view === 'muster' ? (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5" style={{ borderColor: 'var(--border-main)' }}>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder={`Search name or ${EMP_ID_LABEL}`}
                  aria-label="Search employees"
                  className="h-9 w-56 rounded-lg border px-3 text-sm focus:outline-none"
                  style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
                />
                {tableFilters.controls}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
                <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Lines shown</span>
                {OPTIONAL_LINES.map((l) => (
                  <Checkbox key={l.key} label={l.label} checked={lines.includes(l.key)} onChange={(on) => toggleLine(l.key, on)} />
                ))}
                <span className="ml-auto"><StatementLegend codes={STATEMENT_LEGEND} /></span>
              </div>
              {!musterRows.length ? (
                <EmptyState
                  title={data.rows.length === 0 ? 'No attendance records for this period' : 'No employees match these filters'}
                  description={data.rows.length === 0 ? 'Pick another period, or sync attendance first.' : 'Clear the search or filters to see everyone.'}
                />
              ) : (
                <>
                  <StatementMuster rows={pageRows} dates={dates} lines={lines} />
                  <div className="px-3 pb-3">
                    <TablePager page={musterPage} pageSize={MUSTER_PAGE} total={musterRows.length} onPageChange={setPage} idPrefix="statement-muster" />
                  </div>
                </>
              )}
            </>
          ) : (
            <DataTable
              columns={columns}
              data={shownRows}
              rowKey={(r) => r.id}
              filters={tableFilters.controls}
              clientPaging
              zebra
              onRowClick={(r) => toggleRow(r.id)}
              renderExpandedRow={(r) => (expandedRows.has(r.id) ? <div className="px-3 py-2">{renderDetail(r)}</div> : null)}
              emptyMessage={data.rows.length === 0 ? 'No attendance records for this period.' : 'No employees match the selected filters.'}
            />
          )}
        </SectionCard>
      ) : null}
    </div>
  );
}
