/**
 * Job Postings — minimal recruitment list so a JD can be attached
 * (jdId) and show up in JD Master usage / reverse links.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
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
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });
  // Server-side JD filter (the list API accepts `jdId`; Department / Designation it does not).
  const [jdFilter, setJdFilter] = useState('');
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
    { key: 'title', label: 'Title', className: 'font-medium' },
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
        title="Job Postings"
        description="Attach a JD to a posting so it shows up in JD Master usage and reverse links."
        actions={
          <Button type="button" variant="primary" onClick={() => setModalOpen(true)}>
            + Add Job Posting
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

function CreatePostingModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState('');
  const [jdId, setJdId] = useState<string | number | ''>('');
  const [jds, setJds] = useState<JdOption[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const toast = useToast();

  useEffect(() => {
    fetch('/api/masters/jd-master?status=Active&limit=100')
      .then((r) => r.json())
      .then((json: { data?: JdOption[] }) => setJds(json.data ?? []));
  }, []);

  const submit = async () => {
    if (!title.trim()) {
      toast.error('Title is required');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/recruitment/job-postings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim(), ...(jdId ? { jdId: Number(jdId) } : {}) }),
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
      title="Add Job Posting"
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
            Title <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <input className="form-control" value={title} onChange={(e) => setTitle(e.target.value)} />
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
