/**
 * Shared approval queue for Approvals > Employees > {Transfer, Promotion,
 * Designation Change} — the approver's view of generic WorkflowRequests
 * raised from Employees > Lifecycle. Approve applies the job change via the
 * registered handler (employee.lifecycle.*); Reject / Return send it back
 * with a reason through the engine's own endpoints.
 */

'use client';

import { Suspense, useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Button,
  ConfirmDialog,
  DataTable,
  FormModal,
  PageHeader,
  SectionCard,
  Spinner,
  useToast,
  type Column,
} from '@/components/ui';
import { fetchEmployeeRefs, type EmployeeRef } from '@/lib/employee-form-fields';
import { formatDate } from '@/lib/format-date';

interface InboxRow {
  id: number;
  requestNo: string;
  title: string;
  subjectEmpId: number | null;
  requesterEmpId: number;
  currentStatus: string;
  currentLevel: number;
  submittedAt: string | null;
  dueAt: string | null;
  payload?: Record<string, unknown> | null;
}

const FIELD_LABELS: Record<string, string> = {
  departmentId: 'Department', subDepartmentId: 'Sub-Department', designationId: 'Designation',
  gradeId: 'Grade', levelId: 'Level', unitId: 'Branch / Unit', locationId: 'Location',
  costCentreId: 'Cost Centre', shiftMasterId: 'Shift', reportingManagerId: 'Reporting Manager',
  secondReportingManagerId: 'Second Reporting Manager',
};

function LifecycleApprovalPageInner({ requestTypeCode, title, description }: {
  requestTypeCode: string;
  title: string;
  description: string;
}) {
  const searchParams = useSearchParams();
  const openId = Number(searchParams.get('open')) || undefined;
  const toast = useToast();
  const [rows, setRows] = useState<InboxRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [approveTarget, setApproveTarget] = useState<InboxRow | null>(null);
  const [rejectTarget, setRejectTarget] = useState<InboxRow | null>(null);
  const [returnTarget, setReturnTarget] = useState<InboxRow | null>(null);
  const [acting, setActing] = useState(false);

  const empName = useCallback(
    (id: number | null) => {
      const e = employees.find((x) => x.id === id);
      return e ? `${e.firstName} ${e.lastName}`.trim() : `#${id ?? '—'}`;
    },
    [employees]
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/platform/workflow/inbox?requestTypeCode=${requestTypeCode}&limit=200`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load approvals');
      }
      const j = await res.json();
      setRows(j.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load approvals');
    } finally {
      setLoading(false);
    }
  }, [requestTypeCode, toast]);

  useEffect(() => {
    void load();
    fetchEmployeeRefs().then(setEmployees);
  }, [load]);

  async function act(path: 'approve' | 'reject' | 'return', row: InboxRow, body?: Record<string, unknown>) {
    setActing(true);
    try {
      const res = await fetch(`/api/platform/workflow/requests/${row.id}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? `Failed to ${path}`);
      }
      toast.success(`Request ${row.requestNo} ${path === 'approve' ? 'approved' : path === 'reject' ? 'rejected' : 'returned'}.`);
      setApproveTarget(null);
      setRejectTarget(null);
      setReturnTarget(null);
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to ${path}`);
    } finally {
      setActing(false);
    }
  }

  const changesSummary = useCallback((r: InboxRow) => {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    const parts: string[] = [];
    for (const [k, v] of Object.entries(p)) {
      if (FIELD_LABELS[k] && v !== null && v !== undefined) parts.push(`${FIELD_LABELS[k]} → #${v}`);
    }
    return parts.join(', ') || '—';
  }, []);

  const columns: Column<InboxRow>[] = useMemo(() => [
    { key: 'requestNo', label: 'Request No', render: (r) => <span className="font-mono text-xs">{r.requestNo}</span> },
    { key: 'employee', label: 'Employee', render: (r) => empName(r.subjectEmpId ?? null) },
    {
      key: 'effectiveFrom', label: 'Effective From',
      render: (r) => formatDate(String((r.payload as Record<string, unknown> | null)?.effectiveFrom ?? '')) || '—',
    },
    { key: 'changes', label: 'Requested Changes', render: changesSummary },
    { key: 'requester', label: 'Raised By', render: (r) => empName(r.requesterEmpId) },
    { key: 'submittedAt', label: 'Submitted', render: (r) => (r.submittedAt ? formatDate(r.submittedAt) : '—') },
    {
      key: 'actions', label: '',
      render: (r) => (
        <div className="flex gap-2">
          <Button size="sm" variant="primary" onClick={(e) => { e.stopPropagation(); setApproveTarget(r); }}>Approve</Button>
          <Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); setReturnTarget(r); }}>Return</Button>
          <Button size="sm" variant="danger" onClick={(e) => { e.stopPropagation(); setRejectTarget(r); }}>Reject</Button>
        </div>
      ),
    },
  ], [empName, changesSummary]);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Approvals · Employees" title={title} description={description} />

      <SectionCard title={`Pending ${title} Approvals`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <DataTable
            columns={columns}
            data={rows}
            emptyMessage={`No ${title.toLowerCase()} requests waiting on you.`}
            highlightKey={openId}
          />
        )}
      </SectionCard>

      <ConfirmDialog
        isOpen={approveTarget !== null}
        onClose={() => setApproveTarget(null)}
        onConfirm={() => approveTarget && act('approve', approveTarget)}
        title={`Approve ${approveTarget?.requestNo ?? ''}`}
        message={
          approveTarget
            ? `Approve ${approveTarget.title}? The change applies to the employee's job record immediately.`
            : ''
        }
        confirmLabel={acting ? 'Approving…' : 'Approve'}
      />

      <FormModal
        isOpen={rejectTarget !== null}
        onClose={() => setRejectTarget(null)}
        title={`Reject ${rejectTarget?.requestNo ?? ''}`}
        fields={[{ name: 'reason', label: 'Rejection Reason', type: 'textarea', required: true, placeholder: 'Min 10 characters — sent back to the requester' }]}
        onSubmit={async (v) => { if (rejectTarget) await act('reject', rejectTarget, { reason: v.reason }); }}
        submitLabel="Reject"
      />

      <FormModal
        isOpen={returnTarget !== null}
        onClose={() => setReturnTarget(null)}
        title={`Return ${returnTarget?.requestNo ?? ''}`}
        fields={[{ name: 'reason', label: 'Return Reason', type: 'textarea', required: true, placeholder: 'What should the requester fix?' }]}
        onSubmit={async (v) => { if (returnTarget) await act('return', returnTarget, { reason: v.reason }); }}
        submitLabel="Return to Requester"
      />
    </div>
  );
}

export default function LifecycleApprovalPage(props: { requestTypeCode: string; title: string; description: string }) {
  // useSearchParams (for the notification deep-link's ?open=) needs a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <LifecycleApprovalPageInner {...props} />
    </Suspense>
  );
}
