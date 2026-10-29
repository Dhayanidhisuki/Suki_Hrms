/**
 * Reports > Payroll > Performance Incentive Report — the only place the
 * computed Performance Incentive amount is shown (CTC-only "Performance
 * Incentive" component from Employee Master × the total % from Workforce >
 * Benefits > Performance Incentive, attendance- and ESI-adjusted). Column
 * set mirrors the company's existing "PMS Incentives Register" export
 * one-for-one — see src/lib/performanceIncentiveReport.ts. Two views:
 * Employee-wise (pick one employee) and Overall (every employee for the
 * period, with a total row, selectable rows). Download as Excel or PDF —
 * for a bulk selection, just the selected employees, or everyone shown.
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Alert, Button, Checkbox, PageHeader, SearchableSelect, SectionCard, Spinner, useToast,
} from '@/components/ui';
import { ReportChartCard } from '@/components/ui/ReportCharts';
import { ReportRankedList } from '@/components/ui/ReportRanked';
import { downloadUrl } from '@/lib/downloadUrl';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { usePersistedState } from '@/hooks/usePersistedState';

interface Row {
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  monthYearLabel: string;
  department: string | null;
  designation: string | null;
  dateOfJoining: string | null;
  category: string | null;
  ctcAmount: number;
  daysInMonth: number;
  lopDays: number;
  presentDays: number;
  pmsIncEarning: number;
  percent: number | null;
  pmsIncent: number;
  esiEligible: boolean;
  esiEmployeeDeduction: number;
  esiEmployerContribution: number;
  finalAmount: number;
  bankAccountNo: string | null;
  bankIfsc: string | null;
  bankName: string | null;
  remarks: string;
}

const MONTH_OPTIONS = [
  { value: 1, label: 'January' }, { value: 2, label: 'February' }, { value: 3, label: 'March' },
  { value: 4, label: 'April' }, { value: 5, label: 'May' }, { value: 6, label: 'June' },
  { value: 7, label: 'July' }, { value: 8, label: 'August' }, { value: 9, label: 'September' },
  { value: 10, label: 'October' }, { value: 11, label: 'November' }, { value: 12, label: 'December' },
];

const EXCEL_COLUMNS: { key: keyof Row; label: string }[] = [
  { key: 'employeeCode', label: 'Emp ID' },
  { key: 'employeeName', label: 'Employee Name' },
  { key: 'monthYearLabel', label: 'Month/ Year' },
  { key: 'department', label: 'Department' },
  { key: 'designation', label: 'Designation' },
  { key: 'dateOfJoining', label: 'Date of Joining' },
  { key: 'category', label: 'CATEGORY' },
  { key: 'ctcAmount', label: 'PMS INC FI' },
  { key: 'daysInMonth', label: 'Sal Cal Days' },
  { key: 'lopDays', label: 'LOP AVAILED' },
  { key: 'presentDays', label: 'Pay Days' },
  { key: 'pmsIncEarning', label: 'PMS Inc Earning' },
  { key: 'percent', label: 'PMS %' },
  { key: 'pmsIncent', label: 'PMS Incent' },
  { key: 'esiEmployeeDeduction', label: 'PMS EMPESI(0.75%)' },
  { key: 'esiEmployerContribution', label: 'PMS EMPloyer(3.25%)' },
  { key: 'finalAmount', label: 'PMS NET' },
  { key: 'bankAccountNo', label: 'Bank A/c No' },
  { key: 'bankIfsc', label: 'Bank IFSC' },
  { key: 'bankName', label: 'Bank Name' },
  { key: 'remarks', label: 'Remarks' },
];

export default function PerformanceIncentiveReportPage() {
  const now = new Date();
  const [year, setYear] = usePersistedState('year', now.getFullYear());
  const [month, setMonth] = usePersistedState('month', now.getMonth() + 1);
  const [view, setView] = useState<'overall' | 'employee'>('overall');
  const [employeeId, setEmployeeId] = usePersistedState<number | ''>('employeeId', '');
  const [rows, setRows] = useState<Row[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const yearOptions = (() => {
    const y = now.getFullYear();
    return [y - 2, y - 1, y, y + 1];
  })();

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const loadData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ year: String(year), month: String(month) });
      const res = await fetch(`/api/reports/payroll/performance-incentive?${qs.toString()}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to load');
      if (seq !== fetchSeqRef.current) return;
      setRows(json?.data ?? []);
      setSelectedIds(new Set());
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Failed to load';
      setError(message);
      toast.error(message);
      setRows([]);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const viewRows = useMemo(
    () => (view === 'employee' && employeeId !== '' ? rows.filter((r) => r.employeeId === employeeId) : rows),
    [view, employeeId, rows]
  );

  // Dropdowns slice the Overall register. Department / designation / category /
  // bank come from the row; employee type from the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Row>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    ...(directory.byId.size > 0
      ? ([{ key: 'employeeType', label: 'Employee Types', get: (r) => directory.byId.get(r.employeeId)?.employeeType }] as FilterDef<Row>[])
      : []),
    { key: 'category', label: 'Categories', get: (r) => r.category },
    { key: 'bank', label: 'Banks', get: (r) => r.bankName },
  ], [directory]);
  const tableFilters = useTableFilters(viewRows, filterDefs, { enabled: view === 'overall' });
  const displayRows = tableFilters.filtered;
  const visibleSelectedCount = useMemo(() => displayRows.filter((r) => selectedIds.has(r.employeeId)).length, [displayRows, selectedIds]);

  const total = displayRows.reduce((sum, r) => sum + r.finalAmount, 0);

  const byDepartmentChartData = useMemo(() => {
    const totals = new Map<string, number>();
    for (const r of displayRows) {
      const dept = r.department ?? 'Unknown';
      totals.set(dept, (totals.get(dept) ?? 0) + r.finalAmount);
    }
    return Array.from(totals.entries()).map(([name, amount]) => ({ name, amount }));
  }, [displayRows]);

  // Rows to actually export: the selection if any rows are checked,
  // otherwise everything currently displayed (view-filtered).
  const exportRows = useMemo(
    () => {
      const picked = displayRows.filter((r) => selectedIds.has(r.employeeId));
      return picked.length > 0 ? picked : displayRows;
    },
    [selectedIds, displayRows]
  );

  // Select-all acts on the rows currently shown (a dropdown may hide some).
  const toggleAll = () => {
    setSelectedIds((prev) => {
      const allShown = displayRows.length > 0 && displayRows.every((r) => prev.has(r.employeeId));
      const next = new Set(prev);
      for (const r of displayRows) {
        if (allShown) next.delete(r.employeeId);
        else next.add(r.employeeId);
      }
      return next;
    });
  };
  const toggleOne = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const downloadPdf = () => {
    const qs = new URLSearchParams({ year: String(year), month: String(month), format: 'pdf' });
    if (view === 'employee' && employeeId !== '') qs.set('employeeId', String(employeeId));
    else if (visibleSelectedCount > 0) qs.set('employeeIds', exportRows.map((r) => r.employeeId).join(','));
    downloadUrl(`/api/reports/payroll/performance-incentive?${qs.toString()}`);
  };

  const downloadExcel = () => {
    const data = exportRows.map((r) => {
      const out: Record<string, string | number> = {};
      for (const col of EXCEL_COLUMNS) {
        const v = r[col.key] as string | number | null;
        out[col.label] = v === null ? '' : v;
      }
      return out;
    });
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Performance Incentive');
    const scopeTag = view === 'employee' && employeeId !== '' ? `-emp${employeeId}` : visibleSelectedCount > 0 ? '-selected' : '';
    XLSX.writeFile(wb, `performance-incentive-${year}-${String(month).padStart(2, '0')}${scopeTag}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Performance Incentive Report"
        description="Computed PMS incentive per employee for the period — attendance- and ESI-adjusted, matching the PMS Incentives Register export."
        actions={
          <>
            {visibleSelectedCount > 0 && (
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{visibleSelectedCount} selected</span>
            )}
            <Button variant="primary" size="sm" onClick={downloadExcel} disabled={exportRows.length === 0}>
              Download Excel
            </Button>
            <Button variant="secondary" size="sm" onClick={downloadPdf} disabled={exportRows.length === 0}>
              Download PDF
            </Button>
          </>
        }
      />

      <SectionCard title="Filters">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Year</label>
            <SearchableSelect
              value={year}
              options={yearOptions.map((y) => ({ value: y, label: String(y) }))}
              onChange={(v) => { if (v !== '') setYear(Number(v)); }}
              placeholder="Year"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Month</label>
            <SearchableSelect
              value={month}
              options={MONTH_OPTIONS}
              onChange={(v) => { if (v !== '') setMonth(Number(v)); }}
              placeholder="Month"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>View</label>
            <SearchableSelect
              value={view}
              options={[
                { value: 'overall', label: 'Overall' },
                { value: 'employee', label: 'Employee-wise' },
              ]}
              onChange={(v) => { if (v !== '') setView(v as 'overall' | 'employee'); }}
              placeholder="View"
            />
          </div>
          {view === 'employee' && (
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Employee</label>
              <SearchableSelect
                value={employeeId}
                options={rows.map((r) => ({ value: r.employeeId, label: `${r.employeeCode} — ${r.employeeName}` }))}
                onChange={(v) => setEmployeeId(v === '' ? '' : Number(v))}
                placeholder="Select employee…"
              />
            </div>
          )}
        </div>
      </SectionCard>

      {!loading && byDepartmentChartData.length > 0 && (
        <ReportChartCard title="PMS Net Incentive by Department">
          <ReportRankedList data={byDepartmentChartData} labelKey="name" valueKey="amount" />
        </ReportChartCard>
      )}

      <SectionCard title="Register" count={loading ? undefined : displayRows.length} flush>
        {view === 'overall' && (
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
            {tableFilters.controls}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="text-sm" style={{ minWidth: '2260px' }}>
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                {view === 'overall' && (
                  <th className="px-3 py-2 text-left">
                    <Checkbox
                      checked={displayRows.length > 0 && visibleSelectedCount === displayRows.length}
                      onChange={toggleAll}
                      aria-label="Select all"
                    />
                  </th>
                )}
                <Th>Sl No</Th>
                <Th>Emp ID</Th>
                <Th>Employee Name</Th>
                <Th>Month/Yr</Th>
                <Th>Department</Th>
                <Th>Designation</Th>
                <Th>DOJ</Th>
                <Th>Category</Th>
                <ThRight>PMS INC FI</ThRight>
                <ThRight>Sal Cal Days</ThRight>
                <ThRight>LOP Availed</ThRight>
                <ThRight>Pay Days</ThRight>
                <ThRight>PMS Inc Earning</ThRight>
                <ThRight>PMS %</ThRight>
                <ThRight>PMS Incent</ThRight>
                <Th>ESI</Th>
                <ThRight>PMS EMPESI(0.75%)</ThRight>
                <ThRight>PMS EMPloyer(3.25%)</ThRight>
                <ThRight>PMS NET</ThRight>
                <Th>Bank A/c No</Th>
                <Th>Bank IFSC</Th>
                <Th>Bank Name</Th>
                <Th>Remarks</Th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={24} className="px-3 py-8"><div className="flex justify-center"><Spinner /></div></td></tr>
              ) : error ? (
                <tr>
                  <td colSpan={24} className="px-3 py-8">
                    <Alert tone="danger">{error}</Alert>
                  </td>
                </tr>
              ) : displayRows.length === 0 ? (
                <tr><td colSpan={24} className="px-3 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                  {view === 'employee' && employeeId === '' ? 'Select an employee.' : 'No data for this period.'}
                </td></tr>
              ) : (
                displayRows.map((r, idx) => (
                  <tr key={r.employeeId} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: idx % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                    {view === 'overall' && (
                      <td className="px-3 py-1.5">
                        <Checkbox
                          checked={selectedIds.has(r.employeeId)}
                          onChange={() => toggleOne(r.employeeId)}
                          aria-label={`Select ${r.employeeCode}`}
                        />
                      </td>
                    )}
                    <Td>{idx + 1}</Td>
                    <Td>{r.employeeCode}</Td>
                    <Td>{r.employeeName}</Td>
                    <Td>{r.monthYearLabel}</Td>
                    <Td>{r.department ?? ''}</Td>
                    <Td>{r.designation ?? ''}</Td>
                    <Td>{r.dateOfJoining ?? ''}</Td>
                    <Td>{r.category ?? ''}</Td>
                    <TdRight>{r.ctcAmount.toFixed(2)}</TdRight>
                    <TdRight>{r.daysInMonth.toFixed(2)}</TdRight>
                    <TdRight>{r.lopDays.toFixed(2)}</TdRight>
                    <TdRight>{r.presentDays.toFixed(2)}</TdRight>
                    <TdRight>{r.pmsIncEarning.toFixed(2)}</TdRight>
                    <TdRight>{r.percent === null ? '—' : r.percent.toFixed(2)}</TdRight>
                    <TdRight>{r.pmsIncent.toFixed(2)}</TdRight>
                    <Td>{r.esiEligible ? 'Yes' : 'No'}</Td>
                    <TdRight>{r.esiEligible ? r.esiEmployeeDeduction.toFixed(2) : '0.00'}</TdRight>
                    <TdRight>{r.esiEligible ? r.esiEmployerContribution.toFixed(2) : '0.00'}</TdRight>
                    <TdRight><span className="font-medium">{r.finalAmount.toFixed(2)}</span></TdRight>
                    <Td>{r.bankAccountNo ?? ''}</Td>
                    <Td>{r.bankIfsc ?? ''}</Td>
                    <Td>{r.bankName ?? ''}</Td>
                    <Td>{r.remarks}</Td>
                  </tr>
                ))
              )}
            </tbody>
            {displayRows.length > 0 && (
              <tfoot>
                <tr style={{ borderTop: '2px solid var(--border-main)', backgroundColor: 'var(--bg-hover)' }}>
                  <td colSpan={view === 'overall' ? 19 : 18} className="px-3 py-2 text-right font-semibold" style={{ color: 'var(--text-primary)' }}>Total ({displayRows.length} employee{displayRows.length === 1 ? '' : 's'})</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{total.toFixed(2)}</td>
                  <td colSpan={4}></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </SectionCard>
    </div>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return <th className="whitespace-nowrap px-3 py-2 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>{children}</th>;
}
function ThRight({ children }: { children: React.ReactNode }) {
  return <th className="whitespace-nowrap px-3 py-2 text-right text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>{children}</th>;
}
function Td({ children }: { children: React.ReactNode }) {
  return <td className="whitespace-nowrap px-3 py-1.5" style={{ color: 'var(--text-primary)' }}>{children}</td>;
}
function TdRight({ children }: { children: React.ReactNode }) {
  return <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{children}</td>;
}
