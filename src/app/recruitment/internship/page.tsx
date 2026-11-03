'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { Button, ConfirmDialog, DataTable, OverlayModal, PageHeader, SearchableSelect, StatusBadge, StatusFilterTabs, useToast, type BadgeTone, type Column } from '@/components/ui';
import { formatDate } from '@/lib/format-date';
import { empId } from '@/lib/employeeId';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import DateInput from '@/components/ui/DateInput';

interface InternshipRow {
  id: number;
  internId: string;
  candidate: { id: number; applicationNo: string; firstName: string; lastName: string };
  college: string | null;
  regNo: string | null;
  course: string | null;
  department: { id: number; name: string } | null;
  mentor: { id: number; firstName: string; lastName: string; employeeCode: string } | null;
  trainingStart: string;
  trainingEnd: string;
  stipend: number | null;
  policy: { id: number; policyName: string } | null;
  status: string;
  createdAt: string;
}

interface CandidateOption {
  id: number;
  applicationNo: string;
  firstName: string;
  lastName: string;
}

interface EmployeeOption {
  id: number;
  firstName: string;
  lastName: string;
  employeeCode: string;
  oldEmployeeCode: string | null;
}

interface DepartmentOption {
  id: number;
  name: string;
}

interface PolicyOption {
  id: number;
  policyCode: string;
  policyName: string;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  Applied: 'info',
  Accepted: 'accent',
  Active: 'success',
  Completed: 'success',
  Terminated: 'danger',
  Converted: 'warning',
  Closed: 'neutral',
};

const STATUS_OPTIONS = ['Applied', 'Accepted', 'Active', 'Completed', 'Terminated', 'Converted', 'Closed'];

const INTERNSHIP_TONES = { Applied: 'default', Accepted: 'default', Active: 'success', Completed: 'success', Terminated: 'danger', Converted: 'warning', Closed: 'neutral' } as const;
const getInternshipStatus = (r: InternshipRow) => r.status;

const INTERNSHIP_FILTERS: FilterDef<InternshipRow>[] = [
  { key: 'month', label: 'Start Months', get: (r) => monthKey(r.trainingStart), format: formatMonthKey, sort: 'desc' },
  { key: 'department', label: 'Departments', get: (r) => r.department?.name },
  { key: 'mentor', label: 'Mentors', get: (r) => (r.mentor ? `${r.mentor.firstName} ${r.mentor.lastName}`.trim() : '') },
];

const labelClass = 'mb-1 block text-xs font-medium';

