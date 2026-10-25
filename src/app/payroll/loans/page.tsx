/**
 * Loans — list all loans for the company, approve/reject pending ones,
 * disburse approved ones, and view loan statements.
 */

'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { DataTable, FormModal, PageHeader, Button, StatusBadge, StatusFilterTabs, statusTone, useToast, type Column, type FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';

interface EmployeeOption {
  id: number;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
}

interface LoanTypeOption {
  id: number;
  code: string;
  name: string;
  minAmount: string | null;
  maxAmount: string | null;
  /** Salary-advance cap: max % of the employee's monthly net salary. */
  maxPercentOfNetSalary?: string | null;
}

const MONTH_OPTIONS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  .map((label, i) => ({ value: i + 1, label }));

const todayIso = () => new Date().toISOString().slice(0, 10);

const inr = (v: number) => v.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

/** Same EMI formula as generateInstallmentSchedule (lib/loanCalculation.ts),
 * which can't be imported here — that module pulls in Prisma. */
function computeEmi(principal: number, annualRate: number, tenure: number): number {
  if (!(principal > 0) || !(tenure >= 1)) return 0;
  const r = annualRate / 12 / 100;
  const emi = r > 0 ? (principal * r * Math.pow(1 + r, tenure)) / (Math.pow(1 + r, tenure) - 1) : principal / tenure;
  return Number(emi.toFixed(2));
}

interface Loan {
  id: number;
  code: string;
  principal: string;
  interestRate: string;
  tenureMonths: number;
  installmentAmount: string;
  status: string;
  outstandingBalance: string;
  installmentsPaid: number;
  disbursementDate: string;
  employeeId?: number;
  employee: { oldEmployeeCode: string | null; firstName: string; lastName: string };
  loanType: { code: string; name: string };
  employeeCode?: string;
  employeeName?: string;
  [key: string]: unknown;
}

const columns: Column<Loan>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  {
    key: 'employeeCode', label: 'Employee', sortable: true,
    render: (r) => [r.employeeCode, r.employeeName].filter(Boolean).join(' — '),
  },
  { key: 'loanType', label: 'Type' },
  { key: 'principal', label: 'Principal', sortable: true },
  { key: 'installmentAmount', label: 'EMI' },
  { key: 'tenureMonths', label: 'Tenure' },
  { key: 'outstandingBalance', label: 'Outstanding', sortable: true },
  { key: 'installmentsPaid', label: 'Paid' },
  { key: 'status', label: 'Status', sortable: true, render: (r) => <StatusBadge tone={r.status === 'active' ? 'info' : statusTone(r.status)}>{r.status.replace('_', ' ')}</StatusBadge> },
];

// Loan lifecycle: requested -> approved -> disbursed (active) -> closed, or rejected / written off.
const LOAN_STATUSES = ['pending', 'approved', 'rejected', 'active', 'closed', 'written_off'];
const LOAN_TONES = { active: 'default', closed: 'neutral', written_off: 'neutral' } as const;
const getLoanStatus = (l: Loan) => l.status;
// fetchData flattens loanType to its code string.
const LOAN_TYPE_DEF: FilterDef<Loan> = { key: 'loanType', label: 'Loan Types', get: (l) => String(l.loanType) };

