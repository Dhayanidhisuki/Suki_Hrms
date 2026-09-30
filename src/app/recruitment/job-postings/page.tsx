/**
 * Job Postings — minimal recruitment list so a JD can be attached
 * (jdId) and show up in JD Master usage / reverse links.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, ConfirmDialog, DataTable, OverlayModal, PageHeader, SearchableSelect, StatusBadge, statusTone, useToast, type Column } from '@/components/ui';
import { formatDate } from '@/lib/format-date';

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

export default function JobPostingsPage() {
  const toast = useToast();
  const [records, setRecords] = useState<JobPosting[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20', ...(search ? { search } : {}) });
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
  }, [page, search, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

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
        onDelete={(row) => setDeleteId(row.id)}
        emptyMessage="No job postings yet."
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
