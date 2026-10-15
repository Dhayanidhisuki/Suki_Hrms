/**
 * Employee Joining Approval — BRD §8, §16.3.3.
 * Lists CandidateJoinings in 'Joining Approval' status awaiting approval.
 * Approve → status 'Joined' (enables Push to Employee).
 * Reject  → status 'Rejected'.
 * Hold    → status 'Joining Approval' (with remarks).
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { ApprovalActions, DataTable, FormModal, PageHeader, StatusBadge, StatusFilterTabs, statusTone, useToast, type Column, type FieldDef } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatMonthKey, monthKey, useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface JoiningRow {
  id: number;
  candidate: { id: number; applicationNo: string; firstName: string; lastName: string; department?: { name: string } | null; designation?: { name: string } | null };
  joiningDate: string | null;
  joiningStatus: string;
  approvalStatus: string;
  approvalRemarks: string | null;
  createdAt: string;
}

const actionFields: FieldDef[] = [{ name: 'remarks', label: 'Remarks', type: 'textarea', required: true }];

// CandidateJoining.approvalStatus. Hold leaves it Pending (only joiningStatus + remarks change).
const APPROVAL_STATUSES = ['Pending', 'Approved', 'Rejected'];
const getApprovalStatus = (r: JoiningRow) => r.approvalStatus;
// Candidates are not employees yet, so Department / Designation come straight from the row.
const JOINING_FILTERS: FilterDef<JoiningRow>[] = [
  { key: 'department', label: 'Departments', get: (r) => r.candidate.department?.name },
  { key: 'designation', label: 'Designations', get: (r) => r.candidate.designation?.name },
  { key: 'stage', label: 'Joining Stages', get: (r) => r.joiningStatus },
  { key: 'month', label: 'Joining Months', get: (r) => monthKey(r.joiningDate), format: formatMonthKey, sort: 'desc' },
];
// Approve / Reject / Hold only on joinings still awaiting a decision.
const isAwaitingDecision = (r: JoiningRow) => ['Joining Pending', 'Joining Approval'].includes(r.joiningStatus) || r.approvalStatus === 'Pending';

export default function EmployeeJoiningApprovalPage() {
  const [records, setRecords] = useState<JoiningRow[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const tabs = useStatusTabs(records, getApprovalStatus, { statuses: APPROVAL_STATUSES, initial: 'Pending' });
  const f = useTableFilters(tabs.filtered, JOINING_FILTERS);
  const [actionRow, setActionRow] = useState<{ row: JoiningRow; action: 'Approved' | 'Rejected' | 'Hold' } | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/recruitment/candidate-joinings');
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: JoiningRow[] } = await res.json();
      setRecords(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleAction = async (values: Record<string, string | number | boolean>) => {
    if (!actionRow) return;
    const res = await fetch(`/api/recruitment/candidate-joinings/${actionRow.row.id}/approval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: actionRow.action, remarks: values.remarks }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Action failed');
    }
    setActionRow(null);
    fetchData();
  };

  const columns: Column<JoiningRow>[] = [
    { key: 'candidate', label: 'Candidate', render: (r) => `${r.candidate.applicationNo} — ${r.candidate.firstName} ${r.candidate.lastName}` },
    { key: 'department', label: 'Department', render: (r) => r.candidate.department?.name ?? '—' },
    { key: 'designation', label: 'Designation', render: (r) => r.candidate.designation?.name ?? '—' },
    { key: 'joiningDate', label: 'Joining Date', render: (r) => (r.joiningDate ? new Date(r.joiningDate).toLocaleDateString() : '—') },
    { key: 'joiningStatus', label: 'Joining Stage', render: (r) => <StatusBadge tone="neutral">{r.joiningStatus}</StatusBadge> },
    { key: 'approvalStatus', label: 'Approval', render: (r) => <StatusBadge tone={statusTone(r.approvalStatus)} dot>{r.approvalStatus}</StatusBadge> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Approvals"
        title="Employee Joining Approval"
        description="Joining records awaiting approval before employee creation (BRD §8)."
      />

      <div className="flex flex-wrap items-center gap-2">
        <StatusFilterTabs tabs={tabs} className="mb-0" />
        {f.controls}
      </div>

      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? 'No joinings match the filters.' : tabs.value ? `No ${tabs.value} joinings.` : 'No joinings found.'}
        renderRowActions={(row) => isAwaitingDecision(row) && (
          <div className="inline-flex items-center gap-2">
            <ApprovalActions
              onApprove={() => setActionRow({ row, action: 'Approved' })}
              onReject={() => setActionRow({ row, action: 'Rejected' })}
            />
            <button onClick={() => setActionRow({ row, action: 'Hold' })} className="text-xs font-medium hover:underline" style={{ color: 'var(--color-warning)' }}>Hold</button>
          </div>
        )}
      />

      <FormModal
        title={`${actionRow?.action ?? ''} Joining`}
        fields={actionFields}
        initialValues={{}}
        isOpen={actionRow !== null}
        onClose={() => setActionRow(null)}
        onSubmit={handleAction}
        submitLabel={actionRow?.action ?? 'Submit'}
      />
    </div>
  );
}
