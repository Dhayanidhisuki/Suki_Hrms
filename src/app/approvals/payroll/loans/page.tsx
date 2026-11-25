/**
 * Loan Approval — loan requests (raised by HR on Payroll > Loans or by the
 * employee from ESS > My Loans). Opens on the Pending tab; open a row to
 * review the terms and repayment schedule, then approve or reject. Approved
 * and rejected requests stay viewable on their own tabs (read-only).
 * "Apply Loan" raises a request for an employee — a reporting manager for
 * their team, HR / admin for anyone (optionally approving it right away).
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, ApprovalActions, Button, ConfirmDialog, DataTable, FormModal, OverlayModal, PageHeader, StatusBadge, StatusFilterTabs, statusTone, useToast, type Column, type FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';
import ApplyLoanOnBehalfModal, { fetchOnBehalfOptions, type OnBehalfOptions } from '@/components/loans/ApplyLoanOnBehalfModal';

interface PendingLoan {
  id: number;
  code: string;
  status: string;
  principal: string;
  interestRate: string;
  tenureMonths: number;
  installmentAmount: string;
  disbursementDate: string;
  firstDeductionMonth: number | null;
  firstDeductionYear: number | null;
  remarks: string | null;
  createdAt: string;
  employee: { oldEmployeeCode: string | null; firstName: string; lastName: string };
  loanType: { code: string; name: string };
}

// Only the approval-stage outcomes get tabs; active/closed loans (disbursed) are still counted under All.
const APPROVAL_STATUSES = ['pending', 'approved', 'rejected'];
const getLoanStatus = (l: PendingLoan) => l.status;

// Department / Designation / Employee Type come from the employee directory;
// Loan Type and Month (of the request) come from the row.
const loanOrg = (dir: EmployeeDirectory, l: PendingLoan) => (l.employee.oldEmployeeCode ? dir.byCode.get(l.employee.oldEmployeeCode) : undefined);
const LOAN_FILTERS: FilterDef<PendingLoan>[] = [
  { key: 'loanType', label: 'Loan Types', get: (l) => l.loanType.name },
  { key: 'month', label: 'Months', get: (l) => monthKey(l.createdAt), format: formatMonthKey, sort: 'desc' },
];

const inr = (v: string | number) => Number(v).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const fmtDate = (v: string) => new Date(v).toLocaleDateString('en-IN', { timeZone: 'UTC' });
const monthYear = (d: Date) => d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const fullName = (l: PendingLoan) => `${l.employee.firstName} ${l.employee.lastName}`.trim();

/** Deduction months for the review modal — first one is the explicit month/year
 * if set, otherwise the month after disbursement (same rule as the schedule
 * the server builds on disbursal). Amounts are the flat EMI; the last month
 * absorbs rounding so the preview sums to EMI × tenure. */
function schedulePreview(l: PendingLoan): { n: number; due: string; amount: number }[] {
  const disb = new Date(l.disbursementDate);
  const [year, month] = l.firstDeductionMonth && l.firstDeductionYear
    ? [l.firstDeductionYear, l.firstDeductionMonth - 1]
    : [disb.getUTCFullYear(), disb.getUTCMonth() + 1];
  const emi = Number(l.installmentAmount);
  return Array.from({ length: l.tenureMonths }, (_, i) => ({
    n: i + 1,
    due: monthYear(new Date(Date.UTC(year, month + i, 1))),
    amount: emi,
  }));
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</div>
      <div className="mt-0.5 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{value}</div>
    </div>
  );
}

