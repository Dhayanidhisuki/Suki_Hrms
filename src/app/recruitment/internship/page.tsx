'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { usePersistedState } from '@/hooks/usePersistedState';
import { Button, ConfirmDialog, DataTable, OverlayModal, PageHeader, SearchableSelect, StatusBadge, StatusFilterTabs, useConfirm, useToast, type BadgeTone, type Column } from '@/components/ui';
import ActionChip from '@/components/recruitment/ActionChip';
import LetterPdfActions from '@/components/recruitment/LetterPdfActions';
import { formatDate } from '@/lib/format-date';
import { empId } from '@/lib/employeeId';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import DateInput from '@/components/ui/DateInput';
import CandidateChooser from '@/components/recruitment/CandidateChooser';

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
  /** Status moves HR may make by hand from here. */
  nextStatuses: string[];
  acceptanceLetterUrl: string | null;
  completionLetterUrl: string | null;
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
  return (
    <Suspense fallback={null}>
      <InternshipPageInner />
    </Suspense>
  );
}

function InternshipPageInner() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const searchParams = useSearchParams();
  // From the pipeline: ?candidateId=… shows that candidate's internship; &new=1 opens the form for them.
  const candidateParam = searchParams.get('candidateId') ?? '';
  const openNew = searchParams.get('new') === '1';
  const [records, setRecords] = useState<InternshipRow[]>([]);
  const [onlyCandidate, setOnlyCandidate] = useState(candidateParam);
  const shown = onlyCandidate ? records.filter((r) => String(r.candidate.id) === onlyCandidate) : records;
  const tabs = useStatusTabs(shown, getInternshipStatus, { statuses: STATUS_OPTIONS, tones: INTERNSHIP_TONES });
  const f = useTableFilters(tabs.filtered, INTERNSHIP_FILTERS);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [modalOpen, setModalOpen] = useState(openNew && !!candidateParam);
  const [statusEdit, setStatusEdit] = useState<{ id: number; status: string; options: string[] } | null>(null);
  const [statusRemarks, setStatusRemarks] = useState('');
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const setStatus = async (row: InternshipRow, status: string, remarks?: string) => {
    setBusyId(row.id);
    try {
      const res = await fetch(`/api/recruitment/internships/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, remarks: remarks || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not update the internship');
      toast.success(status === 'Converted' ? `${row.internId} converted — continue with Selection and Offer` : `${row.internId} is now ${status}`);
      await fetchData();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update the internship');
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const issueLetter = async (row: InternshipRow, kind: 'acceptance' | 'completion') => {
    const what = kind === 'acceptance' ? 'acceptance letter' : 'completion certificate';
    const name = `${row.candidate.firstName} ${row.candidate.lastName}`.trim();
    const again = kind === 'acceptance' ? row.acceptanceLetterUrl : row.completionLetterUrl;
    const ok = await confirm({
      title: again ? `Issue the ${what} again?` : `Issue the ${what}?`,
      message: `${name} (${row.internId}) gets the ${what} as a PDF by email${kind === 'acceptance' && row.status === 'Applied' ? ', and the internship becomes Accepted' : ''}.${again ? ' A new letter number is used.' : ''}`,
      confirmLabel: 'Issue & Email',
    });
    if (!ok) return;
    setBusyId(row.id);
    try {
      const res = await fetch(`/api/recruitment/internships/${row.id}/letter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `Could not issue the ${what}`);
      if (json.email?.status === 'Sent') toast.success(`${json.referenceNo} issued and emailed to ${name}`);
      else toast.info(`${json.referenceNo} issued. Email not sent${json.email?.error ? `: ${json.email.error}` : ''}`);
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Could not issue the ${what}`);
    } finally {
      setBusyId(null);
    }
  };

  const convert = async (row: InternshipRow) => {
    const ok = await confirm({
      title: 'Convert to employee?',
      message: `${row.candidate.firstName} ${row.candidate.lastName} leaves the internship track and continues with Selection → Offer → Joining as a full-time hire.`,
      confirmLabel: 'Convert',
    });
    if (ok) await setStatus(row, 'Converted');
  };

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
    {
      key: 'nextStep',
      label: 'Next Step',
      render: (row) => {
        const busy = busyId === row.id;
        if ((row.status === 'Applied' || row.status === 'Accepted') && !row.acceptanceLetterUrl) {
          return <ActionChip tone="warning" disabled={busy} onClick={() => void issueLetter(row, 'acceptance')}>Issue Acceptance Letter</ActionChip>;
        }
        if (row.status === 'Accepted') return <ActionChip tone="info" disabled={busy} onClick={() => void setStatus(row, 'Active')}>Start Internship</ActionChip>;
        if (row.status === 'Active') return <ActionChip tone="info" disabled={busy} onClick={() => void setStatus(row, 'Completed')}>Mark Completed</ActionChip>;
        if (row.status === 'Completed' && !row.completionLetterUrl) {
          return <ActionChip tone="warning" disabled={busy} onClick={() => void issueLetter(row, 'completion')}>Issue Certificate</ActionChip>;
        }
        if (row.status === 'Completed') return <ActionChip tone="success" disabled={busy} onClick={() => void convert(row)}>Convert to Employee</ActionChip>;
        if (row.status === 'Converted') {
          return (
            <Link href={`/recruitment/offer-joining?tab=selection&candidateId=${row.candidate.id}`} className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>
              Propose Selection →
            </Link>
          );
        }
        return <span style={{ color: 'var(--text-muted)' }}>—</span>;
      },
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Recruitment"
        title="Internship"
        description="Interns who cleared the interview rounds and documents: acceptance letter → internship → completion certificate, and conversion to a full-time hire."
        actions={
          <Button type="button" variant="primary" onClick={() => setModalOpen(true)}>
            + New Internship
          </Button>
        }
      />
      {onlyCandidate && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
          Showing one candidate&apos;s internship.
          <button type="button" className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }} onClick={() => setOnlyCandidate('')}>
            Show all
          </button>
        </div>
      )}
      <StatusFilterTabs tabs={tabs} className="mb-0" />
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        searchValue={search}
        onSearchChange={(v) => setSearch(v)}
        filters={f.controls}
        onDelete={(row) => {
          if (row.status !== 'Applied') {
            toast.info(`An internship that is ${row.status} cannot be deleted — set it to Closed instead.`);
            return;
          }
          setDeleteId(row.id);
        }}
        renderRowActions={(row) => (
          <div className="flex items-center gap-1">
            <LetterPdfActions pdfUrl={row.acceptanceLetterUrl} title={`Internship Acceptance Letter — ${row.internId}`} onGenerate={() => issueLetter(row, 'acceptance')} canGenerate={false} />
            <LetterPdfActions pdfUrl={row.completionLetterUrl} title={`Internship Completion Certificate — ${row.internId}`} onGenerate={() => issueLetter(row, 'completion')} canGenerate={false} />
            {row.nextStatuses.length > 0 && (
              <button
                type="button"
                onClick={() => { setStatusEdit({ id: row.id, status: '', options: row.nextStatuses }); setStatusRemarks(''); }}
                className="text-xs font-medium hover:underline"
                style={{ color: 'var(--primary)' }}
              >
                Status
              </button>
            )}
          </div>
        )}
        emptyMessage={tabs.value ? `No ${tabs.value} internships.` : 'No internships yet. Interns who clear their interviews and documents show "Create Internship" in the pipeline.'}
      />
      {modalOpen && (
        <CreateInternshipModal
          initialCandidateId={openNew ? candidateParam : ''}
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
                  const row = records.find((r) => r.id === statusEdit.id);
                  if (!row) return;
                  if (statusEdit.status === 'Converted') {
                    setStatusEdit(null);
                    await convert(row);
                    return;
                  }
                  if (await setStatus(row, statusEdit.status, statusRemarks)) setStatusEdit(null);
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
                options={statusEdit.options.map((s) => ({ label: s, value: s }))}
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
          const res = await fetch(`/api/recruitment/internships/${deleteId}`, { method: 'DELETE' });
          if (!res.ok) toast.error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Could not delete');
          fetchData();
        }}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}

function CreateInternshipModal({ initialCandidateId, onClose, onSaved }: { initialCandidateId: string; onClose: () => void; onSaved: () => void }) {
  const [candidateId, setCandidateId] = useState(initialCandidateId);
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

  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [policies, setPolicies] = useState<PolicyOption[]>([]);

  useEffect(() => {
    Promise.all([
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
          <CandidateChooser value={candidateId} onChange={setCandidateId} />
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
