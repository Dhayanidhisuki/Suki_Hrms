/**
 * Attendance Statement Report — per-employee daily attendance detail
 * for a selected month. Shows date, shift, in/out times, working hours,
 * late/early-out minutes, OT minutes (calc + approved), approval status,
 * settlement type, LOM status, day-type flags, and attendance status.
 * Monthly summary header per employee.
 */

'use client';

import { Fragment, useState, useEffect, useCallback, useMemo } from 'react';
import { Button, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, useToast } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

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

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1,
  label: new Date(2000, i, 1).toLocaleString('default', { month: 'long' }),
}));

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
  const [year, setYear] = usePersistedState('year', new Date().getFullYear());
  const [month, setMonth] = usePersistedState('month', new Date().getMonth() + 1);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/attendance/statement?year=${year}&month=${month}`);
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

  const handleExport = () => {
    downloadUrl(`/api/reports/attendance/statement?year=${year}&month=${month}&format=csv`);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Attendance Reports"
        title="Attendance Statement"
        description="Per-employee daily attendance for a month — shift, in/out times, late and early-out minutes, OT and approval status, with the monthly summary per employee."
        actions={
          <>
            <div className="w-44">
              <SearchableSelect
                value={month}
                options={MONTH_OPTIONS}
                onChange={(v) => { if (v !== '') setMonth(Number(v)); }}
              />
            </div>
            <div className="w-24">
              <input type="number" step="any" value={year} onChange={(e) => setYear(Number(e.target.value))} className="form-control" />
            </div>
            <Button variant="primary" onClick={handleExport}>Export CSV</Button>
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
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
            {tableFilters.controls}
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                  <th className="px-3 py-3 text-left font-medium text-xs" style={{ color: 'var(--text-secondary)' }}></th>
                  <th className="px-3 py-3 text-left font-medium text-xs" style={{ color: 'var(--text-secondary)' }}>{EMP_ID_LABEL}</th>
                  <th className="px-3 py-3 text-left font-medium text-xs" style={{ color: 'var(--text-secondary)' }}>Name</th>
                  <th className="px-3 py-3 text-left font-medium text-xs" style={{ color: 'var(--text-secondary)' }}>Dept</th>
                  <th className="px-3 py-3 text-center font-medium text-xs" style={{ color: 'var(--text-secondary)' }}>Days</th>
                  <th className="px-3 py-3 text-center font-medium text-xs" style={{ color: 'var(--text-secondary)' }}>Present</th>
                  <th className="px-3 py-3 text-center font-medium text-xs" style={{ color: 'var(--text-secondary)' }}>Absent</th>
                  <th className="px-3 py-3 text-center font-medium text-xs" style={{ color: 'var(--text-secondary)' }}>Leave</th>
                  <th className="px-3 py-3 text-center font-medium text-xs" style={{ color: 'var(--text-secondary)' }}>LOP</th>
                  <th className="px-3 py-3 text-center font-medium text-xs" style={{ color: 'var(--text-secondary)' }}>W/Off</th>
                  <th className="px-3 py-3 text-center font-medium text-xs" style={{ color: 'var(--text-secondary)' }}>Holiday</th>
                  <th className="px-3 py-3 text-center font-medium text-xs" style={{ color: 'var(--text-secondary)' }}>OT Min</th>
                  <th className="px-3 py-3 text-center font-medium text-xs" style={{ color: 'var(--text-secondary)' }}>Late Min</th>
                  <th className="px-3 py-3 text-center font-medium text-xs" style={{ color: 'var(--text-secondary)' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {shownRows.length === 0 ? (
                  <tr><td colSpan={14} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>{data.rows.length === 0 ? 'No attendance records for this period.' : 'No employees match the selected filters.'}</td></tr>
                ) : shownRows.map((r) => (
                  <Fragment key={r.id}>
                    <tr className="cursor-pointer transition-colors hover:bg-[var(--bg-hover)]" style={{ borderTop: '1px solid var(--border-main)' }} onClick={() => toggleRow(r.id)}>
                      <td className="px-3 py-3 text-center"><Icon name={expandedRows.has(r.id) ? 'chevron-down' : 'chevron'} size={14} style={{ color: 'var(--primary)' }} /></td>
                      <td className="px-3 py-3 font-medium" style={{ color: 'var(--text-primary)' }}>{empId(r)}</td>
                      <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{r.employeeName}</td>
                      <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{r.department}</td>
                      <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.totalDays}</td>
                      <td className="px-3 py-3 text-center tabular-nums text-green-600">{r.presentDays}</td>
                      <td className="px-3 py-3 text-center tabular-nums text-red-500">{r.absentDays}</td>
                      <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.leaveDays}</td>
                      <td className="px-3 py-3 text-center tabular-nums text-red-500">{r.lopDays}</td>
                      <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--text-muted)' }}>{r.weeklyOffDays}</td>
                      <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--text-muted)' }}>{r.holidayDays}</td>
                      <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.summary?.otMinutesTotal ?? 0}</td>
                      <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.summary?.lateMinutesTotal ?? 0}</td>
                      <td className="px-3 py-3 text-center">
                        <StatusBadge tone={r.summary?.status === 'FINALIZED' ? 'success' : r.summary?.status === 'FROZEN' ? 'danger' : 'warning'} dot>
                          {r.summary?.status ?? '—'}
                        </StatusBadge>
                      </td>
                    </tr>
                    {expandedRows.has(r.id) && (
                      <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
                        <td colSpan={14} className="px-6 py-3">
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
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      ) : null}
    </div>
  );
}