export default function LoanApprovalPage() {
  const toast = useToast();
  const [rows, setRows] = useState<PendingLoan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reviewId, setReviewId] = useState<number | null>(null);
  const [approveId, setApproveId] = useState<number | null>(null);
  const [rejectId, setRejectId] = useState<number | null>(null);

  const tabs = useStatusTabs(rows, getLoanStatus, { statuses: APPROVAL_STATUSES, initial: 'pending', includeUnknown: false });
  const f = useApprovalFilters(tabs.filtered, loanOrg, LOAN_FILTERS);
  const waiting = useWaitingManagers('LOAN', rows);

  // "Apply Loan": who this login may apply for (hidden when nobody).
  const [applyOpen, setApplyOpen] = useState(false);
  const [onBehalf, setOnBehalf] = useState<OnBehalfOptions | null>(null);
  // Loans someone raised on the employee's behalf → who raised them.
  const [raisedBy, setRaisedBy] = useState<Record<number, string>>({});
  useEffect(() => {
    void fetchOnBehalfOptions().then(setOnBehalf);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/payroll/loans');
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to load loan requests');
      setRows(json.data ?? []);
      setError(null);
      const ann = await fetch('/api/payroll/loans/on-behalf?view=annotations').then((r) => (r.ok ? r.json() : null)).catch(() => null);
      setRaisedBy(ann?.raisedBy ?? {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load loan requests');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const approve = async (id: number) => {
    const res = await fetch(`/api/payroll/loans/${id}/approve`, { method: 'POST' });
    const json = await res.json().catch(() => null);
    if (!res.ok) { toast.error(json?.error ?? 'Failed to approve'); return; }
    toast.success('Loan approved — ready to disburse from Payroll > Loans');
    setReviewId(null);
    void load();
  };

  const reject = async (id: number, values: Record<string, string | number | boolean>) => {
    const res = await fetch(`/api/payroll/loans/${id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rejectionReason: values.reason }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      throw new Error(json?.error ?? 'Failed to reject');
    }
    toast.success('Loan rejected');
    setReviewId(null);
    void load();
  };

  const columns: Column<PendingLoan>[] = [
    { key: 'code', label: 'Request', className: 'font-medium' },
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <div>
          <div>{[r.employee.oldEmployeeCode, fullName(r)].filter(Boolean).join(' — ')}</div>
          {raisedBy[r.id] && <div className="text-[11px] text-[var(--text-muted)]">Raised by {raisedBy[r.id]}</div>}
        </div>
      ),
    },
    { key: 'loanType', label: 'Type', render: (r) => r.loanType.name },
    { key: 'principal', label: 'Amount', numeric: true, render: (r) => inr(r.principal), numericValue: (r) => Number(r.principal) },
    { key: 'installmentAmount', label: 'EMI', numeric: true, render: (r) => inr(r.installmentAmount), numericValue: (r) => Number(r.installmentAmount) },
    { key: 'tenureMonths', label: 'Tenure', render: (r) => `${r.tenureMonths} mo` },
    { key: 'createdAt', label: 'Requested', render: (r) => fmtDate(r.createdAt) },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <div>
          <StatusBadge tone={r.status === 'active' ? 'info' : statusTone(r.status)}>{r.status.replace(/_/g, ' ')}</StatusBadge>
          <WaitingManagerNote row={waiting.get(r.id)} />
        </div>
      ),
    },
  ];

  const review = rows.find((r) => r.id === reviewId) ?? null;
  const rejectFields: FieldDef[] = [{ name: 'reason', label: 'Rejection Reason', type: 'textarea', required: true }];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Approvals"
        title="Loan Approval"
        description="Review pending loan and advance requests. Approved loans are disbursed from Payroll > Loans."
        actions={
          onBehalf?.employees.length ? (
            <Button variant="primary" onClick={() => setApplyOpen(true)}>
              Apply Loan
            </Button>
          ) : undefined
        }
      />

      <ApplyLoanOnBehalfModal open={applyOpen} onClose={() => setApplyOpen(false)} onCreated={() => void load()} options={onBehalf} />

      {error && <Alert tone="danger">{error}</Alert>}

      <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <StatusFilterTabs tabs={tabs} className="" />
        {f.controls}
      </div>
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? 'No loan requests match the filters.' : tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} loan requests.` : 'No loan requests.'}
        onRowClick={(r) => setReviewId(r.id)}
        renderRowActions={(r) => r.status === 'pending' ? (
          <ApprovalActions onApprove={() => setApproveId(r.id)} onReject={() => setRejectId(r.id)} />
        ) : null}
      />
      </div>

      <OverlayModal
        open={review !== null}
        onClose={() => setReviewId(null)}
        title={review ? `Loan request ${review.code}` : 'Loan request'}
        subtitle={review ? `${fullName(review)} · ${review.loanType.name}` : undefined}
        size="lg"
        footer={review && (
          <>
            <Button variant="secondary" onClick={() => setReviewId(null)}>Close</Button>
            {review.status === 'pending' && (
              <>
                <Button variant="danger" onClick={() => setRejectId(review.id)}>Reject</Button>
                <Button variant="success" onClick={() => setApproveId(review.id)}>Approve</Button>
              </>
            )}
          </>
        )}
      >
        {review && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Detail label="Employee" value={[review.employee.oldEmployeeCode, fullName(review)].filter(Boolean).join(' — ')} />
              <Detail label="Loan type" value={review.loanType.name} />
              <Detail label="Principal" value={inr(review.principal)} />
              <Detail label="Interest rate" value={Number(review.interestRate) > 0 ? `${Number(review.interestRate)}% p.a.` : 'Interest-free'} />
              <Detail label="Tenure" value={`${review.tenureMonths} months`} />
              <Detail label="EMI" value={inr(review.installmentAmount)} />
              <Detail label="Disbursement date" value={fmtDate(review.disbursementDate)} />
              <Detail label="Requested on" value={fmtDate(review.createdAt)} />
              <Detail label="Total repayable" value={inr(Number(review.installmentAmount) * review.tenureMonths)} />
            </div>
            {review.remarks && <Detail label="Remarks" value={review.remarks} />}
            <div>
              <div className="mb-2 text-xs font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Repayment schedule (preview)</div>
              <div className="max-h-56 overflow-y-auto rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left" style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Deduction month</th>
                      <th className="px-3 py-2 text-right">EMI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedulePreview(review).map((s) => (
                      <tr key={s.n} style={{ borderTop: '1px solid var(--border-main)' }}>
                        <td className="px-3 py-1.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>{s.n}</td>
                        <td className="px-3 py-1.5" style={{ color: 'var(--text-primary)' }}>{s.due}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(s.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </OverlayModal>

      <ConfirmDialog
        isOpen={approveId !== null}
        title="Approve Loan"
        message="Approve this loan request? It moves to Approved and can then be disbursed from Payroll > Loans."
        confirmLabel="Approve"
        tone="success"
        onConfirm={() => { if (approveId !== null) void approve(approveId); setApproveId(null); }}
        onClose={() => setApproveId(null)}
      />
      <FormModal
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        title="Reject Loan"
        fields={rejectFields}
        onSubmit={async (values) => { if (rejectId !== null) await reject(rejectId, values); }}
        submitLabel="Reject"
      />
    </div>
  );
}
