/**
 * Manual Arrears — list, create, approve, reject, and apply arrears
 * for non-revision arrear types (ALLOWANCE, DEDUCTION_REVERSAL,
 * ATTENDANCE, INCENTIVE, MANUAL — BRD §5). Approve / Reject show only to the
 * current approver (Masters > Approval Chain > Manual Arrears), never to whoever
 * added the arrear.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { DataTable, FormModal, PageHeader, Button, StatusBadge, StatusFilterTabs, useToast, useConfirm, type Column, type FieldDef, RowIconButton } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';
import { EMP_ID_LABEL } from '@/lib/employeeId';

interface Row {
  id: number;
  arrearType: string;
  amountType: string;
  amount: string;
  arrearYear: number;
  arrearMonth: number;
  description: string | null;
  status: string;
  rejectReason: string | null;
  addedBy: string | null;
  approvedBy: string | null;
  rejectedBy: string | null;
  waitingFor: string | null;
  canAct: boolean;
  appliedPayrollRunId: number | null;
  employee: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string };
  [key: string]: unknown;
}

const STATUS_TONE: Record<string, 'warning' | 'info' | 'success' | 'danger'> = {
  PENDING: 'warning', APPROVED: 'info', APPLIED: 'success', REJECTED: 'danger',
};

const columns: Column<Row>[] = [
  { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, className: 'font-medium' },
  { key: 'name', label: 'Name', sortable: true },
  { key: 'arrearType', label: 'Type', sortable: true },
  { key: 'amountType', label: 'Earning/Deduction' },
  { key: 'amount', label: 'Amount', sortable: true },
  { key: 'arrearPeriod', label: 'Period' },
  {
    key: 'status',
    label: 'Status',
    sortable: true,
    render: (r) => (
      <div className="flex flex-col items-start gap-0.5">
        <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'} dot>{r.status}</StatusBadge>
        {r.status === 'PENDING' && r.waitingFor && (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Waiting for {r.waitingFor}</span>
        )}
        {r.status === 'REJECTED' && r.rejectReason && (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{r.rejectReason}</span>
        )}
      </div>
    ),
  },
  { key: 'addedBy', label: 'Added By', sortable: true, render: (r) => r.addedBy ?? '—' },
  { key: 'decidedBy', label: 'Approved / Rejected By', render: (r) => (r.status === 'REJECTED' ? r.rejectedBy : r.approvedBy) ?? '—' },
];

interface RunOption {
  id: number;
  year: number;
  month: number;
  status: string;
}

const MONTH_NAMES = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthLabel(year: number, month: number) {
  return `${MONTH_NAMES[month]} ${year}`;
}

// Manual arrear lifecycle: PENDING -> APPROVED -> APPLIED (into a payroll run), or REJECTED.
const ARREAR_STATUSES = ['PENDING', 'APPROVED', 'APPLIED', 'REJECTED'];
const getArrearStatus = (r: Row) => r.status;
const ARREAR_TYPE_LABELS: Record<string, string> = {
  ALLOWANCE: 'Allowance Arrear',
  DEDUCTION_REVERSAL: 'Deduction Reversal',
  ATTENDANCE: 'Attendance Arrear',
  INCENTIVE: 'Incentive Arrear',
  MANUAL: 'Manual Arrear',
};
const ARREAR_FILTERS: FilterDef<Row>[] = [
  { key: 'arrearType', label: 'Arrear Types', get: (r) => r.arrearType, format: (v) => ARREAR_TYPE_LABELS[v] ?? v },
  { key: 'amountType', label: 'Earning/Deduction', get: (r) => r.amountType, format: (v) => (v === 'EARNING' ? 'Earning' : v === 'DEDUCTION' ? 'Deduction' : v) },
  { key: 'month', label: 'Months', get: (r) => r.arrearPeriod as string, format: formatMonthKey, sort: 'desc' },
];

/** Every field after the employee picker, which needs the loaded directory. */
const restFields: FieldDef[] = [
  { name: 'arrearType', label: 'Arrear Type', type: 'select', required: true, options: [
    { value: 'ALLOWANCE', label: 'Allowance Arrear' },
    { value: 'DEDUCTION_REVERSAL', label: 'Deduction Reversal' },
    { value: 'ATTENDANCE', label: 'Attendance Arrear' },
    { value: 'INCENTIVE', label: 'Incentive Arrear' },
    { value: 'MANUAL', label: 'Manual Arrear' },
  ]},
  { name: 'amountType', label: 'Amount Type', type: 'select', options: [
    { value: 'EARNING', label: 'Earning' },
    { value: 'DEDUCTION', label: 'Deduction' },
  ]},
  { name: 'amount', label: 'Amount', type: 'number', required: true },
  { name: 'arrearYear', label: 'Arrear Year', type: 'number', required: true },
  { name: 'arrearMonth', label: 'Arrear Month (1-12)', type: 'number', required: true },
  { name: 'description', label: 'Description', type: 'textarea' },
];

