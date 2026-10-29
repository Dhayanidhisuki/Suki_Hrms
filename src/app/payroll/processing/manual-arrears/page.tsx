/**
 * Manual Arrears — list, create, approve, reject, and apply arrears
 * for non-revision arrear types (ALLOWANCE, DEDUCTION_REVERSAL,
 * ATTENDANCE, INCENTIVE, MANUAL — BRD §5).
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { DataTable, FormModal, PageHeader, Button, StatusFilterTabs, useToast, type Column, type FieldDef } from '@/components/ui';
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
  employee: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string };
  [key: string]: unknown;
}

const columns: Column<Row>[] = [
  { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, className: 'font-medium' },
  { key: 'name', label: 'Name', sortable: true },
  { key: 'arrearType', label: 'Type', sortable: true },
  { key: 'amountType', label: 'Earning/Deduction' },
  { key: 'amount', label: 'Amount', sortable: true },
  { key: 'arrearPeriod', label: 'Period' },
  { key: 'status', label: 'Status', sortable: true },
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

const fields: FieldDef[] = [
  { name: 'employeeId', label: 'Employee ID', type: 'number', required: true },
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

export default function ManualArrearsPage() {
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [runs, setRuns] = useState<RunOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [applyId, setApplyId] = useState<number | null>(null);

  const tabs = useStatusTabs(rows, getArrearStatus, { statuses: ARREAR_STATUSES, initial: 'pending' });
  const dir = useEmployeeDirectory();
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
    if (res.ok) fetchData(); else toast.error('Failed to approve');
  };

  const handleReject = async (values: Record<string, string | number | boolean>) => {
    if (rejectId === null) return;
    const res = await fetch(`/api/payroll/manual-arrears/${rejectId}/reject`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: values.reason }),
    });
    if (res.ok) { setRejectId(null); fetchData(); } else toast.error('Failed to reject');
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
        actions={<Button variant="primary" onClick={() => setModalOpen(true)}>Add Arrear</Button>}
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
            <div className="flex gap-2">
              {row.status === 'PENDING' && (
                <>
                  <Button variant="success" size="xs" onClick={() => handleApprove(row.id)}>Approve</Button>
                  <Button variant="danger" size="xs" onClick={() => setRejectId(row.id)}>Reject</Button>
                </>
              )}
              {row.status === 'APPROVED' && (
                <Button variant="primary" size="xs" onClick={() => setApplyId(row.id)}>Apply to Run</Button>
              )}
              {row.status === 'APPLIED' && <span className="text-xs" style={{ color: 'var(--color-success)' }}>Applied</span>}
              {row.status === 'REJECTED' && <span className="text-xs" style={{ color: 'var(--color-danger)' }}>Rejected</span>}
            </div>
          )}
        />
        </>
      )}
      <FormModal isOpen={modalOpen} onClose={() => setModalOpen(false)} title="Add Manual Arrear" fields={fields} onSubmit={handleSubmit} />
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
