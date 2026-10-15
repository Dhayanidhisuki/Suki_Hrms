/**
 * Hiring Approval — BRD §16.3.3.
 * Lists Job Postings in 'Pending' status awaiting HR/management approval.
 * Approve → status 'Open' (visible to applicants).
 * Reject  → status 'Rejected' (back to requisitioner).
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { ApprovalActions, DataTable, ConfirmDialog, FormModal, PageHeader, useToast, type Column, type FieldDef } from '@/components/ui';
import { formatMonthKey, monthKey, useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface JobPostingRow {
  id: number;
  title: string;
  department?: { name: string } | null;
  designation?: { name: string } | null;
  vacancies: number;
  employmentType: string | null;
  minSalary: number | null;
  maxSalary: number | null;
  closingDate: string | null;
  status: string;
  createdAt: string;
}

// Department / Designation are on the row; Month is the posting's closing date.
const POSTING_FILTERS: FilterDef<JobPostingRow>[] = [
  { key: 'department', label: 'Departments', get: (r) => r.department?.name },
  { key: 'designation', label: 'Designations', get: (r) => r.designation?.name },
  { key: 'employmentType', label: 'Employment Types', get: (r) => r.employmentType },
  { key: 'month', label: 'Closing Months', get: (r) => monthKey(r.closingDate), format: formatMonthKey, sort: 'desc' },
];

const rejectFields: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true }];

export default function HiringApprovalPage() {
  const [records, setRecords] = useState<JobPostingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [approveRow, setApproveRow] = useState<JobPostingRow | null>(null);
  const [rejectRow, setRejectRow] = useState<JobPostingRow | null>(null);
  const f = useTableFilters(records, POSTING_FILTERS);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/recruitment/job-postings?status=Pending&limit=100');
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: JobPostingRow[] } = await res.json();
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
    const res = await fetch(`/api/recruitment/job-postings/${approveRow.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Open' }),
    });
    if (!res.ok) {
      const err = await res.json();
      toast.error(err.error ?? 'Approve failed');
      return;
    }
    setApproveRow(null);
    fetchData();
    toast.success('Job posting approved.');
  };

  const columns: Column<JobPostingRow>[] = [
    { key: 'title', label: 'Job Title' },
    { key: 'department', label: 'Department', render: (r) => r.department?.name ?? '—' },
    { key: 'designation', label: 'Designation', render: (r) => r.designation?.name ?? '—' },
    { key: 'vacancies', label: 'Vacancies' },
    { key: 'employmentType', label: 'Type', render: (r) => r.employmentType ?? '—' },
    { key: 'salary', label: 'Salary Range', render: (r) => (r.minSalary && r.maxSalary ? `₹${r.minSalary.toLocaleString()} – ₹${r.maxSalary.toLocaleString()}` : '—') },
    { key: 'closingDate', label: 'Closing', render: (r) => (r.closingDate ? new Date(r.closingDate).toLocaleDateString() : '—') },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Approvals"
        title="Hiring Approval"
        description="Job postings awaiting approval before being published (BRD §16.3.3)."
      />

      {!loading && records.length > 0 && <div className="flex flex-wrap items-center gap-2">{f.controls}</div>}

      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        emptyMessage={f.activeCount > 0 ? 'No job postings match the filters.' : 'No job postings pending approval.'}
        renderRowActions={(row) => (
          <ApprovalActions onApprove={() => setApproveRow(row)} onReject={() => setRejectRow(row)} />
        )}
      />

      <ConfirmDialog
        title="Approve Job Posting"
        message={`Approve "${approveRow?.title}"? This publishes the posting for applicants.`}
        confirmLabel="Approve"
        isOpen={approveRow !== null}
        onConfirm={handleApprove}
        onClose={() => setApproveRow(null)}
      />

      <FormModal
        title="Reject Job Posting"
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectRow !== null}
        onClose={() => setRejectRow(null)}
        onSubmit={async (values) => {
          if (!rejectRow) return;
          const res = await fetch(`/api/recruitment/job-postings/${rejectRow.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'Rejected', remarks: values.rejectionReason }),
          });
          if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error ?? 'Reject failed');
          }
          setRejectRow(null);
          fetchData();
          toast.success('Job posting rejected.');
        }}
        submitLabel="Reject"
      />
    </div>
  );
}