// A payroll run in these states is paid out / frozen; an arrear applied to it
// can no longer change. Mirrors checkPayrollRunEditable on the server (which
// also refuses once the employee's own payroll line is PROCESSED).
const CLOSED_RUN_STATUSES = new Set(['APPROVED', 'LOCKED']);

export default function ManualArrearsPage() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const [rows, setRows] = useState<Row[]>([]);
  const [runs, setRuns] = useState<RunOption[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [applyId, setApplyId] = useState<number | null>(null);
  const [editRow, setEditRow] = useState<Row | null>(null);

  const tabs = useStatusTabs(rows, getArrearStatus, { statuses: ARREAR_STATUSES, initial: 'pending' });
  const dir = useEmployeeDirectory();
  // Pick the employee by code or name — the API wants the internal id, which
  // nobody knows (typing "E089" was refused as "Please enter a number").
  const fields = useMemo<FieldDef[]>(() => [
    {
      name: 'employeeId', label: 'Employee', type: 'select', required: true, typeToSearch: true, span: 'full',
      placeholder: dir.loading ? 'Loading employees…' : 'Search by name or code',
      options: [...dir.byId.values()]
        .filter((e) => e.isActive)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((e) => ({ value: e.id, label: `${e.oldEmployeeCode?.trim() || e.employeeCode} — ${e.name}` })),
    },
    ...restFields,
  ], [dir]);
  const filterDefs = useMemo(
    () => [...orgFilterDefs<Row>(dir, (r) => dir.byId.get(r.employee.id), ['department', 'designation']), ...ARREAR_FILTERS],
    [dir],
  );
  const f = useTableFilters(tabs.filtered, filterDefs);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const [res, runsRes] = await Promise.all([fetch('/api/payroll/manual-arrears'), fetch('/api/payroll/runs')]);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to load manual arrears');
      const runsJson = await runsRes.json().catch(() => null);
      if (seq !== fetchSeqRef.current) return;
      setRuns(runsJson?.data ?? []);
      setCanManage(json.canManage === true);
      const mapped = (json.data ?? []).map((r: Record<string, unknown>) => ({
        ...r,
        employeeCode: ((r.employee as Record<string, unknown>).oldEmployeeCode as string | null) ?? '',
        name: `${(r.employee as Record<string, unknown>).firstName} ${(r.employee as Record<string, unknown>).lastName}`.trim(),
        arrearPeriod: `${r.arrearYear}-${String(r.arrearMonth).padStart(2, '0')}`,
      })) as Row[];
      setRows(mapped);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch('/api/payroll/manual-arrears', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
    });
    if (res.ok) { setModalOpen(false); fetchData(); }
    else { const j = await res.json().catch(() => ({})); toast.error(j.error ?? 'Failed'); }
  };

  const handleApprove = async (id: number) => {
    const res = await fetch(`/api/payroll/manual-arrears/${id}/approve`, { method: 'POST' });
    const j = await res.json().catch(() => ({}));
    if (res.ok) { toast.success(j.message ?? 'Approved'); fetchData(); } else toast.error(j.error ?? 'Failed to approve');
  };

  const handleReject = async (values: Record<string, string | number | boolean>) => {
    if (rejectId === null) return;
    const res = await fetch(`/api/payroll/manual-arrears/${rejectId}/reject`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: values.reason }),
    });
    const j = await res.json().catch(() => ({}));
    if (res.ok) { setRejectId(null); toast.success(j.message ?? 'Rejected'); fetchData(); } else toast.error(j.error ?? 'Failed to reject');
  };

  const runStatusById = useMemo(() => new Map(runs.map((r) => [r.id, r.status])), [runs]);
  /** Applied to a run that is still open — or not applied yet. */
  const payrollOpen = (row: Row) => {
    if (row.status !== 'APPLIED') return true;
    const runStatus = row.appliedPayrollRunId == null ? undefined : runStatusById.get(row.appliedPayrollRunId);
    return runStatus !== undefined && !CLOSED_RUN_STATUSES.has(runStatus);
  };
  const canEdit = (row: Row) => canManage && row.status !== 'REJECTED' && payrollOpen(row);
  const canDelete = (row: Row) => canManage && payrollOpen(row);

  const editInitial = useMemo(() => editRow && ({
    arrearType: editRow.arrearType,
    amountType: editRow.amountType,
    amount: Number(editRow.amount),
    arrearYear: editRow.arrearYear,
    arrearMonth: editRow.arrearMonth,
    description: editRow.description ?? '',
  }), [editRow]);

  const handleEdit = async (values: Record<string, string | number | boolean>) => {
    if (!editRow) return;
    // Same test as the server: anything but the description needs approval again.
    const valueChanged =
      Number(values.amount) !== Number(editRow.amount) ||
      values.amountType !== editRow.amountType ||
      values.arrearType !== editRow.arrearType ||
      Number(values.arrearYear) !== editRow.arrearYear ||
      Number(values.arrearMonth) !== editRow.arrearMonth;
    if (valueChanged && editRow.status === 'APPLIED') {
      const run = runs.find((r) => r.id === editRow.appliedPayrollRunId);
      const ok = await confirm({
        title: 'Take out of payroll?',
        message: `This arrear is in the ${run ? monthLabel(run.year, run.month) : ''} payroll run. Saving the change takes it out of that run and sends it back for approval — it has to be applied again after approval.`,
        confirmLabel: 'Save and send for approval',
      });
      if (!ok) return;
    }
    const res = await fetch(`/api/payroll/manual-arrears/${editRow.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
    });
    const j = await res.json().catch(() => ({}));
    if (res.ok) {
      toast.success(
        j.removedFromPayroll
          ? 'Arrear taken out of payroll and sent back for approval'
          : j.sentForApproval
          ? 'Arrear updated and sent back for approval'
          : editRow.status === 'APPLIED' ? 'Arrear updated in the payroll run' : 'Arrear updated',
      );
      setEditRow(null);
      fetchData();
    } else toast.error(j.error ?? 'Failed to update');
  };

  const handleDelete = async (row: Row) => {
    const applied = row.status === 'APPLIED';
    const ok = await confirm({
      title: 'Delete arrear?',
      message: `This removes ${row.name as string}'s arrear of ${row.amount}${applied ? ' and takes it out of the payroll run' : ''}. This cannot be undone.`,
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/payroll/manual-arrears/${row.id}`, { method: 'DELETE' });
    const j = await res.json().catch(() => ({}));
    if (res.ok) {
      toast.success(applied ? 'Arrear deleted and removed from the payroll run' : 'Arrear deleted');
      fetchData();
    } else toast.error(j.error ?? 'Failed to delete');
  };

  const editableRuns = runs.filter((r) => r.status === 'DRAFT' || r.status === 'CALCULATED');

  const applyFields: FieldDef[] = [
    { name: 'payrollRunId', label: 'Target Payroll Run', type: 'select', required: true, options: editableRuns.map((r) => ({ value: r.id, label: `${monthLabel(r.year, r.month)} (${r.status})` })) },
  ];

  const handleApply = async (values: Record<string, string | number | boolean>) => {
    if (applyId === null) return;
    const res = await fetch(`/api/payroll/manual-arrears/${applyId}/apply`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ payrollRunId: Number(values.payrollRunId) }),
    });
    if (res.ok) { setApplyId(null); fetchData(); } else { const j = await res.json().catch(() => ({})); toast.error(j.error ?? 'Failed to apply'); }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manual Arrears"
        description="Non-revision arrears: allowance, deduction reversal, attendance, incentive, manual."
        actions={canManage ? <Button variant="primary" onClick={() => setModalOpen(true)}>Add Arrear</Button> : undefined}
      />
      {loading ? <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div> : error ? (
        <div className="rounded-lg border p-4 text-sm" style={{ borderColor: 'var(--color-danger)', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>
          {error}
        </div>
      ) : (
        <>
        <StatusFilterTabs tabs={tabs} />
        <DataTable
          variant="card"
          data={f.filtered}
          columns={columns}
          filters={f.controls}
          emptyMessage={tabs.value ? `No ${tabs.value} manual arrears` : 'No manual arrears'}
          renderRowActions={(row) => (
            <div className="flex items-center gap-2">
              {canEdit(row) && <RowIconButton kind="edit" label="Edit arrear" onClick={() => setEditRow(row)} />}
              {canDelete(row) && <RowIconButton kind="delete" label="Delete arrear" onClick={() => handleDelete(row)} />}
              {row.status === 'APPLIED' && canManage && !payrollOpen(row) && (
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Payroll locked</span>
              )}
              {row.status === 'PENDING' && row.canAct && (
                <>
                  <RowIconButton kind="approve" onClick={() => handleApprove(row.id)} />
                  <RowIconButton kind="reject" onClick={() => setRejectId(row.id)} />
                </>
              )}
              {row.status === 'APPROVED' && canManage && (
                <Button variant="primary" size="xs" onClick={() => setApplyId(row.id)}>Apply to Run</Button>
              )}
            </div>
          )}
        />
        </>
      )}
      <FormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} title="Add Manual Arrear" fields={fields} onSubmit={handleSubmit} />
      <FormModal
        isOpen={editRow !== null}
        onClose={() => setEditRow(null)}
        title={editRow ? `Edit Arrear — ${editRow.name as string}` : 'Edit Arrear'}
        fields={restFields}
        initialValues={editInitial ?? undefined}
        onSubmit={handleEdit}
        submitLabel="Save"
      />
      <FormModal
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        title="Reject Manual Arrear"
        fields={[{ name: 'reason', label: 'Rejection Reason', type: 'textarea', required: true }]}
        onSubmit={handleReject}
        submitLabel="Reject"
      />
      <FormModal
        isOpen={applyId !== null}
        onClose={() => setApplyId(null)}
        title="Apply to Payroll Run"
        fields={applyFields}
        onSubmit={handleApply}
        submitLabel="Apply"
      />
    </div>
  );
}
