/**
 * Loans — list all loans for the company, approve/reject pending ones,
 * disburse approved ones, and view loan statements.
 */

'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { DataTable, FormModal, PageHeader, Button, useToast, type Column, type FieldDef } from '@/components/ui';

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
  employee: { oldEmployeeCode: string | null; firstName: string; lastName: string };
  loanType: { code: string; name: string };
  [key: string]: unknown;
}

const columns: Column<Loan>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'employeeCode', label: 'Employee', sortable: true },
  { key: 'loanType', label: 'Type' },
  { key: 'principal', label: 'Principal', sortable: true },
  { key: 'installmentAmount', label: 'EMI' },
  { key: 'tenureMonths', label: 'Tenure' },
  { key: 'outstandingBalance', label: 'Outstanding', sortable: true },
  { key: 'installmentsPaid', label: 'Paid' },
  { key: 'status', label: 'Status', sortable: true },
];

export default function LoansPage() {
  const toast = useToast();
  const [records, setRecords] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [disburseId, setDisburseId] = useState<number | null>(null);
  const [rejectId, setRejectId] = useState<number | null>(null);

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
      />

      {loading ? (
        <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</div>
      ) : error ? (
        <div className="rounded-lg border p-4 text-sm" style={{ borderColor: 'var(--color-danger)', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>
          {error}
        </div>
      ) : (
        <DataTable
          variant="card"
          data={records}
          columns={columns}
          emptyMessage="No loans found"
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
      )}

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