export default function InternshipPage() {
  const toast = useToast();
  const [records, setRecords] = useState<InternshipRow[]>([]);
  const tabs = useStatusTabs(records, getInternshipStatus, { statuses: STATUS_OPTIONS, tones: INTERNSHIP_TONES });
  const f = useTableFilters(tabs.filtered, INTERNSHIP_FILTERS);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [modalOpen, setModalOpen] = useState(false);
  const [statusEdit, setStatusEdit] = useState<{ id: number; status: string } | null>(null);
  const [statusRemarks, setStatusRemarks] = useState('');
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/recruitment/internships');
      if (!res.ok) throw new Error('Failed to fetch internships');
      const json = await res.json();
      let rows: InternshipRow[] = json.data ?? [];
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        rows = rows.filter(
          (r) =>
            r.internId.toLowerCase().includes(q) ||
            `${r.candidate.firstName} ${r.candidate.lastName}`.toLowerCase().includes(q) ||
            r.candidate.applicationNo.toLowerCase().includes(q) ||
            (r.college ?? '').toLowerCase().includes(q)
        );
      }
      setRecords(rows);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [search, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const columns: Column<InternshipRow>[] = [
    { key: 'internId', label: 'Intern ID', className: 'font-medium font-mono' },
    {
      key: 'candidate',
      label: 'Candidate',
      render: (row) => `${row.candidate.firstName} ${row.candidate.lastName}`,
    },
    { key: 'applicationNo', label: 'App No', render: (row) => row.candidate.applicationNo },
    { key: 'college', label: 'College' },
    { key: 'course', label: 'Course' },
    { key: 'department', label: 'Department', render: (row) => row.department?.name ?? '—' },
    {
      key: 'mentor',
      label: 'Mentor',
      render: (row) => row.mentor ? `${row.mentor.firstName} ${row.mentor.lastName}` : '—',
    },
    {
      key: 'period',
      label: 'Period',
      render: (row) => `${formatDate(row.trainingStart)} → ${formatDate(row.trainingEnd)}`,
    },
    {
      key: 'stipend',
      label: 'Stipend',
      render: (row) => (row.stipend ? `₹${row.stipend.toLocaleString()}` : '—'),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => (
        <StatusBadge tone={STATUS_TONE[row.status] ?? 'neutral'} dot>
          {row.status}
        </StatusBadge>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Recruitment"
        title="Internship"
        description="Intern lifecycle — acceptance letter, completion certificate, conversion to employee (BRD §6.2)."
        actions={
          <Button type="button" variant="primary" onClick={() => setModalOpen(true)}>
            + New Internship
          </Button>
        }
      />
      <StatusFilterTabs tabs={tabs} className="mb-0" />
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        searchValue={search}
        onSearchChange={(v) => setSearch(v)}
        filters={f.controls}
        onDelete={(row) => setDeleteId(row.id)}
        renderRowActions={(row) => (
          <button
            type="button"
            onClick={() => { setStatusEdit({ id: row.id, status: row.status }); setStatusRemarks(''); }}
            className="text-xs font-medium hover:underline"
            style={{ color: 'var(--primary)' }}
          >
            Status
          </button>
        )}
        emptyMessage={tabs.value ? `No ${tabs.value} internships.` : 'No internships yet.'}
      />
      {modalOpen && (
        <CreateInternshipModal
          onClose={() => setModalOpen(false)}
          onSaved={() => { setModalOpen(false); fetchData(); }}
        />
      )}
      {/* Status change modal */}
      {statusEdit && (
        <OverlayModal
          open
          title="Update Status"
          onClose={() => setStatusEdit(null)}
          size="md"
          footer={
            <div className="flex w-full justify-end gap-2">
              <Button type="button" onClick={() => setStatusEdit(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={!statusEdit.status}
                onClick={async () => {
                  await fetch(`/api/recruitment/internships/${statusEdit.id}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ status: statusEdit.status, remarks: statusRemarks }),
                  });
                  setStatusEdit(null);
                  fetchData();
                }}
              >
                Update
              </Button>
            </div>
          }
        >
          <div className="space-y-4 pb-2">
            <div>
              <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                Status
              </label>
              <SearchableSelect
                value={statusEdit.status}
                options={STATUS_OPTIONS.map((s) => ({ label: s, value: s }))}
                onChange={(v) => {
                  if (v !== '') setStatusEdit({ ...statusEdit, status: String(v) });
                }}
                placeholder="Select status"
              />
            </div>
            <div>
              <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                Remarks
              </label>
              <textarea
                className="form-control"
                rows={2}
                value={statusRemarks}
                onChange={(e) => setStatusRemarks(e.target.value)}
              />
            </div>
          </div>
        </OverlayModal>
      )}
      <ConfirmDialog
        title="Delete Internship"
        message="Remove this internship record? This cannot be undone."
        isOpen={deleteId !== null}
        onConfirm={async () => {
          if (!deleteId) return;
          await fetch(`/api/recruitment/internships/${deleteId}`, { method: 'DELETE' });
          fetchData();
        }}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}

function CreateInternshipModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [candidateId, setCandidateId] = useState<string | number | ''>('');
  const [college, setCollege] = useState('');
  const [regNo, setRegNo] = useState('');
  const [course, setCourse] = useState('');
  const [departmentId, setDepartmentId] = useState<string | number | ''>('');
  const [mentorId, setMentorId] = useState<string | number | ''>('');
  const [trainingStart, setTrainingStart] = useState('');
  const [trainingEnd, setTrainingEnd] = useState('');
  const [stipend, setStipend] = useState('');
  const [policyId, setPolicyId] = useState<string | number | ''>('');
  const [submitting, setSubmitting] = useState(false);
  const toast = useToast();

  const [candidates, setCandidates] = useState<CandidateOption[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [policies, setPolicies] = useState<PolicyOption[]>([]);

  useEffect(() => {
    Promise.all([
      fetch('/api/recruitment/candidates?limit=100').then((r) => r.json()).then((j) => setCandidates(j.data ?? [])),
      fetch('/api/employees?limit=100').then((r) => r.json()).then((j) => setEmployees(j.data ?? [])),
      fetch('/api/org-options?table=Department').then((r) => r.json()).then((j) => setDepartments(j.data ?? [])),
      fetch('/api/masters/internship-policies?limit=50').then((r) => r.json()).then((j) => setPolicies(j.data ?? [])),
    ]);
  }, []);

  const submit = async () => {
    if (!candidateId) { toast.error('Candidate is required'); return; }
    if (!trainingStart || !trainingEnd) { toast.error('Training start and end dates are required'); return; }
    if (new Date(trainingEnd) <= new Date(trainingStart)) { toast.error('End date must be after start date'); return; }
    setSubmitting(true);
    try {
      const res = await fetch('/api/recruitment/internships', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidateId: Number(candidateId),
          college: college || undefined,
          regNo: regNo || undefined,
          course: course || undefined,
          departmentId: departmentId ? Number(departmentId) : undefined,
          mentorId: mentorId ? Number(mentorId) : undefined,
          trainingStart,
          trainingEnd,
          stipend: stipend ? Number(stipend) : undefined,
          policyId: policyId ? Number(policyId) : undefined,
        }),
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
      title="New Internship"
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
            Candidate <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <SearchableSelect
            value={candidateId}
            options={candidates.map((c) => ({ label: `${c.applicationNo} — ${c.firstName} ${c.lastName}`, value: c.id }))}
            onChange={setCandidateId}
            placeholder="Select candidate"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>College</label>
            <input className="form-control" value={college} onChange={(e) => setCollege(e.target.value)} />
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Reg No</label>
            <input className="form-control" value={regNo} onChange={(e) => setRegNo(e.target.value)} />
          </div>
        </div>

        <div>
          <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Course</label>
          <input className="form-control" value={course} onChange={(e) => setCourse(e.target.value)} />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Department</label>
            <SearchableSelect
              value={departmentId}
              options={[{ label: 'None', value: '' }, ...departments.map((d) => ({ label: d.name, value: d.id }))]}
              onChange={setDepartmentId}
              placeholder="Select department"
            />
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Mentor</label>
            <SearchableSelect
              value={mentorId}
              options={[{ label: 'None', value: '' }, ...employees.map((e) => ({ label: `${e.firstName} ${e.lastName} (${empId(e)})`, value: e.id }))]}
              onChange={setMentorId}
              placeholder="Select mentor"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
              Training Start <span style={{ color: 'var(--color-danger)' }}>*</span>
            </label>
            <DateInput className="form-control" value={trainingStart} onChange={(e) => setTrainingStart(e.target.value)} />
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
              Training End <span style={{ color: 'var(--color-danger)' }}>*</span>
            </label>
            <DateInput className="form-control" value={trainingEnd} onChange={(e) => setTrainingEnd(e.target.value)} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Stipend (₹)</label>
            <input type="number" step="any" className="form-control" value={stipend} onChange={(e) => setStipend(e.target.value)} />
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Policy</label>
            <SearchableSelect
              value={policyId}
              options={[{ label: 'None', value: '' }, ...policies.map((p) => ({ label: p.policyName, value: p.id }))]}
              onChange={setPolicyId}
              placeholder="Select policy"
            />
          </div>
        </div>
      </div>
    </OverlayModal>
  );
}
