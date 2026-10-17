/**
 * Payroll Additions & Deductions — manual entry workbench.
 *
 * Select a payroll run, pick an employee, then add or remove one-off
 * earning/deduction line items (PayrollLineComponent.isAdhoc). These feed
 * directly into the payslip's "Other Earnings" and "Other Deductions".
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { DataTable, PageHeader, SectionCard, StatusBadge, statusTone, SearchableSelect, ConfirmDialog, Button, useToast, type Column } from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';

interface SalaryComponentOption {
  id: number;
  code: string;
  name: string;
  type: string;
}

interface PayrollLineComponent {
  id: number;
  amount: string;
  isAdhoc: boolean;
  salaryComponent: SalaryComponentOption;
}

interface PayrollLine {
  id: number;
  employeeId: number;
  employee: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string };
  otherEarningsTotal: string;
  otherDeductionsTotal: string;
  components: PayrollLineComponent[];
}

interface PayrollRun {
  id: number;
  year: number;
  month: number;
  status: string;
  lines: PayrollLine[];
}

interface RunSummary {
  id: number;
  year: number;
  month: number;
  status: string;
}



function AdditionsDeductionsContent() {
  const toast = useToast();
  const search = useSearchParams();
  const initialRunId = Number(search.get('runId')) || undefined;

  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<number | undefined>(initialRunId);
  const [run, setRun] = useState<PayrollRun | null>(null);
  const [components, setComponents] = useState<SalaryComponentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [selectedLine, setSelectedLine] = useState<PayrollLine | null>(null);
  const [componentId, setComponentId] = useState('');
  const [amount, setAmount] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ lineId: number; row: PayrollLineComponent } | null>(null);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  // fetchRuns and fetchRun are two independent effects (one runs once on
  // mount, the other re-runs whenever selectedRunId changes) so each gets
  // its own sequence ref rather than sharing one.
  const fetchRunsSeqRef = useRef(0);
  const fetchRuns = useCallback(async () => {
    const seq = ++fetchRunsSeqRef.current;
    try {
      const res = await fetch('/api/payroll/runs');
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to fetch runs');
      if (seq !== fetchRunsSeqRef.current) return;
      const data: RunSummary[] = json.data;
      setRuns(data);
      if (!selectedRunId && data.length > 0) setSelectedRunId(data[0].id);
    } catch (err) {
      if (seq !== fetchRunsSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Failed to load runs';
      setError(message);
      toast.error(message);
    }
  }, [selectedRunId, toast]);

  const fetchRunSeqRef = useRef(0);
  const fetchRun = useCallback(async () => {
    if (!selectedRunId) return;
    const seq = ++fetchRunSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const [runRes, compRes] = await Promise.all([
        fetch(`/api/payroll/runs/${selectedRunId}`),
        fetch('/api/masters/salary-components?limit=500'),
      ]);
      const runJson = await runRes.json().catch(() => null);
      if (!runRes.ok) throw new Error(runJson?.error ?? 'Failed to fetch run');
      if (seq !== fetchRunSeqRef.current) return;
      setRun(runJson);
      const compJson = await compRes.json();
      setComponents((compJson.data ?? []).filter((c: SalaryComponentOption) => c.type === 'earning' || c.type === 'deduction'));
      setSelectedLine(null);
    } catch (err) {
      if (seq !== fetchRunSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Failed to load run';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchRunSeqRef.current) setLoading(false);
    }
  }, [selectedRunId, toast]);

  useEffect(() => { fetchRuns(); }, [fetchRuns]);
  useEffect(() => { fetchRun(); }, [fetchRun]);

  const isEditable = run && (run.status === 'DRAFT' || run.status === 'CALCULATED');

  // Org dropdowns via the directory; "Component" lists the ad-hoc components actually used in this run
  // (a line can carry several, so it is a predicate dropdown rather than a single-value one).
  const dir = useEmployeeDirectory();
  const runLines = useMemo(() => run?.lines ?? [], [run]);
  const filterDefs = useMemo(() => {
    const used = new Map<number, string>();
    for (const l of runLines) for (const c of l.components) if (c.isAdhoc) used.set(c.salaryComponent.id, c.salaryComponent.name);
    const defs: FilterDef<PayrollLine>[] = orgFilterDefs<PayrollLine>(dir, (l) => dir.byId.get(l.employeeId));
    if (used.size > 0) {
      defs.push({
        key: 'component',
        label: 'Components',
        width: 'w-52',
        options: [...used.entries()]
          .sort((a, b) => a[1].localeCompare(b[1]))
          .map(([id, name]) => ({ value: String(id), label: name, test: (l: PayrollLine) => l.components.some((c) => c.isAdhoc && c.salaryComponent.id === id) })),
      });
    }
    return defs;
  }, [dir, runLines]);
  const f = useTableFilters(runLines, filterDefs);

  const handleAdd = async () => {
    if (!selectedLine || !componentId || !amount) return;
    const component = components.find((c) => String(c.id) === componentId);
    if (!component) return;

    setBusy(true);
    try {
      const res = await fetch(`/api/payroll/runs/${selectedRunId}/lines/${selectedLine.id}/adhoc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ salaryComponentId: Number(componentId), amount: Number(amount) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Add failed');
      toast.success(`${component.name} added for ${selectedLine.employee.firstName}`);
      setAmount('');
      setComponentId('');
      await fetchRun();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Add failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (lineId: number, row: PayrollLineComponent) => {
    if (!isEditable) return;
    setDeleteTarget(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/payroll/runs/${selectedRunId}/lines/${lineId}/adhoc?componentId=${row.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json()).error ?? 'Delete failed');
      toast.success('Entry removed');
      await fetchRun();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  const lineColumns: Column<PayrollLine>[] = [
    { key: 'employee', label: 'Employee', render: (r) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'otherEarningsTotal', label: 'Other Earnings' },
    { key: 'otherDeductionsTotal', label: 'Other Deductions' },
    {
      key: 'actions',
      label: '',
      render: (r) => (
        <button
          onClick={() => { setSelectedLine(r); setComponentId(''); setAmount(''); }}
          className="text-xs font-medium hover:underline"
          style={{ color: 'var(--primary)' }}
        >
          Manage
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Additions & Deductions"
        description="One-off earnings and deductions for a payroll run."
        actions={
          <Link
            href="/payroll/processing/salary"
            className="rounded-lg border px-4 py-2 text-sm font-medium"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
          >
            Back to Salary Processing
          </Link>
        }
      />

      <div className="flex items-center gap-2 flex-wrap">
        <div className="w-72">
          <SearchableSelect
            value={selectedRunId ?? ''}
            options={runs.map((r) => ({ value: r.id, label: `${new Date(2000, r.month - 1, 1).toLocaleString('default', { month: 'long' })} ${r.year} — ${r.status}` }))}
            onChange={(v) => setSelectedRunId(v === '' ? undefined : Number(v))}
            placeholder="Select a payroll run"
          />
        </div>
        {run && (
          <StatusBadge tone={statusTone(run.status)} size="sm" dot>
            {run.status}
          </StatusBadge>
        )}
      </div>

      {error ? (
        <div className="rounded-lg border p-4 text-sm" style={{ borderColor: 'var(--color-danger)', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>
          {error}
        </div>
      ) : !run ? (
        <div className="rounded-lg border px-4 py-8 text-center text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}>
          Select a payroll run to manage additions and deductions.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            <DataTable variant="card" columns={lineColumns} data={f.filtered} filters={f.controls} loading={loading} emptyMessage="No employees in this run yet." />
          </div>

          <SectionCard
            title={selectedLine ? (selectedLine.employee.oldEmployeeCode ? `${selectedLine.employee.oldEmployeeCode} — ${selectedLine.employee.firstName}` : selectedLine.employee.firstName) : 'Select an employee'}
          >
            <div className="space-y-4">
            {selectedLine ? (
              <>
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {selectedLine.components
                    .filter((c) => c.isAdhoc)
                    .map((c) => (
                      <div key={c.id} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--border-main)' }}>
                        <div>
                          <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{c.salaryComponent.name}</div>
                          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {c.salaryComponent.type} · {c.amount}
                          </div>
                        </div>
                        {isEditable && (
                          <Button
                            variant="danger"
                            size="xs"
                            onClick={() => setDeleteTarget({ lineId: selectedLine.id, row: c })}
                            disabled={busy}
                          >
                            Remove
                          </Button>
                        )}
                      </div>
                    ))}
                  {selectedLine.components.filter((c) => c.isAdhoc).length === 0 && (
                    <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No ad-hoc entries for this employee.</p>
                  )}
                </div>

                {isEditable ? (
                  <div className="space-y-3 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
                    <div>
                      <label className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>Component</label>
                      <div className="mt-1">
                        <SearchableSelect
                          value={componentId}
                          options={components.map((c) => ({ value: c.id, label: `${c.name} (${c.type})` }))}
                          onChange={(v) => setComponentId(String(v))}
                          placeholder="— Select component —"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>Amount</label>
                      <input
                        type="number" step="any"
                        min={0}
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="Positive amount"
                        className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                        style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
                      />
                      <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                        The sign is taken from the component type (earning/deduction).
                      </p>
                    </div>
                    <Button
                      variant="primary"
                      onClick={handleAdd}
                      disabled={busy || !componentId || !amount}
                      loading={busy}
                      className="w-full"
                    >
                      Add Entry
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    This run is {run.status}. Additions and deductions can only be edited while DRAFT or CALCULATED.
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                Click &quot;Manage&quot; on an employee to view or edit their ad-hoc additions/deductions.
              </p>
            )}
            </div>
          </SectionCard>
        </div>
      )}

      <ConfirmDialog
        title="Remove Entry"
        message={deleteTarget ? `Remove ${deleteTarget.row.salaryComponent.name} (${deleteTarget.row.amount})?` : ''}
        isOpen={deleteTarget !== null}
        onConfirm={() => { if (deleteTarget) handleDelete(deleteTarget.lineId, deleteTarget.row); }}
        onClose={() => setDeleteTarget(null)}
        confirmLabel="Remove"
      />
    </div>
  );
}

export default function AdditionsDeductionsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>}>
      <AdditionsDeductionsContent />
    </Suspense>
  );
}
