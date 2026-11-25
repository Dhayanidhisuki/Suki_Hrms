/**
 * Confirmation Approval — two-stage probation confirmation process:
 * 1. Manager recommendation (recommend/extend/reject)
 * 2. HR approval (approve/extend/reject)
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { DataTable, FormModal, PageHeader, useToast, type Column, type FieldDef } from '@/components/ui';
import { formatMonthKey, monthKey, useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { empId } from '@/lib/employeeId';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';

interface PendingEmployee {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
  department: { id: number; name: string } | null;
  designation: { id: number; name: string } | null;
  employeeType: { id: number; name: string } | null;
  joinDate: string;
  probationEndDate: string;
}

// Rows already carry their org placement, so no directory lookup is needed.
// Month is when probation ends — the date the confirmation decision is due.
const CONFIRMATION_FILTERS: FilterDef<PendingEmployee>[] = [
  { key: 'department', label: 'Departments', get: (r) => r.department?.name },
  { key: 'designation', label: 'Designations', get: (r) => r.designation?.name },
  { key: 'employeeType', label: 'Employee Types', get: (r) => r.employeeType?.name },
  { key: 'month', label: 'Probation End', get: (r) => monthKey(r.probationEndDate), format: formatMonthKey, sort: 'desc' },
];

const recommendOptions = [
  { label: 'Recommend for Confirmation', value: 'recommend' },
  { label: 'Extend Probation', value: 'extend' },
  { label: 'Reject', value: 'reject' },
];

const recommendFields: FieldDef[] = [
  {
    name: 'recommendation',
    label: 'Recommendation',
    type: 'select',
    options: recommendOptions,
    required: true,
  },
  { name: 'remarks', label: 'Remarks', type: 'textarea', required: false },
];

const approveFields: FieldDef[] = [
  { name: 'remarks', label: 'Remarks / Decision Notes', type: 'textarea', required: false },
];

export default function ConfirmationApprovalPage() {
  const [employees, setEmployees] = useState<PendingEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [recommendId, setRecommendId] = useState<number | null>(null);
  const [approveId, setApproveId] = useState<number | null>(null);
  const [recommending, setRecommending] = useState(false);
  const [approving, setApproving] = useState(false);
  const [userRole, setUserRole] = useState<'manager' | 'hr' | 'unknown'>('unknown');
  const f = useTableFilters(employees, CONFIRMATION_FILTERS);
  const waiting = useWaitingManagers('EMP_CONFIRMATION', employees);

  const fetchEmployees = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/employees/confirmation-pending');
      if (!res.ok) {
        if (res.status === 403) {
          toast.error('Insufficient permissions to view confirmation pending employees');
          return;
        }
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Failed to load pending employees');
      }
      const json = await res.json();
      setEmployees(json.data ?? []);
      // Infer role from ability to recommend
      const canRecommend = res.status !== 403;
      setUserRole(canRecommend ? 'manager' : 'hr');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load pending employees');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchEmployees();
  }, [fetchEmployees]);

  const handleRecommend = async (id: number, values: Record<string, string | number | boolean>) => {
    setRecommending(true);
    try {
      const res = await fetch(`/api/employees/${id}/confirmation/manager-recommend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recommendation: values.recommendation,
          remarks: values.remarks || null,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Failed to submit recommendation');
      }
      setRecommendId(null);
      fetchEmployees();
      toast.success('Recommendation submitted successfully.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit recommendation');
    } finally {
      setRecommending(false);
    }
  };

  const handleApprove = async (id: number, values: Record<string, string | number | boolean>) => {
    setApproving(true);
    try {
      const res = await fetch(`/api/employees/${id}/confirmation/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remarks: values.remarks || null }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Failed to approve confirmation');
      }
      setApproveId(null);
      fetchEmployees();
      toast.success('Confirmation approved.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to approve confirmation');
    } finally {
      setApproving(false);
    }
  };

  const columns: Column<PendingEmployee>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <div>
          <div className="font-medium">{r.firstName} {r.lastName}</div>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {empId(r)}
          </div>
        </div>
      ),
    },
    {
      key: 'designation',
      label: 'Designation',
      render: (r) => r.designation?.name || '—',
    },
    {
      key: 'department',
      label: 'Department',
      render: (r) => r.department?.name || '—',
    },
    {
      key: 'joinDate',
      label: 'Join Date',
      render: (r) => new Date(r.joinDate).toLocaleDateString('en-IN', { timeZone: 'UTC' }),
    },
    {
      key: 'probationEndDate',
      label: 'Probation End',
      render: (r) => (
        <div>
          {new Date(r.probationEndDate).toLocaleDateString('en-IN', { timeZone: 'UTC' })}
          <WaitingManagerNote row={waiting.get(r.id)} />
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Approvals"
        title="Confirmation Approval"
        description="Probation confirmation — two-stage: Manager recommendation, then HR approval."
      />

      {!loading && employees.length > 0 && <div className="flex flex-wrap items-center gap-2">{f.controls}</div>}
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? 'No confirmations match the filters.' : 'No pending confirmations.'}
        renderRowActions={(row) => (
          <>
            <button
              onClick={() => setRecommendId(row.id)}
              className="mr-3 text-xs font-medium hover:underline"
              style={{ color: 'var(--primary)' }}
            >
              Recommend
            </button>
            <button
              onClick={() => setApproveId(row.id)}
              className="text-xs font-medium hover:underline"
              style={{ color: 'var(--color-success)' }}
            >
              Approve
            </button>
          </>
        )}
      />

      <FormModal
        title="Manager Recommendation"
        fields={recommendFields}
        initialValues={{ recommendation: 'recommend' }}
        isOpen={recommendId !== null}
        onClose={() => setRecommendId(null)}
        onSubmit={async (values) => {
          if (recommendId) await handleRecommend(recommendId, values);
        }}
      />

      <FormModal
        title="HR Confirmation Approval"
        fields={approveFields}
        initialValues={{}}
        isOpen={approveId !== null}
        onClose={() => setApproveId(null)}
        onSubmit={async (values) => {
          if (approveId) await handleApprove(approveId, values);
        }}
      />
    </div>
  );
}
