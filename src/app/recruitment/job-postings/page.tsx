/**
 * Job Postings — minimal recruitment list so a JD can be attached
 * (jdId) and show up in JD Master usage / reverse links.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { Button, ConfirmDialog, DataTable, OverlayModal, PageHeader, SearchableSelect, StatusBadge, StatusFilterTabs, statusTone, useToast, type Column } from '@/components/ui';
import { formatDate } from '@/lib/format-date';
import { useStatusTabs } from '@/hooks/useStatusTabs';

interface JdOption {
  id: number;
  jdCode: string;
  title: string;
  department?: { name: string };
  designation?: { name: string };
}

interface JobPosting {
  id: number;
  jobCode: string | null;
  requisition: { id: number; requisitionNo: string } | null;
  title: string;
  status: string;
  createdAt: string;
  jobDescription: { id: number; jdCode: string; title: string } | null;
}

const labelClass = 'mb-1 block text-xs font-medium';

// JobPosting.status: new postings are Open; the hiring approval queue works on Pending / Rejected.
const POSTING_STATUSES = ['Open', 'Pending', 'Rejected'];
const POSTING_TONES = { Open: 'success', Pending: 'warning', Rejected: 'danger' } as const;
const getPostingStatus = (p: JobPosting) => p.status;

export default function JobPostingsPage() {
  const toast = useToast();
  const [records, setRecords] = useState<JobPosting[]>([]);
  // Server-paged + server-filtered (`status` param), so the pills carry no counts.
  const tabs = useStatusTabs(records, getPostingStatus, { statuses: POSTING_STATUSES, tones: POSTING_TONES, includeUnknown: false, hideCounts: true });
  // The hook lower-cases its value; the API matches the stored casing.
  const status = POSTING_STATUSES.find((s) => s.toLowerCase() === tabs.value) ?? '';
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });
  // Server-side JD filter (the list API accepts `jdId`; Department / Designation it does not).
  const [jdFilter, setJdFilter] = usePersistedState('jdFilter', '');
  const [jdOptions, setJdOptions] = useState<JdOption[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20', ...(search ? { search } : {}), ...(status ? { status } : {}), ...(jdFilter ? { jdId: jdFilter } : {}) });
      const res = await fetch(`/api/recruitment/job-postings?${params}`);
      if (!res.ok) throw new Error('Failed to fetch job postings');
      const json = await res.json();
      setRecords(json.data);
      setPagination(json.pagination);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [page, search, status, jdFilter, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    fetch('/api/masters/jd-master?status=Active&limit=100')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json: { data?: JdOption[] }) => setJdOptions(json.data ?? []))
      .catch(() => setJdOptions([]));
  }, []);

  const columns: Column<JobPosting>[] = [
    { key: 'jobCode', label: 'Job ID', render: (row) => row.jobCode ?? '—' },
    { key: 'title', label: 'Title', className: 'font-medium' },
    { key: 'requisition', label: 'Requisition', render: (row) => row.requisition?.requisitionNo ?? '—' },
    {
      key: 'jd',
      label: 'Attached JD',
      render: (row) => (row.jobDescription ? `${row.jobDescription.jdCode} — ${row.jobDescription.title}` : '—'),
    },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge tone={statusTone(row.status)} dot>{row.status}</StatusBadge> },
    { key: 'createdAt', label: 'Created', render: (row) => formatDate(row.createdAt) },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Recruitment"
        title="Job Openings"
        description="Openings are created from an approved Manpower Requisition. Attach a JD so it shows up in JD Master usage and reverse links."
        actions={
          <Button type="button" variant="primary" onClick={() => setModalOpen(true)}>
            + Create from Requisition
          </Button>
        }
      />
      <StatusFilterTabs tabs={{ ...tabs, setValue: (v) => { tabs.setValue(v); setPage(1); } }} className="mb-0" />
      <DataTable
        variant="card"
        columns={columns}
        data={records}
        pagination={pagination}
        loading={loading}
        searchValue={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        onPageChange={setPage}
        filters={
          <div className="min-w-[220px]">
            <SearchableSelect
              value={jdFilter}
              options={[{ value: '', label: 'All Job Descriptions' }, ...jdOptions.map((j) => ({ value: String(j.id), label: `${j.jdCode} — ${j.title}` }))]}
              onChange={(v) => { setJdFilter(String(v)); setPage(1); }}
              placeholder="All Job Descriptions"
            />
          </div>
        }
        onDelete={(row) => setDeleteId(row.id)}
        emptyMessage={status ? `No ${status} job postings.` : 'No job postings yet.'}
      />
      {modalOpen && (
        <CreatePostingModal
          onClose={() => setModalOpen(false)}
          onSaved={() => {
            setModalOpen(false);
            fetchData();
          }}
        />
      )}
      <ConfirmDialog
        title="Delete Job Posting"
        message="Remove this posting? The attached JD is not deleted."
        isOpen={deleteId !== null}
        onConfirm={async () => {
          if (!deleteId) return;
          await fetch(`/api/recruitment/job-postings/${deleteId}`, { method: 'DELETE' });
          fetchData();
        }}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}

interface ApprovedRequisition {
  id: number;
  requisitionNo: string;
  title: string;
  vacancies: number;
  jdId: number | null;
  department: { name: string };
  designation: { name: string };
  jobOpenings: { id: number }[];
}

function CreatePostingModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [requisitionId, setRequisitionId] = useState<string | number | ''>('');
  const [jdId, setJdId] = useState<string | number | ''>('');
  const [requisitions, setRequisitions] = useState<ApprovedRequisition[]>([]);
  const [jds, setJds] = useState<JdOption[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const toast = useToast();

  useEffect(() => {
    fetch('/api/recruitment/requisitions?status=Approved&limit=100')
      .then((r) => r.json())
      .then((json: { data?: ApprovedRequisition[] }) => setRequisitions((json.data ?? []).filter((r) => r.jobOpenings.length === 0)));
    fetch('/api/masters/jd-master?status=Active&limit=100')
      .then((r) => r.json())
      .then((json: { data?: JdOption[] }) => setJds(json.data ?? []));
  }, []);

  const picked = requisitions.find((r) => String(r.id) === String(requisitionId));

  const submit = async () => {
    if (!requisitionId) {
      toast.error('Choose an approved requisition');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/recruitment/job-postings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requisitionId: Number(requisitionId), ...(jdId ? { jdId: Number(jdId) } : {}) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Save failed');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <OverlayModal
      open
      title="Create Job Opening"
      onClose={onClose}
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="primary" loading={submitting} onClick={() => void submit()}>
            {submitting ? 'Saving...' : 'Create'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 pb-2">
        <div>
          <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
            Approved Requisition <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <SearchableSelect
            value={requisitionId}
            options={requisitions.map((r) => ({
              label: `${r.requisitionNo} — ${r.title} (${r.designation.name}, ${r.department.name}) · ${r.vacancies} vacanc${r.vacancies === 1 ? 'y' : 'ies'}`,
              value: r.id,
            }))}
            onChange={(v) => {
              setRequisitionId(v);
              const r = requisitions.find((x) => String(x.id) === String(v));
              if (r?.jdId) setJdId(r.jdId);
            }}
            placeholder="Search approved requisitions"
          />
          {requisitions.length === 0 && (
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              No approved requisition is waiting for a job opening. Raise one under Hiring → Manpower Requisition.
            </p>
          )}
          {picked && (
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Department, designation, vacancies, location and salary range are copied from the requisition.
            </p>
          )}
        </div>
        <div>
          <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
            Attach JD (Active only)
          </label>
          <SearchableSelect
            value={jdId}
            options={[
              { label: 'None', value: '' },
              ...jds.map((j) => ({
                label: `${j.jdCode} — ${j.title}${j.department ? ` (${j.department.name})` : ''}`,
                value: j.id,
              })),
            ]}
            onChange={setJdId}
            placeholder="Search Active JDs"
          />
        </div>
      </div>
    </OverlayModal>
  );
}
