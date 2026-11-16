/**
 * Attendance Statement Report — per-employee daily attendance detail
 * for a selected month. Shows date, shift, in/out times, working hours,
 * late/early-out minutes, OT minutes (calc + approved), approval status,
 * settlement type, LOM status, day-type flags, and attendance status.
 * Monthly summary header per employee.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { PeriodFilter, Button, DataTable, PageHeader, PreviewButton, SectionCard, Spinner, StatusBadge, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { exportMatch } from '@/lib/reportXlsx';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import Icon from '@/components/layout/NavIcons';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { useReportPeriod } from '@/hooks/useReportPeriod';

interface DailyRow {
  id: number;
  date: string;
  dayOfWeek: string;
  shiftCode: string;
  shiftName: string;
  shiftTime: string;
  status: string;
  inTime: string;
  outTime: string;
  workingMinutes: number;
  workingHours: number;
  lateMinutes: number;
  earlyOutMinutes: number;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
  otApprovalStatus: string;
  otSettlementType: string;
  lomApprovalStatus: string;
  lomApprovedMinutes: number | null;
  isHolidayWorked: boolean;
  isWeeklyOffWorked: boolean;
  source: string;
  remarks: string | null;
}

interface EmpRow {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  employeeName: string;
  department: string;
  designation: string;
  summary: {
    totalWorkingDays: number;
    payableDays: number;
    presentDays: number;
    absentDays: number;
    leaveDays: number;
    lopDays: number;
    otMinutesTotal: number;
    lateMinutesTotal: number;
    earlyOutMinutesTotal: number;
    holidayWorkedDays: number;
    permissionHours: number;
    permissionExcessHours: number;
    elDays: number;
    clDays: number;
    slDays: number;
    mlDays: number;
    plDays: number;
    compOffDays: number;
    otherLeaveDays: number;
    status: string;
  } | null;
  dailyBreakdown: DailyRow[];
  totalDays: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  weeklyOffDays: number;
  holidayDays: number;
  leaveDays: number;
  onDutyDays: number;
  lopDays: number;
  missingPunchDays: number;
  permissionDays: number;
}

interface ReportData {
  period: { year: number; month: number };
  employees: number;
  rows: EmpRow[];
}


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

type RowWithDays = { summary: { otMinutesTotal: number; lateMinutesTotal: number } | null; dailyBreakdown: Array<{ otMinutesCalculated: number; lateMinutes: number }> };
const otMinOf = (r: RowWithDays) => r.summary?.otMinutesTotal ?? r.dailyBreakdown.reduce((a, d) => a + (d.otMinutesCalculated ?? 0), 0);
const lateMinOf = (r: RowWithDays) => r.summary?.lateMinutesTotal ?? r.dailyBreakdown.reduce((a, d) => a + (d.lateMinutes ?? 0), 0);

export default function AttendanceStatementReportPage() {
  const { period, setPeriod, query: periodQs, label: periodText, fileTag: periodTag } = useReportPeriod();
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

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Attendance Reports"
        title="Attendance Statement"
        description="Per-employee daily attendance for a month, week or day — shift, in/out times, late and early-out minutes, OT and approval status, with the monthly summary per employee when a month is picked."
        actions={
          <>
            <PeriodFilter value={period} onChange={setPeriod} />
            <PreviewButton size="md" source={xlsxPreviewSource(`/api/reports/attendance/statement?${periodQs}&format=csv`, { title: `Attendance Statement — ${periodText}`, fileName: `attendance-statement-${periodTag}.xlsx` , filters: tableFilters.active, match: exportMatch(data?.rows ?? [], tableFilters.filtered), arrange: arrangeCsv })} title={`Attendance Statement — ${periodText}`} fileName={`attendance-statement-${periodTag}.xlsx`} />
            <ExportExcelButton source={`/api/reports/attendance/statement?${periodQs}&format=csv`} title={`Attendance Statement — ${periodText}`} fileName={`attendance-statement-${periodTag}.xlsx`} variant="primary" size="md" filters={tableFilters.active} match={exportMatch(data?.rows ?? [], tableFilters.filtered)} arrange={arrangeCsv} />
          </>
        }
      />

      {loading ? <div className="flex justify-center p-8"><Spinner /></div> : data ? (
        <SectionCard
          title="Statement"
          count={shownRows.length}
          flush
          actions={
            <>
              <Button variant="secondary" size="xs" onClick={expandAll}>Expand All</Button>
              <Button variant="secondary" size="xs" onClick={collapseAll}>Collapse All</Button>
            </>
          }
        >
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
        </SectionCard>
      ) : null}
    </div>
  );
}
