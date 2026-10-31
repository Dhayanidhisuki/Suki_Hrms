/**
 * Payroll > Processing > Leave Encashment — the HR counterpart to ESS >
 * Leave Encashment: a per-employee encashment calculator (config-driven
 * estimate over /api/payroll/leave-encashment) plus the decision queue for
 * employee-submitted requests (approve → queue → payroll; reject w/ reason).
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Button, ConfirmDialog, DataTable, FormModal, PageHeader, SearchableSelect,
  SectionCard, Spinner, StatusBadge, StatusPillTabs, statusTone, useToast,
  type Column,
} from '@/components/ui';
import { fetchEmployeeRefs, type EmployeeRef } from '@/lib/employee-form-fields';
import { inr } from '@/lib/payrollSummaryTypes';
import { formatDate } from '@/lib/format-date';
import { EMP_ID_LABEL, empId } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

interface CalcResult {
  employeeId: number;
  encashDays: number;
  perDaySalary: number;
  encashmentAmount: number;
  totalAvailableDays?: number;
  basisDetail?: string;
}

interface EncashRequest {
  id: number;
  employeeCode: string | null;
  oldEmployeeCode?: string | null;
  employeeName: string | null;
  leaveType: string | null;
  leaveYear: string;
  daysRequested: number;
  daysApproved: number | null;
  estimatedAmount: number | null;
  finalAmount: number | null;
  status: string;
  requestedAt: string;
  remark: string | null;
}

const OPEN_TABS = [
  { value: 'open', label: 'Open' },
  { value: 'SUBMITTED', label: 'Submitted' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'QUEUED_FOR_PAYROLL', label: 'Queued' },
  { value: 'PAID', label: 'Paid' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'LAPSED_ON_EXIT', label: 'Lapsed on Exit' },
  { value: 'all', label: 'All' },
];

export default function LeaveEncashmentProcessingPage() {
  const toast = useToast();
  const [employees, setEmployees] = useState<EmployeeRef[]>([]);
  const [calcEmpId, setCalcEmpId] = useState<number | ''>('');
  const [calcDays, setCalcDays] = useState('');
  const [calc, setCalc] = useState<CalcResult | null>(null);
  const [calcLoading, setCalcLoading] = useState(false);

  const [statusTab, setStatusTab] = usePersistedState('statusTab', 'open');
  const [rows, setRows] = useState<EncashRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [approveTarget, setApproveTarget] = useState<EncashRequest | null>(null);
  const [queueTarget, setQueueTarget] = useState<EncashRequest | null>(null);
  const [rejectTarget, setRejectTarget] = useState<EncashRequest | null>(null);

  useEffect(() => {
    fetchEmployeeRefs().then(setEmployees);
  }, []);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/payroll/leave-encashment/requests?status=${statusTab}&limit=200`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load requests');
      }
      const j = await res.json();
      setRows(j.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load requests');
    } finally {
      setLoading(false);
    }
  }, [statusTab, toast]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  async function runCalc() {
    if (!calcEmpId) return;
    setCalcLoading(true);
    try {
      const res = await fetch(`/api/payroll/leave-encashment?employeeId=${calcEmpId}${calcDays ? `&days=${calcDays}` : ''}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Calculation failed');
      setCalc(j);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Calculation failed');
      setCalc(null);
    } finally {
      setCalcLoading(false);
    }
  }

  async function decide(id: number, action: string, extra?: Record<string, unknown>) {
    const res = await fetch(`/api/payroll/leave-encashment/requests/${id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...extra }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error ?? `Failed to ${action}`);
    toast.success(`Request #${id} ${action === 'approve' ? 'approved' : action === 'queue' ? 'queued for payroll' : 'rejected'}.`);
    setApproveTarget(null);
    setQueueTarget(null);
    setRejectTarget(null);
    void loadRequests();
  }

  const columns = useMemo<Column<EncashRequest>[]>(() => [
    { key: 'employeeCode', label: EMP_ID_LABEL, render: (r) => <span className="font-mono text-xs">{empId(r) || '—'}</span> },
    { key: 'employeeName', label: 'Employee', render: (r) => r.employeeName ?? '—' },
    { key: 'leaveType', label: 'Leave Type', render: (r) => r.leaveType ?? '—' },
    { key: 'leaveYear', label: 'Year' },
    { key: 'daysRequested', label: 'Days Req.', numeric: true, numericValue: (r) => r.daysRequested },
    { key: 'daysApproved', label: 'Days Apr.', numeric: true, numericValue: (r) => r.daysApproved ?? 0, render: (r) => (r.daysApproved ?? '—') },
    { key: 'estimatedAmount', label: 'Est. Amount', numeric: true, numericValue: (r) => r.estimatedAmount ?? 0, render: (r) => (r.estimatedAmount !== null ? inr(r.estimatedAmount) : '—') },
    { key: 'finalAmount', label: 'Final', numeric: true, numericValue: (r) => r.finalAmount ?? 0, render: (r) => (r.finalAmount !== null ? inr(r.finalAmount) : '—') },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status.toLowerCase())}>{r.status}</StatusBadge> },
    { key: 'requestedAt', label: 'Requested', render: (r) => formatDate(r.requestedAt) },
    {
      key: 'actions', label: '',
      render: (r) => (
        <div className="flex gap-2">
          {r.status === 'SUBMITTED' && (
            <>
              <Button size="sm" variant="primary" onClick={() => setApproveTarget(r)}>Approve</Button>
              <Button size="sm" variant="danger" onClick={() => setRejectTarget(r)}>Reject</Button>
            </>
          )}
          {r.status === 'APPROVED' && (
            <Button size="sm" variant="secondary" onClick={() => setQueueTarget(r)}>Queue to Payroll</Button>
          )}
        </div>
      ),
    },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Payroll · Processing"
        title="Leave Encashment"
        description="Estimate encashment for an employee and decide the requests employees raised from ESS."
      />

      <SectionCard title="Encashment Calculator" description="Estimate over the company's Leave Encashment Config — no request is created.">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-72">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Employee</div>
            <SearchableSelect
              options={employees.map((e) => ({ label: `${e.firstName} ${e.lastName} (${empId(e)})`, value: e.id }))}
              value={calcEmpId}
              onChange={(v) => setCalcEmpId(v === '' ? '' : Number(v))}
              placeholder="Select employee…"
            />
          </div>
          <div className="w-32">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Days</div>
            <input
              type="number" min={0} step="0.5" className="form-control"
              placeholder="All available"
              value={calcDays}
              onChange={(e) => setCalcDays(e.target.value)}
            />
          </div>
          <Button variant="primary" onClick={runCalc} loading={calcLoading} disabled={!calcEmpId}>
            Calculate
          </Button>
        </div>

        {calc && (
          <div className="mt-4 grid grid-cols-2 gap-4 rounded-xl border p-4 sm:grid-cols-4" style={{ borderColor: 'var(--border-main)' }}>
            <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Encashable Days</div><div className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>{calc.encashDays}</div></div>
            <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Per-day Salary</div><div className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>{inr(calc.perDaySalary)}</div></div>
            <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Estimated Total</div><div className="text-lg font-semibold" style={{ color: 'var(--primary)' }}>{inr(calc.encashmentAmount)}</div></div>
            {calc.basisDetail && <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Basis</div><div className="text-sm" style={{ color: 'var(--text-secondary)' }}>{calc.basisDetail}</div></div>}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Employee Requests">
        <div className="mb-3">
          <StatusPillTabs items={OPEN_TABS} value={statusTab} onChange={setStatusTab} />
        </div>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <DataTable columns={columns} data={rows} emptyMessage="No encashment requests in this state." />
        )}
      </SectionCard>

      <FormModal
        isOpen={approveTarget !== null}
        onClose={() => setApproveTarget(null)}
        title={`Approve #${approveTarget?.id ?? ''}`}
        fields={[{ name: 'daysApproved', label: `Days to approve (requested: ${approveTarget?.daysRequested ?? 0})`, type: 'number', min: 0, step: '0.5' }]}
        initialValues={{ daysApproved: approveTarget?.daysRequested }}
        onSubmit={async (v) => {
          if (!approveTarget) return;
          const days = v.daysApproved === '' || v.daysApproved === undefined ? undefined : Number(v.daysApproved);
          await decide(approveTarget.id, 'approve', { daysApproved: days });
        }}
        submitLabel="Approve"
      />

      <ConfirmDialog
        isOpen={queueTarget !== null}
        onClose={() => setQueueTarget(null)}
        onConfirm={async () => { if (queueTarget) await decide(queueTarget.id, 'queue'); }}
        title={`Queue #${queueTarget?.id ?? ''} to payroll`}
        message={queueTarget ? `Queue ${queueTarget.employeeName}'s approved encashment (${inr(queueTarget.finalAmount ?? 0)}) for the next payroll run?` : ''}
        confirmLabel="Queue to Payroll"
      />

      <FormModal
        isOpen={rejectTarget !== null}
        onClose={() => setRejectTarget(null)}
        title={`Reject #${rejectTarget?.id ?? ''}`}
        fields={[{ name: 'reason', label: 'Rejection Reason', type: 'textarea', required: true, placeholder: 'Min 10 characters — shown to the employee' }]}
        onSubmit={async (v) => { if (rejectTarget) await decide(rejectTarget.id, 'reject', { reason: v.reason }); }}
        submitLabel="Reject"
      />
    </div>
  );
}
