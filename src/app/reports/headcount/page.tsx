/**
 * Headcount Report — employee count by department, employee type,
 * designation, and gender.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Button, KPICard, KPIGrid, PageHeader, SectionCard, useToast } from '@/components/ui';
import { ReportChartCard, ReportBarChart, ReportDonutChart } from '@/components/ui/ReportCharts';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';

interface ReportData {
  asOfDate: string;
  totalHeadcount: number;
  byDepartment: Array<{ department: string; count: number }>;
  byEmployeeType: Array<{ employeeType: string; count: number }>;
  byDesignation: Array<{ designation: string; count: number }>;
  byGender: Array<{ gender: string; count: number }>;
}

export default function HeadcountReportPage() {
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/reports/headcount');
      if (!res.ok) throw new Error('Failed');
      setData(await res.json());
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Error'); }
    finally { setLoading(false); }
  }, [toast]);

  useEffect(() => { fetchData(); }, [fetchData]);
  const handleExport = () => { downloadUrl('/api/reports/headcount?format=csv'); };

  const deptChartData = useMemo(
    () => (data?.byDepartment ?? []).map((d) => ({ name: d.department, count: d.count })),
    [data]
  );
  const genderDonutData = useMemo(
    () => (data?.byGender ?? []).map((g) => ({ name: g.gender, value: g.count })),
    [data]
  );
  const employeeTypeChartData = useMemo(
    () => (data?.byEmployeeType ?? []).map((t) => ({ name: t.employeeType, count: t.count })),
    [data]
  );

  const renderBreakdown = (title: string, data: Array<{ [key: string]: string | number }>, labelKey: string) => (
    <SectionCard title={title} count={data.length} flush>
      <table className="w-full text-sm">
        <thead>
          <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
            <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>{labelKey}</th>
            <th className="px-4 py-2.5 text-right text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Count</th>
          </tr>
        </thead>
        <tbody>
          {data.map((item, i) => (
            <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
              <td className="px-4 py-2 capitalize" style={{ color: 'var(--text-primary)' }}>{String(item[labelKey.toLowerCase()] ?? item[Object.keys(item)[0]])}</td>
              <td className="px-4 py-2 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{Number(item.count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionCard>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Headcount Report"
        description="Employee count by department, employee type, designation, and gender."
        actions={
          <Button variant="primary" size="sm" onClick={handleExport} leftIcon={<Icon name="export" size={14} />}>
            Export CSV
          </Button>
        }
      />
      {loading ? <div className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div> : data ? (
        <div className="space-y-4">
          <KPIGrid columns={4}>
            <KPICard label="Total Headcount" value={data.totalHeadcount} subtitle={`As of ${data.asOfDate}`} tone="accent" icon={<Icon name="employee" />} />
          </KPIGrid>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ReportChartCard title="Headcount by Department">
              <ReportBarChart data={deptChartData} horizontal xKey="name" yKey="count" seriesName="Employees" />
            </ReportChartCard>
            <ReportChartCard title="Headcount by Gender">
              <ReportDonutChart data={genderDonutData} centerSubtext="employees" />
            </ReportChartCard>
          </div>
          <ReportChartCard title="Headcount by Employee Type" height={220}>
            <ReportBarChart data={employeeTypeChartData} xKey="name" yKey="count" seriesName="Employees" />
          </ReportChartCard>
          {renderBreakdown('By Department', data.byDepartment as Array<{ [key: string]: string | number }>, 'Department')}
          {renderBreakdown('By Employee Type', data.byEmployeeType as Array<{ [key: string]: string | number }>, 'EmployeeType')}
          {renderBreakdown('By Designation', data.byDesignation as Array<{ [key: string]: string | number }>, 'Designation')}
          {renderBreakdown('By Gender', data.byGender as Array<{ [key: string]: string | number }>, 'Gender')}
        </div>
      ) : null}
    </div>
  );
}
