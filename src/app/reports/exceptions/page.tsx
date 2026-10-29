/**
 * Exception Report — employees on HOLD, with negative net, zero gross,
 * or other payroll validation issues.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Button, EmptyState, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard, StatusBadge, useToast } from '@/components/ui';
import { ReportChartCard, ReportDonutChart } from '@/components/ui/ReportCharts';
import { ReportRankedList } from '@/components/ui/ReportRanked';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

interface ReportData {
  period: { year: number; month: number };
  runStatus: string;
  totalLines: number;
  totalExceptions: number;
  errorCount: number;
  warningCount: number;
  exceptions: Array<{
    employeeCode: string; oldEmployeeCode?: string | null; name: string; exceptionType: string; details: string; severity: string;
  }>;
}

type ExceptionRow = ReportData['exceptions'][number];

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

export default function ExceptionReportPage() {
  const [year, setYear] = usePersistedState('year', new Date().getFullYear());
  const [month, setMonth] = usePersistedState('month', new Date().getMonth() + 1);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/exceptions?year=${year}&month=${month}`);
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error ?? 'Failed'); }
      setData(await res.json());
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Error'); }
    finally { setLoading(false); }
  }, [year, month, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);
  const handleExport = () => { downloadUrl(`/api/reports/exceptions?year=${year}&month=${month}&format=csv`); };

  // Exception type / severity from the row; org dimensions from the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<ExceptionRow>[]>(() => {
    const org = (r: ExceptionRow) => directory.byCode.get(r.employeeCode);
    return [
      { key: 'type', label: 'Exception Types', get: (r) => r.exceptionType },
      { key: 'severity', label: 'Severities', get: (r) => r.severity },
      ...(directory.byCode.size > 0
        ? ([
            { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
            { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
          ] as FilterDef<ExceptionRow>[])
        : []),
    ];
  }, [directory]);
  const tableFilters = useTableFilters(data?.exceptions ?? [], filterDefs);

  const byTypeData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of data?.exceptions ?? []) counts.set(e.exceptionType, (counts.get(e.exceptionType) ?? 0) + 1);
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [data]);
  const severityData = useMemo(
    () => (data ? [{ name: 'Errors', value: data.errorCount }, { name: 'Warnings', value: data.warningCount }] : []),
    [data]
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Exception Report"
        description="Employees on HOLD, with negative net, zero gross, or other payroll validation issues."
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
            <div className="w-24">
              <input type="number" step="any" value={year} onChange={(e) => setYear(Number(e.target.value))} className="form-control" aria-label="Year" />
            </div>
            <Button variant="primary" size="sm" onClick={handleExport} leftIcon={<Icon name="export" size={14} />}>
              Export CSV
            </Button>
          </>
        }
      />
      {loading ? <div className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div> : data ? (
        <div className="space-y-4">
          <KPIGrid columns={4}>
            <KPICard label="Total Lines" value={data.totalLines} tone="info" />
            <KPICard label="Exceptions" value={data.totalExceptions} tone="accent" />
            <KPICard label="Errors" value={data.errorCount} tone="danger" />
            <KPICard label="Warnings" value={data.warningCount} tone="warning" />
          </KPIGrid>
          {data.exceptions.length > 0 && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ReportChartCard title="Exceptions by Type">
                <ReportRankedList data={byTypeData} labelKey="name" valueKey="count" unit="exception" />
              </ReportChartCard>
              <ReportChartCard title="Errors vs Warnings">
                <ReportDonutChart data={severityData} centerSubtext="total" />
              </ReportChartCard>
            </div>
          )}
          <SectionCard title="Exceptions" count={tableFilters.filtered.length} flush={data.exceptions.length > 0}>
            {data.exceptions.length > 0 ? (
              <>
              <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
                {tableFilters.controls}
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>{EMP_ID_LABEL}</th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Name</th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Type</th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Details</th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Severity</th>
                  </tr>
                </thead>
                <tbody>
                  {tableFilters.filtered.map((e, i) => (
                    <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                      <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{empId(e)}</td>
                      <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{e.name}</td>
                      <td className="px-4 py-2 font-medium" style={{ color: 'var(--text-primary)' }}>{e.exceptionType}</td>
                      <td className="px-4 py-2" style={{ color: 'var(--text-secondary)' }}>{e.details}</td>
                      <td className="px-4 py-2"><StatusBadge tone={e.severity === 'ERROR' ? 'danger' : 'warning'}>{e.severity}</StatusBadge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </>
            ) : (
              <EmptyState title="No exceptions found." compact />
            )}
          </SectionCard>
        </div>
      ) : null}
    </div>
  );
}
