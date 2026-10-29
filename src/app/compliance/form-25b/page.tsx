/**
 * Compliance > Form 25B — Payslip & Time Card. The statutory payslip is the
 * Payroll payslip, so this page picks a payroll run (month) and an employee
 * and shows that payslip read-only with the shared PayslipView (print-ready).
 * GET /api/payroll/runs, /api/payroll/runs/[id], /api/payroll/runs/[id]/lines/[lineId]
 */

'use client';

import { useState, useEffect } from 'react';
import { Alert, PageHeader, SearchableSelect, SectionCard, Spinner, useToast } from '@/components/ui';
import { PayslipView, type PayrollLineDetail } from '@/components/payroll/PayslipView';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';

interface RunOption { id: number; year: number; month: number; status: string }
interface LineOption {
  id: number;
  employee: { id: number; employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function Form25BPage() {
  const toast = useToast();
  const [runs, setRuns] = useState<RunOption[]>([]);
  const [runId, setRunId] = useState<number | ''>('');
  const [lines, setLines] = useState<LineOption[]>([]);
  const [lineId, setLineId] = useState<number | ''>('');
  const [payslip, setPayslip] = useState<PayrollLineDetail | null>(null);
  const [loadingRuns, setLoadingRuns] = useState(true);
  const [loadingLines, setLoadingLines] = useState(false);
  const [loadingSlip, setLoadingSlip] = useState(false);

  useEffect(() => {
    fetch('/api/payroll/runs')
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? 'Failed to load payroll runs');
        return j as { data?: RunOption[] };
      })
      .then((j) => setRuns(j.data ?? []))
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to load payroll runs'))
      .finally(() => setLoadingRuns(false));
  }, [toast]);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setLoadingLines(true); });
    fetch(`/api/payroll/runs/${runId}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? 'Failed to load employees for this run');
        return j as { lines?: LineOption[] };
      })
      .then((j) => { if (!cancelled) setLines(j.lines ?? []); })
      .catch((err) => { if (!cancelled) toast.error(err instanceof Error ? err.message : 'Failed to load employees'); })
      .finally(() => { if (!cancelled) setLoadingLines(false); });
    return () => { cancelled = true; };
  }, [runId, toast]);

  useEffect(() => {
    if (!runId || !lineId) return;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setLoadingSlip(true); });
    fetch(`/api/payroll/runs/${runId}/lines/${lineId}`)
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (!r.ok) throw new Error(j?.error ?? 'Failed to load payslip');
        return j as PayrollLineDetail;
      })
      .then((j) => { if (!cancelled) setPayslip(j); })
      .catch((err) => { if (!cancelled) toast.error(err instanceof Error ? err.message : 'Failed to load payslip'); })
      .finally(() => { if (!cancelled) setLoadingSlip(false); });
    return () => { cancelled = true; };
  }, [runId, lineId, toast]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Compliance"
        title="Form 25B — Payslip & Time Card"
        description="Statutory payslip for an employee and month, taken from the payroll run. Select a payroll month and an employee."
      />

      <SectionCard title="Payslip" className="print:hidden">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-64">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Payroll month</div>
            <SearchableSelect
              options={runs.map((r) => ({ label: `${MONTHS[r.month - 1]} ${r.year} · ${r.status}`, value: r.id }))}
              value={runId}
              onChange={(v) => {
                setRunId(v === '' ? '' : Number(v));
                setLines([]); setLineId(''); setPayslip(null);
              }}
              placeholder={loadingRuns ? 'Loading…' : 'Select a payroll month…'}
            />
          </div>
          <div className="w-96">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Employee</div>
            <SearchableSelect
              options={lines.map((l) => ({ label: `${l.employee.firstName} ${l.employee.lastName} (${empId(l.employee)})`, value: l.id }))}
              value={lineId}
              onChange={(v) => {
                setLineId(v === '' ? '' : Number(v));
                setPayslip(null);
              }}
              placeholder={!runId ? 'Select a month first' : loadingLines ? 'Loading…' : `Select by name or ${EMP_ID_LABEL}…`}
            />
          </div>
        </div>
        {!loadingRuns && runs.length === 0 && (
          <div className="mt-4">
            <Alert tone="info">No payroll runs exist yet. Create and calculate a payroll run in Payroll → Salary Processing to see payslips here.</Alert>
          </div>
        )}
        {runId && !loadingLines && lines.length === 0 && (
          <div className="mt-4">
            <Alert tone="info">This payroll run has no employee lines yet — calculate it in Payroll → Salary Processing first.</Alert>
          </div>
        )}
      </SectionCard>

      {loadingSlip ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : payslip ? (
        <PayslipView line={payslip} />
      ) : null}
    </div>
  );
}