export default function LoansPage() {
  const toast = useToast();
  const [records, setRecords] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [disburseId, setDisburseId] = useState<number | null>(null);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [loanTypes, setLoanTypes] = useState<LoanTypeOption[]>([]);

  const tabs = useStatusTabs(records, getLoanStatus, { statuses: LOAN_STATUSES, tones: LOAN_TONES, labels: { active: 'Active (Disbursed)' } });
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo(() => [LOAN_TYPE_DEF, ...orgFilterDefs<Loan>(dir, (l) => (l.employeeId ? dir.byId.get(l.employeeId) : undefined))], [dir]);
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
      const res = await fetch('/api/payroll/loans');
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to fetch');
      if (seq !== fetchSeqRef.current) return;
      const mapped = (json.data ?? []).map((l: Record<string, unknown>) => ({
        ...l,
        employeeCode: ((l.employee as Record<string, unknown>).oldEmployeeCode as string | null) ?? '',
        employeeName: `${(l.employee as Record<string, unknown>).firstName} ${(l.employee as Record<string, unknown>).lastName}`.trim(),
        loanType: `${(l.loanType as Record<string, unknown>).code}`,
      })) as Loan[];
      setRecords(mapped);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Pickers for the Add Loan form — loaded once, not on every table refresh.
  useEffect(() => {
    fetch('/api/employees?limit=5000')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json: { data: EmployeeOption[] }) => setEmployees(json.data ?? []))
      .catch(() => {});
    fetch('/api/workforce/my-loans/types')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json: { data: LoanTypeOption[] }) => setLoanTypes(json.data ?? []))
      .catch(() => {});
  }, []);

  const addFields: FieldDef[] = [
    {
      name: 'employeeId', label: 'Employee', type: 'select', required: true, typeToSearch: true, span: 'full',
      placeholder: 'Search by name or code',
      options: employees.map((e) => ({
        value: e.id,
        label: `${e.oldEmployeeCode ? `${e.oldEmployeeCode} — ` : ''}${`${e.firstName} ${e.lastName}`.trim()}`,
      })),
    },
    {
      name: 'loanTypeId', label: 'Loan Type', type: 'select', required: true, span: 'full',
      options: loanTypes.map((t) => {
        const pct = t.maxPercentOfNetSalary ? `up to ${Number(t.maxPercentOfNetSalary)}% of net salary` : null;
        const max = t.maxAmount ? inr(Number(t.maxAmount)) : pct ?? 'no limit';
        const range = t.minAmount || t.maxAmount || pct ? `${t.minAmount ? inr(Number(t.minAmount)) : '0'} – ${max}` : null;
        return { value: t.id, label: range ? `${t.name} (${range}${t.maxAmount && pct ? `, ${pct}` : ''})` : t.name };
      }),
    },
    { name: 'principal', label: 'Principal Amount (₹)', type: 'number', required: true, min: 1, step: '0.01' },
    { name: 'interestRate', label: 'Interest Rate (% p.a.)', type: 'number', min: 0, max: 100, step: '0.01', defaultValue: 0, helpText: '0 = interest-free' },
    { name: 'tenureMonths', label: 'Tenure (months)', type: 'number', required: true, min: 1, step: '1' },
    {
      name: 'installmentAmount', label: 'EMI (₹)', type: 'number', required: true, helpText: 'Calculated from principal, rate and tenure',
      compute: (v) => computeEmi(Number(v.principal), Number(v.interestRate) || 0, Number(v.tenureMonths)),
    },
    { name: 'disbursementDate', label: 'Disbursement Date', type: 'date', required: true, defaultValue: todayIso() },
    { name: 'firstDeductionMonth', label: 'First Deduction Month', type: 'select', options: MONTH_OPTIONS, requiredIf: (v) => !!v.firstDeductionYear, helpText: 'Leave blank to start the month after disbursement' },
    { name: 'firstDeductionYear', label: 'First Deduction Year', type: 'number', min: 2000, max: 2100, step: '1', requiredIf: (v) => !!v.firstDeductionMonth },
    { name: 'remarks', label: 'Remarks', type: 'textarea', maxLength: 500 },
  ];

  const handleAdd = async (values: Record<string, string | number | boolean>) => {
    const num = (v: unknown) => (v === '' || v === undefined || v === null ? undefined : Number(v));
    const body = {
      employeeId: num(values.employeeId),
      loanTypeId: num(values.loanTypeId),
      // Loan.code is NOT NULL (NVarChar 20) but the API takes it from the client.
      code: `LN-${Date.now().toString(36).toUpperCase()}`,
      principal: num(values.principal),
      interestRate: num(values.interestRate) ?? 0,
      tenureMonths: num(values.tenureMonths),
      installmentAmount: num(values.installmentAmount),
      disbursementDate: values.disbursementDate,
      // Both or neither — the schedule ignores a month without a year.
      ...(values.firstDeductionMonth && values.firstDeductionYear
        ? { firstDeductionMonth: num(values.firstDeductionMonth), firstDeductionYear: num(values.firstDeductionYear) }
        : {}),
      ...(values.remarks ? { remarks: String(values.remarks) } : {}),
    };
    const res = await fetch('/api/payroll/loans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      throw new Error(json?.error ?? 'Failed to add loan');
    }
    toast.success('Loan added — pending approval');
    fetchData();
  };

  const handleApprove = async (id: number) => {
    const res = await fetch(`/api/payroll/loans/${id}/approve`, { method: 'POST' });
    if (res.ok) fetchData();
    else toast.error('Failed to approve');
  };

  const handleReject = async (values: Record<string, string | number | boolean>) => {
    if (rejectId === null) return;
    const res = await fetch(`/api/payroll/loans/${rejectId}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rejectionReason: values.reason }),
    });
    if (res.ok) { setRejectId(null); fetchData(); }
    else toast.error('Failed to reject');
  };

  const disburseFields: FieldDef[] = [
    { name: 'disbursementReference', label: 'Disbursement Reference (cheque/UTR)', type: 'text' },
  ];

  const handleDisburse = async (values: Record<string, string | number | boolean>) => {
    if (!disburseId) return;
    const res = await fetch(`/api/payroll/loans/${disburseId}/disburse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ disbursementReference: values.disbursementReference || undefined }),
    });
    if (res.ok) {
      setDisburseId(null);
      fetchData();
    } else {
      toast.error('Failed to disburse');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Loans & Advances"
        description="Manage employee loans — approve, disburse, and track repayments."
        actions={<Button variant="primary" onClick={() => setAddOpen(true)}>Add Loan</Button>}
      />

      {loading ? (
        <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>
      ) : error ? (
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
          emptyMessage={tabs.value ? `No ${tabs.value.replace('_', ' ')} loans` : 'No loans found'}
          renderRowActions={(row) => (
            <div className="flex gap-2">
              {row.status === 'pending' && (
                <>
                  <Button variant="success" size="xs" onClick={() => handleApprove(row.id)}>Approve</Button>
                  <Button variant="danger" size="xs" onClick={() => setRejectId(row.id)}>Reject</Button>
                </>
              )}
              {row.status === 'approved' && (
                <Button variant="primary" size="xs" onClick={() => setDisburseId(row.id)}>Disburse</Button>
              )}
              {(row.status === 'active' || row.status === 'closed') && (
                <a
                  href={`/api/payroll/loans/${row.id}/statement`}
                  target="_blank"
                  className="rounded px-2 py-1 text-xs font-medium"
                  style={{ color: 'var(--primary)' }}
                >
                  Statement
                </a>
              )}
            </div>
          )}
        />
        </>
      )}

      <FormModal
        isOpen={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Loan"
        layout="two-column"
        fields={addFields}
        onSubmit={handleAdd}
        submitLabel="Add Loan"
      />
      <FormModal
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        title="Reject Loan"
        fields={[{ name: 'reason', label: 'Rejection Reason', type: 'textarea', required: true }]}
        onSubmit={handleReject}
        submitLabel="Reject"
      />
      <FormModal
        isOpen={disburseId !== null}
        onClose={() => setDisburseId(null)}
        title="Disburse Loan"
        fields={disburseFields}
        onSubmit={handleDisburse}
        submitLabel="Disburse"
      />
    </div>
  );
}
