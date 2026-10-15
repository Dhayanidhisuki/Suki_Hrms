/**
 * Final Selection Approval — BRD §5.14, §16.3.3.
 * Lists Draft OfferLetters (final selection proposals) awaiting approval.
 * Approve → status becomes 'Pending Offer' (ready for offer letter generation).
 * Reject  → status becomes 'Rejected'.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { ApprovalActions, DataTable, ConfirmDialog, FormModal, PageHeader, useToast, type Column, type FieldDef } from '@/components/ui';
import { formatMonthKey, monthKey, useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface SelectionRow {
  id: number;
  offerNo: string;
  candidate: { id: number; applicationNo: string; firstName: string; lastName: string; department?: { name: string } | null; designation?: { name: string } | null };
  proposedSalary: number | null;
  employmentType: string | null;
  joiningDate: string | null;
  remarks: string | null;
  createdAt: string;
}

// Candidates are not employees yet, so Department / Designation come straight from the row.
const SELECTION_FILTERS: FilterDef<SelectionRow>[] = [
  { key: 'department', label: 'Departments', get: (r) => r.candidate.department?.name },
  { key: 'designation', label: 'Designations', get: (r) => r.candidate.designation?.name },
  { key: 'employmentType', label: 'Employment Types', get: (r) => r.employmentType },
  { key: 'month', label: 'Joining Months', get: (r) => monthKey(r.joiningDate), format: formatMonthKey, sort: 'desc' },
];

const rejectFields: FieldDef[] = [{ name: 'remarks', label: 'Rejection Reason', type: 'textarea', required: true }];

export default function FinalSelectionApprovalPage() {
  const [records, setRecords] = useState<SelectionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [approveRow, setApproveRow] = useState<SelectionRow | null>(null);
  const [rejectRow, setRejectRow] = useState<SelectionRow | null>(null);
  const f = useTableFilters(records, SELECTION_FILTERS);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/recruitment/final-selections');
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: SelectionRow[] } = await res.json();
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

  const handleApprove = async () => {
    if (!approveRow) return;
    const res = await fetch(`/api/recruitment/offer-letters/${approveRow.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Pending Offer' }),
    });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Approve failed');
      return;
    }
    setApproveRow(null);
    fetchData();
    toast.success('Selection approved.');
  };

  const columns: Column<SelectionRow>[] = [
    { key: 'offerNo', label: 'Proposal No' },
    { key: 'candidate', label: 'Candidate', render: (r) => `${r.candidate.applicationNo} — ${r.candidate.firstName} ${r.candidate.lastName}` },
    { key: 'department', label: 'Department', render: (r) => r.candidate.department?.name ?? '—' },
    { key: 'designation', label: 'Designation', render: (r) => r.candidate.designation?.name ?? '—' },
    { key: 'proposedSalary', label: 'Proposed CTC', render: (r) => (r.proposedSalary ? `₹${r.proposedSalary.toLocaleString()}` : '—') },
    { key: 'employmentType', label: 'Type', render: (r) => r.employmentType ?? '—' },
    { key: 'joiningDate', label: 'Joining', render: (r) => (r.joiningDate ? new Date(r.joiningDate).toLocaleDateString() : '—') },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Approvals"
        title="Final Selection Approval"
        description="Salary proposals awaiting approval before offer letter generation (BRD §5.14)."
      />

      {!loading && records.length > 0 && <div className="flex flex-wrap items-center gap-2">{f.controls}</div>}

      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? 'No proposals match the filters.' : 'No final selection proposals pending.'}
        renderRowActions={(row) => (
          <ApprovalActions onApprove={() => setApproveRow(row)} onReject={() => setRejectRow(row)} />
        )}
      />

      <ConfirmDialog
        title="Approve Final Selection"
        message={`Approve ${approveRow?.candidate.firstName} ${approveRow?.candidate.lastName}'s proposal? This enables offer letter generation.`}
        confirmLabel="Approve"
        isOpen={approveRow !== null}
        onConfirm={handleApprove}
        onClose={() => setApproveRow(null)}
      />

      <FormModal
        title="Reject Final Selection"
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectRow !== null}
        onClose={() => setRejectRow(null)}
        onSubmit={async (values) => {
          if (!rejectRow) return;
          const res = await fetch(`/api/recruitment/offer-letters/${rejectRow.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'Rejected', remarks: values.remarks }),
          });
          if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error ?? 'Reject failed');
          }
          setRejectRow(null);
          fetchData();
          toast.success('Selection rejected.');
        }}
        submitLabel="Reject"
      />
    </div>
  );
}
