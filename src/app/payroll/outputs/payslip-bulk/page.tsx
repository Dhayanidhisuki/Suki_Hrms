/**
 * Payroll > Outputs > Payslip (Bulk) — archive every payslip of a payroll
 * run into the Document Module in one shot (POST …/archive-payslips is
 * idempotent: re-running reports previously-filed payslips as skipped).
 * For a single employee's payslip see Outputs > Payslip.
 */

'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { MonthlyRunPeriod, Alert, Button, ConfirmDialog, PageHeader, SearchableSelect, SectionCard, useToast } from '@/components/ui';

interface Run {
  id: number;
  year: number;
  month: number;
  status: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function PayslipBulkPage() {
  const toast = useToast();
  const [runs, setRuns] = useState<Run[]>([]);
  const [runId, setRunId] = useState<number | ''>('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ filed: number; skipped: number } | null>(null);

  useEffect(() => {
    fetch('/api/payroll/runs')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => {
        const list: Run[] = (j.data ?? j ?? []).filter((r: Run) => ['CALCULATED', 'APPROVED', 'LOCKED'].includes(r.status));
        setRuns(list);
        if (list.length) setRunId(list[0].id);
      })
      .catch(() => toast.error('Failed to load payroll runs'));
  }, [toast]);

  async function archive() {
    if (!runId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/payroll/runs/${runId}/archive-payslips`, { method: 'POST' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Archiving failed');
      setResult({ filed: j.filed ?? 0, skipped: j.skipped ?? 0 });
      toast.success(`Archived ${j.filed ?? 0} payslip(s) into Documents.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Archiving failed');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  const run = runs.find((r) => r.id === runId);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Payroll · Outputs"
        title="Bulk Payslip Archive"
        description="File every payslip of a run into the Document Module at once. Already-filed payslips are skipped, so it's safe to re-run."
      />

      <SectionCard title="Archive a Run">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-64">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Payroll Run</div>
            <SearchableSelect
              options={runs.map((r) => ({ label: `${MONTHS[r.month - 1]} ${r.year} — ${r.status}`, value: r.id }))}
              value={runId}
              onChange={(v) => setRunId(v === '' ? '' : Number(v))}
              placeholder="Select a run…"
            />
          </div>
          <MonthlyRunPeriod run={runs.find((r) => r.id === Number(runId))} />
          <Button variant="primary" onClick={() => setConfirming(true)} disabled={!runId}>
            Archive All Payslips
          </Button>
        </div>

        {result && (
          <Alert tone="success" className="mt-4">
            Filed {result.filed} new payslip(s), skipped {result.skipped} already-on-file.
          </Alert>
        )}
        <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
          For one employee at a time use <Link href="/payroll/outputs/payslip" className="font-semibold underline">Outputs → Payslip</Link>.
        </p>
      </SectionCard>

      <ConfirmDialog
        isOpen={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={archive}
        title={`Archive ${run ? `${MONTHS[run.month - 1]} ${run.year}` : ''} payslips?`}
        message="Renders every line's payslip server-side and files it in the Document Module under each employee. Payslips already on file are skipped, not duplicated."
        confirmLabel={busy ? 'Archiving…' : 'Archive All'}
      />
    </div>
  );
}
