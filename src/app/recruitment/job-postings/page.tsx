/**
 * Job Postings — minimal recruitment list so a JD can be attached
 * (jdId) and show up in JD Master usage / reverse links.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { Button, ConfirmDialog, DataTable, OverlayModal, PageHeader, SearchableSelect, StatusBadge, StatusFilterTabs, statusTone, useToast, type Column } from '@/components/ui';
import { formatDate } from '@/lib/format-date';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import DateInput from '@/components/ui/DateInput';
import { useEmployeeTypes } from '@/components/recruitment/useEmployeeTypes';
import OpeningEditorModal from '@/components/recruitment/OpeningEditorModal';
import { useDepartmentDesignations } from '@/components/recruitment/useDepartmentDesignations';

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
  employmentType: string | null;
  vacancies: number;
  department: { id: number; name: string } | null;
  designation: { id: number; name: string } | null;
  jobDescription: { id: number; jdCode: string; title: string } | null;
  subDepartment: { id: number; name: string } | null;
  source: string;
  _count?: { candidates: number };
}

const labelClass = 'mb-1 block text-xs font-medium';

// JobPosting.status: Draft (auto openings, or tied to a sub-department) -> HR completes and publishes -> Open.
// On Hold = a replacement whose employee came back with applicants already in; Filled closes itself.
const POSTING_STATUSES = ['Draft', 'Open', 'OnHold', 'Pending', 'Filled', 'Cancelled', 'Rejected'];
const POSTING_TONES = { Draft: 'warning', Open: 'success', OnHold: 'warning', Pending: 'warning', Filled: 'default', Cancelled: 'neutral', Rejected: 'danger' } as const;
const STATUS_LABEL: Record<string, string> = { OnHold: 'On Hold' };
const getPostingStatus = (p: JobPosting) => p.status;

export default function JobPostingsPage() {
  const toast = useToast();
  const [records, setRecords] = useState<JobPosting[]>([]);
  // Server-paged + server-filtered (`status` param), so the pills carry no counts.
  const tabs = useStatusTabs(records, getPostingStatus, { statuses: POSTING_STATUSES, labels: STATUS_LABEL, tones: POSTING_TONES, includeUnknown: false, hideCounts: true });
  // The hook lower-cases its value; the API matches the stored casing.
  const status = POSTING_STATUSES.find((s) => s.toLowerCase() === tabs.value) ?? '';
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  // Server-side JD filter (the list API accepts `jdId`; Department / Designation it does not).
  const [jdFilter, setJdFilter] = usePersistedState('jdFilter', '');
  const [jdOptions, setJdOptions] = useState<JdOption[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [editId, setEditId] = useState<number | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(pager.limit), ...(search ? { search } : {}), ...(status ? { status } : {}), ...(jdFilter ? { jdId: jdFilter } : {}) });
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
  }, [page, pager.limit, search, status, jdFilter, toast]);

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
    {
      key: 'title',
      label: 'Title',
      className: 'font-medium',
      render: (row) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {row.title}
          {row.source === 'Auto' && <StatusBadge tone="accent">Auto</StatusBadge>}
          {row.source === 'Replacement' && <StatusBadge tone="accent">Replacement</StatusBadge>}
        </span>
      ),
    },
    { key: 'department', label: 'Department', render: (row) => row.department?.name ?? '—' },
    { key: 'subDepartment', label: 'Sub Department', render: (row) => row.subDepartment?.name ?? '—' },
    { key: 'designation', label: 'Designation', render: (row) => row.designation?.name ?? '—' },
    {
      key: 'employmentType',
      label: 'Employee Type',
      render: (row) =>
        row.employmentType ? (
          <StatusBadge tone={/\bintern/i.test(row.employmentType) ? 'accent' : 'neutral'}>{row.employmentType}</StatusBadge>
        ) : (
          '—'
        ),
    },
    { key: 'vacancies', label: 'Openings', render: (row) => row.vacancies ?? '—' },
    { key: 'applicants', label: 'Applicants', render: (row) => row._count?.candidates ?? 0 },
    {
      key: 'jd',
      label: 'Attached JD',
      render: (row) => (row.jobDescription ? `${row.jobDescription.jdCode} — ${row.jobDescription.title}` : '—'),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => (
        <StatusBadge tone={row.status === 'Filled' ? 'accent' : (POSTING_TONES[row.status as keyof typeof POSTING_TONES] ?? statusTone(row.status)) as 'warning'} dot>
          {STATUS_LABEL[row.status] ?? row.status}
        </StatusBadge>
      ),
    },
    { key: 'createdAt', label: 'Created', render: (row) => formatDate(row.createdAt) },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Recruitment"
        title="Job Openings"
        description="Post a job directly. Choose Employee Type Intern for an internship — its applicants follow the internship flow."
        actions={
          <Button type="button" variant="primary" onClick={() => setModalOpen(true)}>
            + Post a Job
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
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => {
          pager.setPageSize(n);
          setPage(1);
        }}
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
        onRowClick={(row) => setEditId(row.id)}
        renderRowActions={(row) =>
          row.status === 'Draft' || row.status === 'OnHold' ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setEditId(row.id);
              }}
              className="mr-3 text-xs font-medium hover:underline"
              style={{ color: 'var(--primary)' }}
            >
              Complete &amp; publish
            </button>
          ) : null
        }
        emptyMessage={status ? `No ${status} job postings.` : 'No job postings yet.'}
      />
      {modalOpen && (
        <CreatePostingModal
          onClose={() => setModalOpen(false)}
          onSaved={(created) => {
            setModalOpen(false);
            fetchData();
            // Tied to a sub-department -> a Draft: carry straight on to JD, salary and Publish.
            if (created?.status === 'Draft') setEditId(created.id);
          }}
        />
      )}
      {editId !== null && <OpeningEditorModal openingId={editId} onClose={() => setEditId(null)} onSaved={fetchData} />}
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

type Option = { label: string; value: string | number };
const toOptions = (j: unknown): Option[] =>
  (Array.isArray(j) ? j : ((j as { data?: unknown[] } | null)?.data ?? [])).map((r) => {
    const row = r as { id: number; name: string; city?: string | null };
    return { value: row.id, label: row.city ? `${row.name} (${row.city})` : row.name };
  });

/** Post a job directly: its own department, designation, employee type (Intern for an internship) and details. */
function CreatePostingModal({ onClose, onSaved }: { onClose: () => void; onSaved: (created?: { id: number; status: string }) => void }) {
  const [form, setForm] = useState({
    title: '',
    departmentId: '' as string | number | '',
    subDepartmentId: '' as string | number | '',
    designationId: '' as string | number | '',
    employmentType: '' as string | number | '',
    vacancies: '1',
    locationId: '' as string | number | '',
    minExperienceYears: '',
    maxExperienceYears: '',
    minSalary: '',
    maxSalary: '',
    closingDate: '',
    jdId: '' as string | number | '',
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const [departments, setDepartments] = useState<Option[]>([]);
  const [subDepartments, setSubDepartments] = useState<Option[]>([]);
  const [sites, setSites] = useState<Option[]>([]);
  const desig = useDepartmentDesignations(form.departmentId);
  const employeeTypes = useEmployeeTypes();
  const [jds, setJds] = useState<JdOption[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const toast = useToast();

  useEffect(() => {
    fetch('/api/org-options?table=Department').then((r) => (r.ok ? r.json() : [])).then((j) => setDepartments(toOptions(j)));
    fetch('/api/masters/sites?limit=500').then((r) => (r.ok ? r.json() : [])).then((j) => setSites(toOptions(j)));
    fetch('/api/masters/jd-master?status=Active&limit=100')
      .then((r) => r.json())
      .then((json: { data?: JdOption[] }) => setJds(json.data ?? []));
  }, []);

  useEffect(() => {
    // No department: the select is disabled, and choosing one reloads this list.
    if (!form.departmentId) return;
    fetch(`/api/masters/sub-departments?departmentId=${form.departmentId}&limit=100&status=active`)
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: { id: number; name: string; vacant?: number; sanctionedHeadcount?: number | null }[] }) =>
        setSubDepartments((j.data ?? []).map((sd) => ({ value: sd.id, label: sd.sanctionedHeadcount != null ? `${sd.name} (vacant ${sd.vacant ?? 0})` : sd.name })))
      )
      .catch(() => setSubDepartments([]));
  }, [form.departmentId]);

  const isIntern = /\bintern(ship)?\b/i.test(String(form.employmentType));

  const submit = async () => {
    const missing = [!form.title.trim() && 'job title', !form.departmentId && 'department', !form.designationId && 'designation', !form.employmentType && 'employee type'].filter(Boolean);
    if (missing.length) {
      toast.error(`Enter the ${missing.join(', ')}`);
      return;
    }
    setSubmitting(true);
    try {
      const num = (v: string) => (v.trim() === '' ? undefined : Number(v));
      const res = await fetch('/api/recruitment/job-postings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.title.trim(),
          departmentId: Number(form.departmentId),
          subDepartmentId: form.subDepartmentId ? Number(form.subDepartmentId) : undefined,
          designationId: Number(form.designationId),
          employmentType: String(form.employmentType),
          vacancies: num(form.vacancies) ?? 1,
          locationId: form.locationId ? Number(form.locationId) : undefined,
          minExperienceYears: num(form.minExperienceYears),
          maxExperienceYears: num(form.maxExperienceYears),
          minSalary: num(form.minSalary),
          maxSalary: num(form.maxSalary),
          closingDate: form.closingDate || undefined,
          jdId: form.jdId ? Number(form.jdId) : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Save failed');
      onSaved({ id: json.id, status: json.status });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <OverlayModal
      open
      title="Post a Job"
      onClose={onClose}
      size="lg"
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
            Job Title <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <input className="form-control" value={form.title} maxLength={200} placeholder="e.g. Software Developer Intern" onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
              Department <span style={{ color: 'var(--color-danger)' }}>*</span>
            </label>
            <SearchableSelect value={form.departmentId} options={departments} onChange={(v) => set({ departmentId: v, subDepartmentId: '', designationId: '' })} placeholder="Select department" />
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Sub Department</label>
            <SearchableSelect
              value={form.subDepartmentId}
              options={[{ label: 'None', value: '' }, ...subDepartments]}
              onChange={(v) => set({ subDepartmentId: v })}
              placeholder={form.departmentId ? 'Select sub department' : 'Choose the department first'}
              disabled={!form.departmentId}
            />
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Counts against its headcount: saved as a draft, then set the JD and salary and publish.
            </p>
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
              Designation <span style={{ color: 'var(--color-danger)' }}>*</span>
            </label>
            <SearchableSelect value={form.designationId} options={desig.options} onChange={(v) => set({ designationId: v })} placeholder="Select designation" />
            {desig.narrowed && (
              <button type="button" className="mt-1 text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }} onClick={() => desig.setShowAll(true)}>
                Show all designations
              </button>
            )}
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
              Employee Type <span style={{ color: 'var(--color-danger)' }}>*</span>
            </label>
            <SearchableSelect value={form.employmentType} options={employeeTypes} onChange={(v) => set({ employmentType: v })} placeholder="Select employee type" />
            {isIntern && (
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                Internship opening — applicants follow the internship flow after their interviews and documents.
              </p>
            )}
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Number of Openings</label>
            <input type="number" min={1} className="form-control" value={form.vacancies} onChange={(e) => set({ vacancies: e.target.value })} />
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Location</label>
            <SearchableSelect value={form.locationId} options={[{ label: 'None', value: '' }, ...sites]} onChange={(v) => set({ locationId: v })} placeholder="Select location" />
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Closing Date</label>
            <DateInput className="form-control" value={form.closingDate} onChange={(e) => set({ closingDate: e.target.value })} />
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Experience (years)</label>
            <div className="flex items-center gap-2">
              <input type="number" min={0} step="0.5" className="form-control" placeholder="Min" value={form.minExperienceYears} onChange={(e) => set({ minExperienceYears: e.target.value })} />
              <span style={{ color: 'var(--text-muted)' }}>–</span>
              <input type="number" min={0} step="0.5" className="form-control" placeholder="Max" value={form.maxExperienceYears} onChange={(e) => set({ maxExperienceYears: e.target.value })} />
            </div>
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>{isIntern ? 'Stipend / Salary (₹ per year)' : 'Salary (₹ per year)'}</label>
            <div className="flex items-center gap-2">
              <input type="number" min={0} className="form-control" placeholder="Min" value={form.minSalary} onChange={(e) => set({ minSalary: e.target.value })} />
              <span style={{ color: 'var(--text-muted)' }}>–</span>
              <input type="number" min={0} className="form-control" placeholder="Max" value={form.maxSalary} onChange={(e) => set({ maxSalary: e.target.value })} />
            </div>
          </div>
        </div>
        <div>
          <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
            Attach JD (Active only)
          </label>
          <SearchableSelect
            value={form.jdId}
            options={[
              { label: 'None', value: '' },
              ...jds.map((j) => ({
                label: `${j.jdCode} — ${j.title}${j.department ? ` (${j.department.name})` : ''}`,
                value: j.id,
              })),
            ]}
            onChange={(v) => set({ jdId: v })}
            placeholder="Search Active JDs"
          />
        </div>
      </div>
    </OverlayModal>
  );
}
