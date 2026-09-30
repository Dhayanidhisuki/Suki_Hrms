/**
 * Payroll Summary Report — company-level totals by component type,
 * headcount, gross/net, statutory breakdown for a selected period.
 */

'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Alert, Button, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard, useToast } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';

interface ReportData {
  run: { id: number; year: number; month: number; status: string };
  headcount: { total: number; ok: number; hold: number };
  totals: Record<string, number>;
  byDepartment: Array<{ department: string; count: number; gross: number; net: number }>;
  holdReasons: Array<{ employeeCode: string; name: string; holdReason: string | null }>;
}

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

export default function PayrollSummaryReportPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/reports/payroll-summary?year=${year}&month=${month}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed');
      if (seq !== fetchSeqRef.current) return;
      setData(json);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleExport = () => { downloadUrl(`/api/reports/payroll-summary?year=${year}&month=${month}&format=csv`); };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Payroll Summary Report"
        description="Company-level totals by component type, headcount, gross/net, and statutory breakdown."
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
            <Button variant="primary" size="sm" onClick={handleExport} leftIcon={<Icon name="export" size={14} />}>
              Export CSV
            </Button>
          </>
        }
      />
      {loading ? <div className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div> : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : data ? (
        <div className="space-y-4">
          <KPIGrid columns={3}>
            <KPICard label="Total Employees" value={data.headcount.total} tone="info" />
            <KPICard label="OK" value={data.headcount.ok} tone="success" />
            <KPICard label="HOLD" value={data.headcount.hold} tone="danger" />
          </KPIGrid>
          <SectionCard title="Totals" flush>
            <table className="w-full text-sm">
              <tbody>
                {Object.entries(data.totals).map(([key, val], i) => (
                  <tr key={key} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                    <td className="px-4 py-2 capitalize" style={{ color: 'var(--text-secondary)' }}>{key.replace(/([A-Z])/g, ' $1').trim()}</td>
                    <td className="px-4 py-2 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{val.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SectionCard>
          <SectionCard title="By Department" count={data.byDepartment.length} flush>
            <table className="w-full text-sm">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Department</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Count</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Gross</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Net</th>
                </tr>
              </thead>
              <tbody>
                {data.byDepartment.map((d, i) => (
                  <tr key={d.department} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                    <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{d.department}</td>
                    <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>{d.count}</td>
                    <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>{d.gross.toFixed(2)}</td>
                    <td className="px-4 py-2 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.net.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SectionCard>
          {data.holdReasons.length > 0 && (
            <SectionCard title="Hold Reasons" count={data.holdReasons.length} flush>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Code</th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Name</th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {data.holdReasons.map((h, i) => (
                    <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                      <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{h.employeeCode}</td>
                      <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{h.name}</td>
                      <td className="px-4 py-2" style={{ color: 'var(--color-danger)' }}>{h.holdReason ?? 'N/A'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SectionCard>
          )}
        </div>
      ) : null}
    </div>
  );
}
