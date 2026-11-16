/**
 * Reports > Finance > Overall HRMS Budget Comparison — per department:
 * budgeted monthly salary cost vs the payroll run's actual cost (gross +
 * employer PF/ESI/LWF). Budgets are entered per month in the editor below;
 * variance flags departments running over budget.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { MonthlyRunPeriod, Button, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, StatusBadge, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { inr } from '@/lib/payrollSummaryTypes';

interface Run { id: number; year: number; month: number; status: string }
interface CompareRow {
  id: number; department: string; headcount: number;
  budget: number | null; actual: number; variance: number | null; variancePct: number | null;
}
interface BudgetRow { departmentId: number; code: string; name: string; amount: number | null }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function BudgetEditor({ year, month, onSaved }: { year: number; month: number; onSaved: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<BudgetRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void Promise.resolve().then(() => setLoading(true));
    fetch(`/api/masters/department-budgets?year=${year}&month=${month}`)
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => setRows((j.data ?? []).map((d: BudgetRow) => ({ ...d, amount: d.amount ?? null }))))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [year, month]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/masters/department-budgets', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, month, rows: rows.map((r) => ({ departmentId: r.departmentId, amount: r.amount ?? 0 })) }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? 'Save failed');
      toast.success(`Budgets saved for ${MONTHS[month - 1]} ${year}`);
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionCard title={`Budget entry — ${MONTHS[month - 1]} ${year}`} description="Budgeted monthly salary cost per department (₹). Leave blank for no budget.">
      {loading ? null : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[var(--text-muted)]">
              <th className="py-2 pr-4">Department</th>
              <th className="py-2 w-48">Budget (₹)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.departmentId}>
                <td className="py-1 pr-4">{r.name} <span className="text-xs text-[var(--text-muted)]">({r.code})</span></td>
                <td className="py-1">
                  <input
                    type="number" min={0} step={1000}
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2 py-1.5"
                    value={r.amount ?? ''}
                    onChange={(e) => setRows((rs) => rs.map((x) => (x.departmentId === r.departmentId ? { ...x, amount: e.target.value === '' ? null : Number(e.target.value) } : x)))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="mt-3">
        <Button variant="primary" onClick={save} disabled={saving || loading}>{saving ? 'Saving…' : 'Save budgets'}</Button>
      </div>
    </SectionCard>
  );
}

export default function BudgetComparisonPage() {
  const toast = useToast();
  const [runs, setRuns] = useState<Run[]>([]);
  const [runId, setRunId] = useState<number | null>(null);
  const [rows, setRows] = useState<CompareRow[]>([]);
  const [grand, setGrand] = useState<{ budget: number; actual: number; variance: number; variancePct: number | null } | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch('/api/payroll/runs')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => {
        const list: Run[] = (j.data ?? j ?? []).filter((r: Run) => ['CALCULATED', 'APPROVED', 'LOCKED', 'POSTED'].includes(r.status));
        setRuns(list);
        if (list.length) setRunId(list[0].id);
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async (id: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/finance/budget-comparison?runId=${id}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load');
      setRows(j.rows ?? []);
      setGrand(j.grand ?? null);
      setRun(j.run ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setRows([]);
      setGrand(null);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (runId) void Promise.resolve().then(() => load(runId));
  }, [runId, load]);

  const columns = useMemo<Column<CompareRow>[]>(() => [
    { key: 'department', label: 'Department' },
    { key: 'headcount', label: 'Headcount', numeric: true, numericValue: (r) => r.headcount },
    { key: 'budget', label: 'Budget', numeric: true, numericValue: (r) => r.budget ?? 0, render: (r) => (r.budget !== null ? inr(r.budget) : '—') },
    { key: 'actual', label: 'Actual Cost', numeric: true, numericValue: (r) => r.actual, render: (r) => inr(r.actual) },
    {
      key: 'variance',
      label: 'Variance',
      numeric: true,
      numericValue: (r) => r.variance ?? 0,
      render: (r) => {
        if (r.variance === null) return '—';
        const over = r.variance > 0.005;
        return <StatusBadge tone={over ? 'danger' : 'success'}>{`${over ? '+' : ''}${inr(r.variance)}${r.variancePct !== null ? ` (${r.variancePct > 0 ? '+' : ''}${r.variancePct}%)` : ''}`}</StatusBadge>;
      },
    },
  ], []);

  // The CSV follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  const csvUrl = arrangeExport.url(`/api/reports/finance/budget-comparison?runId=${runId}&format=csv`);

  const runOptions = runs.map((r) => ({ label: `${MONTHS[r.month - 1]} ${r.year} · ${r.status}`, value: r.id }));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Overall HRMS Budget Comparison"
        description="Department-wise budgeted vs actual salary cost for the payroll run (actual = gross + employer PF/ESI/LWF)."
      />
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-72">
          <SearchableSelect options={runOptions} value={runId ?? undefined} onChange={(v) => setRunId(v === '' ? null : Number(v))} placeholder="Select payroll run" />
        </div>
        <MonthlyRunPeriod run={runs.find((r) => r.id === Number(runId))} />
        <PreviewButton
          size="md"
          disabled={!runId}
          source={xlsxPreviewSource(csvUrl, { title: `Budget Comparison${run ? ` — ${MONTHS[run.month - 1]} ${run.year}` : ''}`, fileName: `budget-comparison-${runId}.xlsx` })}
          title={`Budget Comparison${run ? ` — ${MONTHS[run.month - 1]} ${run.year}` : ''}`}
          fileName={`budget-comparison-${runId}.xlsx`}
        />
        <ExportExcelButton source={csvUrl} title={`Budget Comparison${run ? ` — ${MONTHS[run.month - 1]} ${run.year}` : ''}`} fileName={`budget-comparison-${runId}.xlsx`} variant="secondary" disabled={!runId} size="md" />
      </div>

      <SectionCard title={run ? `${MONTHS[run.month - 1]} ${run.year}` : 'Budget vs Actual'}>
        {grand && (
          <p className="mb-3 text-sm text-[var(--text-muted)]">
            Total — Budget {grand.budget ? inr(grand.budget) : '—'} · Actual {inr(grand.actual)} · Variance {grand.variance > 0 ? '+' : ''}{inr(grand.variance)}{grand.variancePct !== null ? ` (${grand.variancePct}%)` : ''}
          </p>
        )}
        <DataTable zebra columns={columns} data={rows} loading={loading} emptyMessage="No data for this run — enter budgets below" />
      </SectionCard>

      {run && <BudgetEditor year={run.year} month={run.month} onSaved={() => runId && load(runId)} />}
    </div>
  );
}
