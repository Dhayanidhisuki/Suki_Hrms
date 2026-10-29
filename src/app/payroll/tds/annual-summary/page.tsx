/**
 * TDS Annual Summary — shows annual TDS calculation and month-by-month
 * projection for a selected employee.
 */

'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Alert, Button, KPICard, KPIGrid, PageHeader, SectionCard, StatusBadge, statusTone, useToast } from '@/components/ui';
import { usePersistedState } from '@/hooks/usePersistedState';

interface AnnualCalc {
  regime: string;
  grossYTD: number;
  otherIncome: number;
  totalDeductions: number;
  taxableIncome: number;
  baseTax: number;
  rebate87A: number;
  taxAfterRebate: number;
  surcharge: number;
  cess: number;
  annualTax: number;
  monthlyTDS: number;
  alreadyDeductedTDS: number;
  remainingMonths: number;
  remainingTDS: number;
  slabBreakdown: Array<{ code: string; minSalary: number; maxSalary: number | null; ratePercent: number; taxInSlab: number }>;
}

interface Projection {
  employeeId: number;
  financialYear: number;
  fyStartMonth: number;
  monthlyActuals: Array<{ month: string; year: number; gross: number; tds: number; status: string }>;
  annualCalc: AnnualCalc;
  projectedMonthlyTDS: number;
  summary: { grossYTD: number; tdsYTD: number; monthsProcessed: number; remainingMonths: number; annualTax: number; remainingTax: number };
}

export default function TdsAnnualSummaryPage() {
  const toast = useToast();
  const [employeeId, setEmployeeId] = usePersistedState('employeeId', '');
  const [financialYear, setFinancialYear] = useState(new Date().getUTCFullYear());
  const [projection, setProjection] = useState<Projection | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const fetchProjection = useCallback(async () => {
    if (!employeeId) return;
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/payroll/tds/projection?employeeId=${employeeId}&financialYear=${financialYear}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to fetch');
      if (seq !== fetchSeqRef.current) return;
      setProjection(json);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [employeeId, financialYear, toast]);

  useEffect(() => { if (employeeId) fetchProjection(); }, [fetchProjection]);

  const fmt = (n: number) => n.toFixed(2);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Payroll"
        title="TDS Annual Summary"
        description="Annual TDS calculation and month-by-month projection."
      />

      <SectionCard title="Projection Inputs">
        <div className="flex gap-3 items-end">
          <div>
            <label className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Employee ID</label>
            <input
              type="number" step="any"
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              placeholder="e.g. 1"
              className="mt-1 w-32 rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
            />
          </div>
          <div>
            <label className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Financial Year</label>
            <input
              type="number" step="any"
              value={financialYear}
              onChange={(e) => setFinancialYear(parseInt(e.target.value))}
              className="mt-1 w-24 rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
            />
          </div>
          <Button
            variant="primary"
            onClick={fetchProjection}
            disabled={!employeeId || loading}
            loading={loading}
          >
            Calculate
          </Button>
        </div>
      </SectionCard>

      {loading && <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>Calculating…</div>}

      {!loading && error && <Alert tone="danger">{error}</Alert>}

      {projection && !loading && !error && (
        <div className="space-y-6">
          {/* Summary cards */}
          <KPIGrid columns={4}>
            <KPICard label="Regime" value={projection.annualCalc.regime} tone="info" />
            <KPICard label="Taxable Income" value={fmt(projection.annualCalc.taxableIncome)} tone="info" />
            <KPICard label="Annual Tax" value={fmt(projection.annualCalc.annualTax)} tone="accent" />
            <KPICard label="Remaining Tax" value={fmt(projection.summary.remainingTax)} tone="warning" />
          </KPIGrid>

          {/* Tax breakdown */}
          <SectionCard title="Tax Breakdown">
            <div className="grid grid-cols-2 gap-x-8 gap-y-2 md:grid-cols-3">
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Gross YTD</span><span className="text-sm font-medium">{fmt(projection.annualCalc.grossYTD)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Other Income</span><span className="text-sm font-medium">{fmt(projection.annualCalc.otherIncome)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Deductions</span><span className="text-sm font-medium">{fmt(projection.annualCalc.totalDeductions)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Base Tax</span><span className="text-sm font-medium">{fmt(projection.annualCalc.baseTax)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>87A Rebate</span><span className="text-sm font-medium" style={{ color: 'var(--color-success)' }}>-{fmt(projection.annualCalc.rebate87A)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Surcharge</span><span className="text-sm font-medium">{fmt(projection.annualCalc.surcharge)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Cess</span><span className="text-sm font-medium">{fmt(projection.annualCalc.cess)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>TDS Deducted YTD</span><span className="text-sm font-medium">{fmt(projection.annualCalc.alreadyDeductedTDS)}</span></div>
              <div className="flex justify-between border-t pt-2 mt-2"><span className="text-sm font-semibold">Annual Tax</span><span className="text-sm font-bold">{fmt(projection.annualCalc.annualTax)}</span></div>
            </div>
          </SectionCard>

          {/* Slab breakdown */}
          {projection.annualCalc.slabBreakdown.length > 0 && (
            <SectionCard title="Slab Breakdown">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-main)' }}>
                    <th className="text-left py-2">Slab</th>
                    <th className="text-right py-2">Min</th>
                    <th className="text-right py-2">Max</th>
                    <th className="text-right py-2">Rate</th>
                    <th className="text-right py-2">Tax</th>
                  </tr>
                </thead>
                <tbody>
                  {projection.annualCalc.slabBreakdown.map((s, i) => (
                    <tr key={i} className="border-b" style={{ borderColor: 'var(--border-main)' }}>
                      <td className="py-2">{s.code}</td>
                      <td className="text-right py-2">{s.minSalary.toFixed(0)}</td>
                      <td className="text-right py-2">{s.maxSalary != null ? s.maxSalary.toFixed(0) : '—'}</td>
                      <td className="text-right py-2">{s.ratePercent}%</td>
                      <td className="text-right py-2">{s.taxInSlab.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SectionCard>
          )}

          {/* Monthly projection */}
          <SectionCard title={`Monthly Projection (FY ${projection.financialYear}-${projection.financialYear + 1})`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-main)' }}>
                  <th className="text-left py-2">Month</th>
                  <th className="text-right py-2">Gross</th>
                  <th className="text-right py-2">TDS</th>
                  <th className="text-right py-2">Projected TDS</th>
                  <th className="text-left py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {projection.monthlyActuals.map((m, i) => (
                  <tr key={i} className="border-b" style={{ borderColor: 'var(--border-main)' }}>
                    <td className="py-2">{m.month} {m.year}</td>
                    <td className="text-right py-2">{m.gross > 0 ? fmt(m.gross) : '—'}</td>
                    <td className="text-right py-2">{m.tds > 0 ? fmt(m.tds) : '—'}</td>
                    <td className="text-right py-2" style={{ color: 'var(--color-warning)' }}>
                      {m.status === 'NOT_RUN' && projection.projectedMonthlyTDS > 0 ? fmt(projection.projectedMonthlyTDS) : '—'}
                    </td>
                    <td className="py-2">
                      <StatusBadge tone={statusTone(m.status)}>{m.status.replace(/_/g, ' ')}</StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
