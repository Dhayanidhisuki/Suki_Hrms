/**
 * Salary Reconciliation — shows discrepancies between PayrollLine totals
 * and component sums, missing bank details, negative net salary, etc.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { MonthlyRunPeriod, PageHeader, SectionCard, SearchableSelect, StatusBadge, KPICard, KPIGrid, Alert, statusTone, useToast, type BadgeTone } from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';

interface ReconData {
  run: { id: number; year: number; month: number; status: string };
  summary: {
    headcount: number;
    okCount: number;
    holdCount: number;
    totalGross: string;
    totalOtherEarnings?: string;
    totalEarnings?: string;
    totalNet: string;
    totalDeductions: string;
    componentEarningsSum: string;
    componentDeductionsSum: string;
    grossReconciled: boolean;
  };
  discrepancies: Array<{ employeeCode: string; name: string; type: string; detail: string }>;
  discrepancyCount: number;
}

interface PayrollRun {
  id: number;
  year: number;
  month: number;
  status: string;
}

const TYPE_TONES: Record<string, BadgeTone> = {
  MISSING_BANK: 'warning',
  MISSING_SALARY: 'danger',
  NEGATIVE_NET: 'danger',
  GROSS_MISMATCH: 'warning',
};

type Discrepancy = ReconData['discrepancies'][number];
const TYPE_DEF: FilterDef<Discrepancy> = { key: 'type', label: 'Types', get: (d) => d.type, format: (v) => v.replace(/_/g, ' ') };

export default function ReconciliationPage() {
  return (
    <Suspense fallback={<div className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>}>
      <ReconciliationContent />
    </Suspense>
  );
}

function ReconciliationContent() {
  const toast = useToast();
  const searchParams = useSearchParams();
  const initialRunId = searchParams.get('runId');
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [selectedRun, setSelectedRun] = useState(initialRunId ?? '');
  const [recon, setRecon] = useState<ReconData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Discrepancy rows carry the employee's old code only; org dimensions resolve through the directory by code.
  const dir = useEmployeeDirectory();
  const discrepancies = useMemo(() => recon?.discrepancies ?? [], [recon]);
  const filterDefs = useMemo(
    () => [TYPE_DEF, ...orgFilterDefs<Discrepancy>(dir, (d) => dir.byCode.get(d.employeeCode), ['department', 'designation'])],
    [dir],
  );
  const f = useTableFilters(discrepancies, filterDefs);

  useEffect(() => {
    fetch('/api/payroll/runs')
      .then((r) => r.json())
      .then((json) => {
        setRuns(json.data ?? []);
        if (json.data?.length > 0 && !initialRunId) {
          setSelectedRun(String(json.data[0].id));
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [initialRunId]);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const fetchRecon = useCallback(async () => {
    if (!selectedRun) return;
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/payroll/runs/${selectedRun}/reconciliation`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to fetch reconciliation');
      if (seq !== fetchSeqRef.current) return;
      setRecon(json);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [selectedRun, toast]);

  useEffect(() => { fetchRecon(); }, [fetchRecon]);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Payroll"
        title="Salary Reconciliation"
        description="Verify payroll totals and identify discrepancies between line totals and component sums."
        actions={
          <div className="flex items-center gap-3">
            {recon && <StatusBadge tone={statusTone(recon.run.status)} size="sm" dot>{recon.run.status}</StatusBadge>}
            <div className="w-56">
              <SearchableSelect
                value={selectedRun}
                onChange={(v) => setSelectedRun(String(v))}
                placeholder="Select a run…"
                options={runs.map((r) => ({ value: r.id, label: `${r.year}-${String(r.month).padStart(2, '0')} (${r.status})` }))}
              />
            </div>
            <MonthlyRunPeriod run={runs.find((r) => r.id === Number(selectedRun))} />
          </div>
        }
      />

      {loading && <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>}

      {!loading && error && <Alert tone="danger">{error}</Alert>}

      {recon && !loading && !error && (
        <div className="space-y-4">
          {/* Summary */}
          <KPIGrid columns={4}>
            <KPICard label="Headcount" value={recon.summary.headcount} tone="info" />
            <KPICard label="Total Gross" value={recon.summary.totalGross} tone="info" />
            <KPICard label="Total Net" value={recon.summary.totalNet} tone="info" />
            <KPICard label="Discrepancies" value={recon.discrepancyCount} tone={recon.discrepancyCount > 0 ? 'warning' : 'success'} />
          </KPIGrid>

          {/* Reconciliation status */}
          <Alert tone={recon.summary.grossReconciled ? 'success' : 'danger'}>
            <p className="font-medium">
              {recon.summary.grossReconciled
                ? 'Earnings reconciled — PayrollLine totals match component sums'
                : 'Earnings mismatch — PayrollLine totals do not match component sums'}
            </p>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Gross + Other Earnings: {recon.summary.totalEarnings ?? recon.summary.totalGross} | Component sum: {recon.summary.componentEarningsSum}
            </p>
          </Alert>

          {/* Discrepancies */}
          {recon.discrepancies.length > 0 && (
            <SectionCard title="Discrepancies" count={recon.discrepancies.length} flush>
              <div className="flex flex-wrap items-center gap-2 px-3 py-2">{f.controls}</div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Emp ID</th>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Name</th>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Type</th>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {f.filtered.map((d, i) => (
                      <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}>
                        <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{d.employeeCode}</td>
                        <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{d.name}</td>
                        <td className="px-3 py-2"><StatusBadge tone={TYPE_TONES[d.type] ?? 'neutral'}>{d.type}</StatusBadge></td>
                        <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{d.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {recon.discrepancies.length === 0 && recon.summary.grossReconciled && (
            <Alert tone="success">All checks passed — no discrepancies found</Alert>
          )}
        </div>
      )}
    </div>
  );
}
