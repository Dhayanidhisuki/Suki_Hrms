/**
 * Payroll Summary — shows totals by component type, headcount, and
 * per-employee-type breakdown for a selected payroll run.
 */

'use client';

import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { PageHeader, SectionCard, SearchableSelect, StatusBadge, KPICard, KPIGrid, Alert, statusTone, useToast } from '@/components/ui';

interface SummaryData {
  run: { id: number; year: number; month: number; status: string };
  headcount: { total: number; ok: number; hold: number };
  totals: Record<string, number>;
  byEmployeeType: Array<{ employeeTypeId: number; employeeTypeName: string; count: number; gross: number; net: number }>;
  holdReasons: Array<{ employeeCode: string; name: string; holdReason: string | null }>;
}

interface PayrollRun {
  id: number;
  year: number;
  month: number;
  status: string;
}

export default function PayrollSummaryPage() {
  return (
    <Suspense fallback={<div className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>}>
      <PayrollSummaryContent />
    </Suspense>
  );
}

function PayrollSummaryContent() {
  const toast = useToast();
  const searchParams = useSearchParams();
  const initialRunId = searchParams.get('runId');
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [selectedRun, setSelectedRun] = useState(initialRunId ?? '');
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
  const fetchSummary = useCallback(async () => {
    if (!selectedRun) return;
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/payroll/runs/${selectedRun}/summary`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to fetch summary');
      if (seq !== fetchSeqRef.current) return;
      setSummary(json);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [selectedRun, toast]);

  useEffect(() => { fetchSummary(); }, [fetchSummary]);

  const fmt = (n: number) => n.toFixed(2);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Payroll"
        title="Payroll Summary"
        description="Totals and breakdown for a payroll run."
        actions={
          <div className="flex items-center gap-3">
            {summary && <StatusBadge tone={statusTone(summary.run.status)} size="sm" dot>{summary.run.status}</StatusBadge>}
            <div className="w-56">
              <SearchableSelect
                value={selectedRun}
                onChange={(v) => setSelectedRun(String(v))}
                placeholder="Select a run…"
                options={runs.map((r) => ({ value: r.id, label: `${r.year}-${String(r.month).padStart(2, '0')} (${r.status})` }))}
              />
            </div>
          </div>
        }
      />

      {loading && <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>}

      {!loading && error && <Alert tone="danger">{error}</Alert>}

      {summary && !loading && !error && (
        <div className="space-y-4">
          {/* Headcount */}
          <KPIGrid columns={3}>
            <KPICard label="Total Employees" value={summary.headcount.total} tone="info" />
            <KPICard label="Processed (OK)" value={summary.headcount.ok} tone="success" />
            <KPICard label="On Hold" value={summary.headcount.hold} tone={summary.headcount.hold > 0 ? 'warning' : 'success'} />
          </KPIGrid>

          {/* Totals */}
          <SectionCard title="Totals">
            <div className="grid grid-cols-2 gap-x-8 gap-y-2 md:grid-cols-3">
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Gross Earnings</span><span className="text-sm font-medium tabular-nums" style={{ color: 'var(--color-success)' }}>+{fmt(summary.totals.grossEarnings)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>OT Amount</span><span className="text-sm font-medium tabular-nums" style={{ color: 'var(--color-success)' }}>+{fmt(summary.totals.otAmount)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Other Earnings</span><span className="text-sm font-medium tabular-nums" style={{ color: 'var(--color-success)' }}>+{fmt(summary.totals.otherEarnings)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>PF Employee</span><span className="text-sm font-medium tabular-nums" style={{ color: 'var(--color-warning)' }}>-{fmt(summary.totals.pfEmployee)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>PF Employer</span><span className="text-sm font-medium tabular-nums" style={{ color: 'var(--text-secondary)' }}>{fmt(summary.totals.pfEmployer)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>ESI Employee</span><span className="text-sm font-medium tabular-nums" style={{ color: 'var(--color-warning)' }}>-{fmt(summary.totals.esiEmployee)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Professional Tax</span><span className="text-sm font-medium tabular-nums" style={{ color: 'var(--color-warning)' }}>-{fmt(summary.totals.professionalTax)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>TDS</span><span className="text-sm font-medium tabular-nums" style={{ color: 'var(--color-warning)' }}>-{fmt(summary.totals.tds)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>LOM</span><span className="text-sm font-medium tabular-nums" style={{ color: 'var(--color-warning)' }}>-{fmt(summary.totals.lomAmount)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>LWF</span><span className="text-sm font-medium tabular-nums" style={{ color: 'var(--color-warning)' }}>-{fmt(summary.totals.lwfAmount)}</span></div>
              <div className="flex justify-between"><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Health Insurance</span><span className="text-sm font-medium tabular-nums" style={{ color: 'var(--color-warning)' }}>-{fmt(summary.totals.healthInsurance)}</span></div>
              <div className="mt-2 flex justify-between border-t pt-2" style={{ borderColor: 'var(--border-main)' }}><span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Net Salary</span><span className="text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmt(summary.totals.netSalary)}</span></div>
            </div>
          </SectionCard>

          {/* By Employee Type */}
          {summary.byEmployeeType.length > 0 && (
            <SectionCard title="By Employee Type" count={summary.byEmployeeType.length} flush>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Type</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Count</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Gross</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.byEmployeeType.map((t, i) => (
                      <tr key={t.employeeTypeId} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}>
                        <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{t.employeeTypeName}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{t.count}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmt(t.gross)}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmt(t.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {/* Hold Reasons */}
          {summary.holdReasons.length > 0 && (
            <SectionCard title="On Hold" count={summary.holdReasons.length} flush>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Code</th>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Name</th>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.holdReasons.map((h, i) => (
                      <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}>
                        <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{h.employeeCode}</td>
                        <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{h.name}</td>
                        <td className="px-3 py-2" style={{ color: 'var(--color-warning)' }}>{h.holdReason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}
        </div>
      )}
    </div>
  );
}
