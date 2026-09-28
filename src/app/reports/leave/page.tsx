/**
 * Leave Report — leave applications, balances, and utilization by
 * leave type for a selected period.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { Button, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard, useToast } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';

interface ReportData {
  period: { year: number; month: number };
  totalApplications: number;
  approved: number;
  pending: number;
  rejected: number;
  byLeaveType: Array<{ leaveType: string; count: number; days: number }>;
  balances: Array<{
    employeeCode: string; name: string; leaveType: string;
    opening: number; accrued: number; availed: number; closing: number;
  }>;
}

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

const Th = ({ children, right }: { children: React.ReactNode; right?: boolean }) => (
  <th className={`px-4 py-2.5 text-xs font-semibold ${right ? 'text-right' : 'text-left'}`} style={{ color: 'var(--text-secondary)' }}>{children}</th>
);

export default function LeaveReportPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/leave?year=${year}&month=${month}`);
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error ?? 'Failed'); }
      setData(await res.json());
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Error'); }
    finally { setLoading(false); }
  }, [year, month, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleExport = () => { downloadUrl(`/api/reports/leave?year=${year}&month=${month}&format=csv`); };
  const handleExportPdf = () => { downloadUrl(`/api/reports/leave?year=${year}&month=${month}&format=pdf`); };

  // Excel is built client-side from the rows already loaded, matching the
  // Performance Incentive report; PDF is server-rendered via ?format=pdf.
  const handleExportExcel = () => {
    if (!data) return;
    const rows = data.balances.map((b, i) => ({
      'Sl No': i + 1,
      'Emp Code': b.employeeCode,
      'Employee Name': b.name,
      'Leave Type': b.leaveType,
      Opening: b.opening,
      Accrued: b.accrued,
      Availed: b.availed,
      Closing: b.closing,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Leave Balances');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(data.byLeaveType.map((t) => ({ 'Leave Type': t.leaveType, Applications: t.count, Days: t.days }))),
      'By Leave Type'
    );
    XLSX.writeFile(wb, `leave_${year}_${String(month).padStart(2, '0')}.xlsx`);
  };

  const hasRows = (data?.balances.length ?? 0) > 0;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Leave Report"
        description="Leave applications, balances, and utilization by leave type for a selected period."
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
              <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="form-control" aria-label="Year" />
            </div>
            <Button variant="primary" size="sm" onClick={handleExport} disabled={!hasRows} leftIcon={<Icon name="export" size={14} />}>
              Export CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportExcel} disabled={!hasRows} leftIcon={<Icon name="download" size={14} />}>
              Excel
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportPdf} disabled={!hasRows} leftIcon={<Icon name="download" size={14} />}>
              PDF
            </Button>
          </>
        }
      />
      {loading ? <div className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div> : data ? (
        <div className="space-y-4">
          <KPIGrid columns={4}>
            <KPICard label="Total" value={data.totalApplications} tone="info" />
            <KPICard label="Approved" value={data.approved} tone="success" />
            <KPICard label="Pending" value={data.pending} tone="warning" />
            <KPICard label="Rejected" value={data.rejected} tone="danger" />
          </KPIGrid>
          {data.byLeaveType.length > 0 && (
            <SectionCard title="By Leave Type" count={data.byLeaveType.length} flush>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <Th>Leave Type</Th><Th right>Count</Th><Th right>Days</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.byLeaveType.map((t, i) => (
                    <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                      <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{t.leaveType}</td>
                      <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{t.count}</td>
                      <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{t.days}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SectionCard>
          )}
          <SectionCard title="Leave Balances" count={data.balances.length} flush>
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <Th>Code</Th><Th>Name</Th><Th>Leave Type</Th><Th right>Opening</Th><Th right>Accrued</Th><Th right>Availed</Th><Th right>Closing</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.balances.map((b, i) => (
                    <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                      <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{b.employeeCode}</td>
                      <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{b.name}</td>
                      <td className="px-4 py-2" style={{ color: 'var(--text-secondary)' }}>{b.leaveType}</td>
                      <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>{b.opening}</td>
                      <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>{b.accrued}</td>
                      <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>{b.availed}</td>
                      <td className="px-4 py-2 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.closing}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      ) : null}
    </div>
  );
}
