/**
 * Payroll Summary — shows totals by component type, headcount, and
 * per-employee-type breakdown for a selected payroll run.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { PageHeader, SectionCard, SearchableSelect, StatusBadge, KPICard, KPIGrid, Alert, statusTone, useToast } from '@/components/ui';
import { useTableFilters } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';

interface SummaryData {
  run: { id: number; year: number; month: number; status: string };
  headcount: { total: number; ok: number; hold: number; other?: number };
  totals: Record<string, number>;
  byEmployeeType: Array<{ employeeTypeId: number; employeeTypeName: string; count: number; gross: number; earnings?: number; net: number }>;
  holdReasons: Array<{ employeeCode: string; name: string; holdReason: string | null }>;
}

interface PayrollRun {
  id: number;
  year: number;
  month: number;
  status: string;
}

type HoldRow = SummaryData['holdReasons'][number];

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

  // On-hold rows carry the employee code; org dimensions resolve through the directory by code.
  const dir = useEmployeeDirectory();
  const holdRows = useMemo(() => summary?.holdReasons ?? [], [summary]);
  const holdDefs = useMemo(
    () => orgFilterDefs<HoldRow>(dir, (h) => dir.byCode.get(h.employeeCode), ['department', 'designation']),
    [dir],
  );
  const hf = useTableFilters(holdRows, holdDefs);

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

  const fmt = (n: number | undefined) => (n ?? 0).toFixed(2);

  // Rows ordered so the card reconciles: Total Earnings − Employee Deductions
  // ≈ Net. "of which" rows are already inside the line above them. Employer
  // contributions are a cost on top, not deducted from pay.
  type TotalRow = { label: string; value: number; kind: 'earn' | 'ded' | 'sub' | 'total' | 'employer' };
  const totalRows: TotalRow[] = summary
    ? ((): TotalRow[] => {
        const t = summary.totals;
        const v = (k: string) => t[k] ?? 0;
        const earnings = t.totalEarnings ?? v('grossEarnings') + v('otherEarnings');
        const deductions = t.employeeDeductions ?? v('pfEmployee') + v('esiEmployee') + v('professionalTax') + v('tds') + v('otherDeductions');
        const employer = t.employerContributions ?? v('pfEmployer') + v('epsEmployer') + v('esiEmployer');
        return [
          { label: 'Gross Earnings', value: v('grossEarnings'), kind: 'earn' },
          { label: 'Other Earnings', value: v('otherEarnings'), kind: 'earn' },
          { label: 'of which Overtime', value: v('otAmount'), kind: 'sub' },
          { label: 'Total Earnings', value: earnings, kind: 'total' },
          { label: 'PF Employee', value: v('pfEmployee'), kind: 'ded' },
          { label: 'ESI Employee', value: v('esiEmployee'), kind: 'ded' },
          { label: 'Professional Tax', value: v('professionalTax'), kind: 'ded' },
          { label: 'TDS', value: v('tds'), kind: 'ded' },
          { label: 'Other Deductions', value: v('otherDeductions'), kind: 'ded' },
          { label: 'of which LOM', value: v('lomAmount'), kind: 'sub' },
          { label: 'of which LWF', value: v('lwfAmount'), kind: 'sub' },
          { label: 'of which Health Insurance', value: v('healthInsurance'), kind: 'sub' },
          { label: 'of which LIC', value: v('licAmount'), kind: 'sub' },
          { label: 'Employee Deductions', value: deductions, kind: 'total' },
          { label: 'Net Salary', value: v('netSalary'), kind: 'total' },
          { label: 'PF Employer', value: v('pfEmployer'), kind: 'employer' },
          { label: 'EPS Employer', value: v('epsEmployer'), kind: 'employer' },
          { label: 'ESI Employer', value: v('esiEmployer'), kind: 'employer' },
          { label: 'Employer Contributions', value: employer, kind: 'total' },
        ];
      })()
    : [];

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
            <KPICard
              label="Total Employees"
              value={summary.headcount.total}
              tone="info"
              subtitle={(summary.headcount.other ?? 0) > 0 ? `${summary.headcount.other} pending (neither OK nor hold)` : undefined}
            />
            <KPICard label="Processed (OK)" value={summary.headcount.ok} tone="success" />
            <KPICard label="On Hold" value={summary.headcount.hold} tone={summary.headcount.hold > 0 ? 'warning' : 'success'} />
          </KPIGrid>

          {/* Totals */}
          <SectionCard title="Totals">
            <p className="mb-3 text-xs" style={{ color: 'var(--text-muted)' }}>
              Processed (OK) lines only. Indented rows are already included in the line above.
            </p>
            <div className="max-w-xl space-y-1.5">
              {totalRows.map((r) => (
                <div
                  key={r.label}
                  className={`flex justify-between ${r.kind === 'total' ? 'border-t pt-1.5' : ''} ${r.kind === 'sub' ? 'pl-6' : ''}`}
                  style={r.kind === 'total' ? { borderColor: 'var(--border-main)' } : undefined}
                >
                  <span
                    className={r.kind === 'total' ? 'text-sm font-semibold' : r.kind === 'sub' ? 'text-xs' : 'text-sm'}
                    style={{ color: r.kind === 'total' ? 'var(--text-primary)' : r.kind === 'sub' ? 'var(--text-muted)' : 'var(--text-secondary)' }}
                  >
                    {r.label}
                  </span>
                  <span
                    className={`tabular-nums ${r.kind === 'total' ? 'text-sm font-bold' : r.kind === 'sub' ? 'text-xs' : 'text-sm font-medium'}`}
                    style={{
                      color: r.kind === 'earn' ? 'var(--color-success)'
                        : r.kind === 'ded' ? 'var(--color-warning)'
                        : r.kind === 'sub' ? 'var(--text-muted)'
                        : r.kind === 'employer' ? 'var(--text-secondary)'
                        : 'var(--text-primary)',
                    }}
                  >
                    {r.kind === 'earn' ? '+' : r.kind === 'ded' ? '-' : ''}{fmt(r.value)}
                  </span>
                </div>
              ))}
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
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Earnings</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.byEmployeeType.map((t, i) => (
                      <tr key={t.employeeTypeId} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}>
                        <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{t.employeeTypeName}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{t.count}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmt(t.earnings ?? t.gross)}</td>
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
              {holdDefs.length > 0 && <div className="flex flex-wrap items-center gap-2 px-3 py-2">{hf.controls}</div>}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Emp ID</th>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Name</th>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hf.filtered.map((h, i) => (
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
