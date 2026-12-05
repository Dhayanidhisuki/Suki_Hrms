/**
 * Professional Tax Report — consolidated half-yearly summary, employee-wise
 * detail, and slab table (BRD: KUN_HRMS___PT_BRD_.txt). Read-only over
 * PayrollLine data already computed by Payroll Phase 1 — no new PT
 * calculation here. On-screen + browser-native print, no PDF pipeline.
 */

'use client';

import { Fragment, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { PeriodBadge, Alert, Button, DataTable, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard, Spinner, useToast, type Column } from '@/components/ui';
import { ReportChartCard, ReportLineChart } from '@/components/ui/ReportCharts';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';

interface EmployeeOption {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
}
interface UnitOption {
  id: number;
  name: string;
}
interface MonthlyRow {
  sNo: number;
  year: number;
  month: number;
  monthLabel: string;
  totalEmployees: number;
  taxableEmployees: number;
  grossSalary: number;
  ptAmount: number;
  cumulativePT: number;
}
interface SlabRow {
  id: number;
  minSalary: number;
  maxSalary: number | null;
  monthlyPT: number;
  halfYearlyPT: number;
}
interface EmployeeMonth {
  year: number;
  month: number;
  monthLabel: string;
  grossEarnings: number;
  professionalTax: number;
}
interface EmployeeRow {
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  name: string;
  unit: string | null;
  months: EmployeeMonth[];
  totalGross: number;
  totalPT: number;
}
interface ReportData {
  financialYear: number;
  halfType: string;
  half: number;
  months: { year: number; month: number; label: string }[];
  summary: { totalEmployees: number; taxableEmployees: number; totalGrossSalary: number; totalPT: number };
  monthly: MonthlyRow[];
  slabs: SlabRow[];
  employees: EmployeeRow[];
}

const now = new Date();
const defaultFY = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;

export default function ProfessionalTaxReportPage() {
  const [financialYear, setFinancialYear] = useState(defaultFY);
  const [halfType, setHalfType] = useState<'FINANCIAL' | 'NON_FINANCIAL'>('FINANCIAL');
  const [half, setHalf] = useState<1 | 2>(1);
  const [unitId, setUnitId] = usePersistedState<number | ''>('unitId', '');
  const [employeeId, setEmployeeId] = usePersistedState<number | ''>('employeeId', '');
  const [status, setStatus] = usePersistedState('status', 'active');
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    fetch('/api/employees?limit=5000&view=options')
      .then((r) => r.json())
      .then((json: { data: EmployeeOption[] }) => setEmployees(json.data ?? []))
      .catch(() => {});
    fetch('/api/masters/units?limit=100')
      .then((r) => r.json())
      .then((json: { data: UnitOption[] }) => setUnits(json.data ?? []))
      .catch(() => {});
  }, []);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ financialYear: String(financialYear), halfType, half: String(half), status });
      if (unitId) params.set('unitId', String(unitId));
      if (employeeId) params.set('employeeId', String(employeeId));
      const res = await fetch(`/api/reports/professional-tax?${params}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to fetch report');
      if (seq !== fetchSeqRef.current) return;
      setData(json);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [financialYear, halfType, half, unitId, employeeId, status, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const ptTrendChartData = useMemo(
    () => (data?.monthly ?? []).map((m) => ({ label: m.monthLabel, value: m.ptAmount })),
    [data]
  );

  // Employee-wise table (section C) only: org dimensions come from the employee
  // directory. Unit / employee / status above still refetch the whole report.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<EmployeeRow>[]>(() => {
    if (directory.byId.size === 0) return [];
    const org = (r: EmployeeRow) => directory.byId.get(r.employeeId);
    return [
      { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
      { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
      { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
    ];
  }, [directory]);
  const tableFilters = useTableFilters(data?.employees ?? [], filterDefs);
  const shownEmployees = tableFilters.filtered;

  const monthlyColumns: Column<MonthlyRow>[] = [
    { key: 'sNo', label: 'S.No' },
    { key: 'monthLabel', label: 'Month' },
    { key: 'totalEmployees', label: 'Total Employees' },
    { key: 'taxableEmployees', label: 'Taxable Employees' },
    { key: 'grossSalary', label: 'Gross Salary' },
    { key: 'ptAmount', label: 'PT Amount' },
    { key: 'cumulativePT', label: 'Cumulative PT', className: 'font-medium' },
  ];

  const slabColumns: Column<SlabRow>[] = [
    { key: 'minSalary', label: 'Salary From' },
    { key: 'maxSalary', label: 'Salary To', render: (r) => (r.maxSalary === null ? 'Above' : String(r.maxSalary)) },
    { key: 'monthlyPT', label: 'Monthly PT' },
    { key: 'halfYearlyPT', label: 'Half-Yearly PT' },
  ];

  return (
    <div className="space-y-4">
      <div className="print:hidden">
        <PageHeader
          eyebrow="Statutory Reports"
          title="Professional Tax Report"
          description="Half-yearly PT summary, employee-wise detail and the slab table — read-only over payroll data already computed in Payroll Phase 1."
          actions={<><PeriodBadge kind="half" /><Button variant="primary" onClick={() => window.print()}>Print</Button></>}
        />
      </div>

      <SectionCard title="Filters" className="print:hidden">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Financial Year</label>
            <div className="w-28">
              <input
                type="number" step="any"
                value={financialYear}
                onChange={(e) => setFinancialYear(Number(e.target.value))}
                className="form-control"
              />
            </div>
          </div>
          <div className="flex w-64 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Half Type</label>
            <SearchableSelect
              value={halfType}
              options={[
                { value: 'FINANCIAL', label: 'Financial (Apr-Sep / Oct-Mar)' },
                { value: 'NON_FINANCIAL', label: 'Non-Financial (Mar-Aug / Sep-Feb)' },
              ]}
              onChange={(v) => { if (v !== '') setHalfType(v as typeof halfType); }}
            />
          </div>
          <div className="flex w-36 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Period</label>
            <SearchableSelect
              value={half}
              options={[
                { value: 1, label: 'I Half' },
                { value: 2, label: 'II Half' },
              ]}
              onChange={(v) => { if (v !== '') setHalf(Number(v) as 1 | 2); }}
            />
          </div>
          <div className="flex w-48 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Unit</label>
            <SearchableSelect
              value={unitId}
              options={units.map((u) => ({ label: u.name, value: u.id }))}
              onChange={(v) => setUnitId(v === '' ? '' : Number(v))}
              placeholder="All Units"
            />
          </div>
          <div className="flex w-56 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Employee</label>
            <SearchableSelect
              value={employeeId}
              options={employees.map((e) => ({ label: `${empId(e)} — ${e.firstName} ${e.lastName}`, value: e.id }))}
              onChange={(v) => setEmployeeId(v === '' ? '' : Number(v))}
              placeholder="All Employees"
            />
          </div>
          <div className="flex w-36 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Status</label>
            <SearchableSelect
              value={status}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'all', label: 'All' },
              ]}
              onChange={(v) => { if (v !== '') setStatus(String(v)); }}
            />
          </div>
        </div>
      {(unitId !== '' || employeeId !== '' || status !== 'active') && (
      <div className="flex items-end">
        <ResetFiltersButton count={[(unitId !== ''), (employeeId !== ''), (status !== 'active')].filter(Boolean).length} onClick={() => { setUnitId(''); setEmployeeId(''); setStatus('active'); }} />
      </div>
      )}
      </SectionCard>

      {loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : !data ? (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No data.</p>
      ) : (
        <>
          <KPIGrid columns={4}>
            <KPICard label="Total Employees" value={data.summary.totalEmployees} tone="info" />
            <KPICard label="Taxable Employees" value={data.summary.taxableEmployees} tone="accent" />
            <KPICard label="Total Gross Salary" value={`₹${data.summary.totalGrossSalary}`} tone="info" />
            <KPICard label="Total Professional Tax" value={`₹${data.summary.totalPT}`} tone="accent" />
          </KPIGrid>

          <ReportChartCard title="PT Liability Trend" subtitle="Half-year, month by month">
            <ReportLineChart data={ptTrendChartData} xKey="label" yKey="value" seriesName="PT Amount" />
          </ReportChartCard>

          <SectionCard title="A. Half-Yearly Professional Tax Summary" flush>
            <DataTable variant="card" columns={monthlyColumns} data={data.monthly.map((r) => ({ ...r, id: r.sNo }))} emptyMessage="No data." />
          </SectionCard>

          <SectionCard title="B. Professional Tax Slab Details" flush>
            <DataTable variant="card" columns={slabColumns} data={data.slabs.map((r) => ({ ...r, id: r.id }))} emptyMessage="No slabs configured." />
          </SectionCard>

          <SectionCard title="C. Employee-wise Professional Tax Details" count={shownEmployees.length} flush>
            {filterDefs.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 print:hidden" style={{ borderColor: 'var(--border-main)' }}>
                {tableFilters.controls}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th rowSpan={2} className="px-3 py-2 text-left align-bottom" style={{ color: 'var(--text-secondary)' }}>{EMP_ID_LABEL}</th>
                    <th rowSpan={2} className="px-3 py-2 text-left align-bottom" style={{ color: 'var(--text-secondary)' }}>Name</th>
                    {data.months.map((m) => (
                      <th key={`${m.year}-${m.month}`} colSpan={2} className="px-3 py-2 text-center" style={{ color: 'var(--text-secondary)' }}>
                        {m.label}
                      </th>
                    ))}
                    <th rowSpan={2} className="px-3 py-2 text-right align-bottom" style={{ color: 'var(--text-secondary)' }}>Total Gross</th>
                    <th rowSpan={2} className="px-3 py-2 text-right align-bottom" style={{ color: 'var(--text-secondary)' }}>Total PT</th>
                  </tr>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    {data.months.map((m) => (
                      <Fragment key={`${m.year}-${m.month}`}>
                        <th className="px-2 py-1 text-right text-xs" style={{ color: 'var(--text-secondary)' }}>Gross</th>
                        <th className="px-2 py-1 text-right text-xs" style={{ color: 'var(--text-secondary)' }}>PT</th>
                      </Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shownEmployees.length === 0 ? (
                    <tr>
                      <td colSpan={4 + data.months.length * 2} className="px-3 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                        {data.employees.length === 0 ? 'No employees found.' : 'No employees match the selected filters.'}
                      </td>
                    </tr>
                  ) : (
                    shownEmployees.map((e) => (
                      <tr key={e.employeeId} style={{ borderTop: '1px solid var(--border-main)' }}>
                        <td className="px-3 py-1.5" style={{ color: 'var(--text-primary)' }}>{empId(e)}</td>
                        <td className="px-3 py-1.5" style={{ color: 'var(--text-primary)' }}>{e.name}</td>
                        {e.months.map((m) => (
                          <Fragment key={`${m.year}-${m.month}`}>
                            <td className="px-2 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{m.grossEarnings}</td>
                            <td className="px-2 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{m.professionalTax}</td>
                          </Fragment>
                        ))}
                        <td className="px-3 py-1.5 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{e.totalGross}</td>
                        <td className="px-3 py-1.5 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{e.totalPT}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}
    </div>
  );
}
