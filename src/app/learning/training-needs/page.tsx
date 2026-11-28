'use client';

import { Suspense, useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, PeriodFilter, StatusBadge, StatusPillTabs, RowIconButton } from '@/components/ui';
import type { BadgeTone, Column, FieldDef } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import type { ReportPeriod } from '@/lib/reportPeriod';
import { empId } from '@/lib/employeeId';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';

interface TrainingNeed {
  id: number;
  employeeId: number;
  competencyId: number | null;
  trainingProgramId: number | null;
  source: string;
  reason: string | null;
  priority: string;
  status: string;
  tnaReference: string | null;
  tnaYear: number | null;
  category: string | null;
  skillId: number | null;
  currentLevelId: number | null;
  requiredLevelId: number | null;
  gapLevel: string | null;
  businessImpact: string | null;
  isMandatory: boolean;
  proposedMethod: string | null;
  proposedTrainer: string | null;
  targetDate: string | null;
  estimatedCost: number | string | null;
  managerRemarks: string | null;
  createdAt: string;
}

interface ApiResponse {
  data: TrainingNeed[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const STATUS_TONE: Record<string, BadgeTone> = {
  APPROVED: 'success',
  RESOLVED: 'success',
  REJECTED: 'danger',
  RETURNED: 'warning',
};

// TNA lifecycle. The list is server-paged, so the pills carry no counts and
// the selected status goes to the API as `status`.
const NEED_STATUSES = ['DRAFT', 'SUBMITTED', 'PENDING', 'RETURNED', 'APPROVED', 'REJECTED', 'PLANNED', 'RESOLVED'];
const getNeedStatus = (n: TrainingNeed) => n.status;
// The API accepts `source`, `priority`, `tnaYear` and `programId`; all go server-side.
const PRIORITY_OPTIONS = [{ value: 'LOW', label: 'Low' }, { value: 'MEDIUM', label: 'Medium' }, { value: 'HIGH', label: 'High' }];

const fields: FieldDef[] = [
  { name: 'employeeId', label: 'Employee', type: 'select', required: true, typeToSearch: true, placeholder: 'Choose an employee',
    info: 'The person who needs the training.' },
  { name: 'competencyId', label: 'Competency', type: 'select', typeToSearch: true, placeholder: 'Optional',
    info: 'A wider ability the gap belongs to, such as Quality Awareness. Leave empty if the need is about one skill only.' },
  { name: 'trainingProgramId', label: 'Training Program', type: 'select', typeToSearch: true, placeholder: 'Optional',
    info: 'The course you think will close the gap. Leave empty if you are not sure yet — it can be chosen later when planning.' },
  // §8: source options mirror TNA_SOURCES in @/lib/validations/learning.
  { name: 'source', label: 'Source', type: 'select', options: [
    { value: 'SKILL_GAP', label: 'Skill Gap' },
    { value: 'COMPETENCY_GAP', label: 'Competency Gap' },
    { value: 'PERFORMANCE', label: 'Performance' },
    { value: 'MANAGER_RECOMMENDATION', label: 'Manager Recommendation' },
    { value: 'EMPLOYEE_REQUEST', label: 'Employee Request' },
    { value: 'MANDATORY', label: 'Mandatory' },
    { value: 'NEW_JOINING', label: 'New Joining' },
    { value: 'PROMOTION', label: 'Promotion' },
    { value: 'TRANSFER', label: 'Transfer' },
    { value: 'BUSINESS_REQUIREMENT', label: 'Business Requirement' },
    { value: 'CAREER_DEVELOPMENT', label: 'Career Development' },
    { value: 'AUDIT_FINDING', label: 'Audit Finding' },
    { value: 'CUSTOMER_REQUIREMENT', label: 'Customer Requirement' },
    { value: 'LEGAL_REGULATORY', label: 'Legal / Regulatory' },
    { value: 'SUCCESSION_PLANNING', label: 'Succession Planning' },
    { value: 'REFRESHER', label: 'Refresher' },
    // legacy values still accepted by the API
    { value: 'EMPLOYEE', label: 'Employee (legacy)' },
    { value: 'GAP', label: 'Gap (legacy)' },
    { value: 'MANAGER', label: 'Manager (legacy)' },
    { value: 'SYSTEM', label: 'System (legacy)' },
    { value: 'OTHER', label: 'Other' },
  ], defaultValue: 'SKILL_GAP', info: 'Where this need came from. Example: Skill Gap when the skill matrix shows the person below the level their job needs.' },
  { name: 'priority', label: 'Priority', type: 'select', options: [
    { value: 'LOW', label: 'Low' },
    { value: 'MEDIUM', label: 'Medium' },
    { value: 'HIGH', label: 'High' },
  ], defaultValue: 'MEDIUM', info: 'How soon the training is needed. High needs are planned first.' },
  { name: 'reason', label: 'Reason', type: 'textarea', placeholder: 'Why is this training needed?' },
  // §7.2 extended TNA attributes (all optional).
  { name: 'tnaYear', label: 'TNA Year', type: 'number', placeholder: 'e.g. 2026',
    info: 'The yearly training plan this need goes into. Example: 2026.' },
  { name: 'category', label: 'Category', type: 'text', placeholder: 'e.g. Technical',
    info: 'A simple group for reports, such as Technical, Safety or Soft Skills. Leave empty if not needed.' },
  { name: 'skillId', label: 'Skill', type: 'select', typeToSearch: true, placeholder: 'Optional',
    info: 'The exact skill the person is short of, such as Machine Setting. Leave empty if the need is not about one skill.' },
  { name: 'currentLevelId', label: 'Current Level', type: 'select', placeholder: 'Level now',
    info: 'How good the person is at this skill today. Example: 1 · Beginner.' },
  { name: 'requiredLevelId', label: 'Required Level', type: 'select', placeholder: 'Level needed',
    info: 'The level their job needs. The gap is the difference between this and the current level.' },
  { name: 'gapLevel', label: 'Gap Level', type: 'select', options: [
    { value: 'LOW', label: 'Low' },
    { value: 'MEDIUM', label: 'Medium' },
    { value: 'HIGH', label: 'High' },
    { value: 'CRITICAL', label: 'Critical' },
  ], info: 'How big the gap is. Critical means the person cannot do the job safely or correctly without this training.' },
  { name: 'isMandatory', label: 'Mandatory', type: 'checkbox', info: 'Tick if the training is required by law, a customer or company rule, so it cannot be skipped.' },
  { name: 'businessImpact', label: 'Business Impact', type: 'textarea', info: 'What goes wrong today because of the gap. Example: more rejects on Line 2.' },
  { name: 'proposedMethod', label: 'Proposed Method', type: 'text', placeholder: 'e.g. Classroom / Online', info: 'How the training could be given: Classroom, Online, On the Job, etc.' },
  { name: 'proposedTrainer', label: 'Proposed Trainer', type: 'text', info: 'Name of a person or vendor who could teach it. Leave empty if not known.' },
  { name: 'targetDate', label: 'Target Date', type: 'date', info: 'The date by which the training should be done.' },
  { name: 'estimatedCost', label: 'Estimated Cost', type: 'number', info: 'Rough cost in rupees, if known. Leave empty for in-house training with no cost.' },
  { name: 'managerRemarks', label: 'Manager Remarks', type: 'textarea', info: 'Any note from the manager for the approver.' },
];

const SOURCE_OPTIONS = (fields.find((f) => f.name === 'source')?.options ?? []).map((o) => ({ value: String(o.value), label: o.label }));
const THIS_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 6 }, (_, i) => String(THIS_YEAR + 1 - i)).map((y) => ({ value: y, label: y }));

// ── Period: Monthly / Weekly / Day, or All time ────────────────────────────
/** Calendar day ("YYYY-MM-DD") of a date-only value, or the local day of a timestamp. */
function dayKey(v: string | null | undefined): string {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(v)) return v.slice(0, 10);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "All time" pill + the shared PeriodFilter; picking a period turns All time off. */
function PeriodControl({ basis, allTime, setAllTime, period, setPeriod }: {
  basis: string; allTime: boolean; setAllTime: (v: boolean) => void; period: ReportPeriod; setPeriod: (p: ReportPeriod) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {basis && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{basis}</span>}
      <button
        type="button"
        aria-pressed={allTime}
        onClick={() => setAllTime(!allTime)}
        className={`inline-flex h-7 items-center whitespace-nowrap rounded-full border px-3 text-[11px] font-medium transition-colors ${
          allTime
            ? 'border-transparent bg-[var(--primary)] text-white shadow-sm'
            : 'border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        All time
      </button>
      <div className={allTime ? 'opacity-60' : undefined}>
        <PeriodFilter value={period} onChange={(p) => { setPeriod(p); setAllTime(false); }} />
      </div>
    </div>
  );
}

// useSearchParams needs a Suspense boundary for the static prerender.
export default function TrainingNeedsPage() {
  return (
    <Suspense fallback={null}>
      <TrainingNeedsContent />
    </Suspense>
  );
}

interface Lookup { value: number; label: string }

/** Pre-fill keys accepted in the URL, mapped to form fields. */
const PREFILL_PARAMS: [string, string][] = [
  ['employeeId', 'employeeId'],
  ['skillId', 'skillId'],
  ['currentLevelId', 'currentLevelId'],
  ['requiredLevelId', 'requiredLevelId'],
  ['programId', 'trainingProgramId'],
];

function TrainingNeedsContent() {
  const searchParams = useSearchParams();
  const [records, setRecords] = useState<TrainingNeed[]>([]);
  const waiting = useWaitingManagers('TRAINING', records);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = usePersistedState('search', '');
  const tabs = useStatusTabs<TrainingNeed>([], getNeedStatus, { statuses: NEED_STATUSES, hideCounts: true });
  const statusFilter = tabs.value.toUpperCase();
  const [priorityFilter, setPriorityFilter] = usePersistedState('priorityFilter', '');
  const [sourceFilter, setSourceFilter] = useState('');
  const [programFilter, setProgramFilter] = useState('');
  const [yearFilter, setYearFilter] = usePersistedState('yearFilter', '');
  const [programs, setPrograms] = useState<{ value: string; label: string }[]>([]);
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [refresh, setRefresh] = useState(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const [skills, setSkills] = useState<Lookup[]>([]);
  const [competencies, setCompetencies] = useState<Lookup[]>([]);
  const [levels, setLevels] = useState<Lookup[]>([]);

  // Needs carry only ids — show the person, skill and level by name instead.
  const directory = useEmployeeDirectory();

  // Period (by the date the need was raised) and Department / Designation /
  // Employee Type. The list is server-paged and the API has no date or org
  // params, so these narrow the page that is loaded.
  const { period, setPeriod, from, to } = useReportPeriod();
  const [allTime, setAllTime] = usePersistedState('allTime', true);
  const inPeriod = useCallback((v: string | null | undefined) => {
    if (allTime) return true;
    const k = dayKey(v);
    return !!k && k >= from && k <= to;
  }, [allTime, from, to]);
  const periodRows = useMemo(() => records.filter((r) => inPeriod(r.createdAt)), [records, inPeriod]);
  const orgDefs = useMemo<FilterDef<TrainingNeed>[]>(() => employeeOrgFilters<TrainingNeed>(directory, (r) => directory.byId.get(r.employeeId)), [directory]);
  const f = useTableFilters(periodRows, orgDefs);
  const narrowed = !allTime || f.activeCount > 0;

  const employeeLabel = (id: number) => {
    const e = directory.byId.get(id);
    return e ? `${e.name} (${empId(e)})` : directory.loading ? '…' : `#${id}`;
  };
  const programLabel = (id: number | null) => (id == null ? '—' : programs.find((p) => p.value === String(id))?.label ?? `#${id}`);
  const lookupLabel = (list: Lookup[], id: number | null) => (id == null ? '' : list.find((o) => o.value === id)?.label ?? `#${id}`);
  const skillCell = (row: TrainingNeed) => {
    if (row.skillId == null && row.competencyId == null) return '';
    const name = row.skillId != null ? lookupLabel(skills, row.skillId) : lookupLabel(competencies, row.competencyId);
    const gap = row.currentLevelId != null || row.requiredLevelId != null
      ? ` (${lookupLabel(levels, row.currentLevelId) || '?'} → ${lookupLabel(levels, row.requiredLevelId) || '?'})`
      : '';
    return `${name}${gap}`;
  };

  // The form picks everything by name instead of typing an internal number.
  // Active employees only, plus the one already on the record being edited.
  const editingEmployee = editingId ? Number(initialValues.employeeId) : null;
  const formFields: FieldDef[] = useMemo(() => {
    const employeeOptions = [...directory.byId.values()]
      .filter((e) => e.isActive || e.id === editingEmployee)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => ({ value: e.id, label: `${e.name} (${empId(e)})${e.department ? ` — ${e.department}` : ''}` }));
    const options: Record<string, Lookup[]> = {
      employeeId: employeeOptions,
      trainingProgramId: programs.map((p) => ({ value: Number(p.value), label: p.label })),
      competencyId: competencies,
      skillId: skills,
      currentLevelId: levels,
      requiredLevelId: levels,
    };
    return fields.map((f) => (options[f.name] ? { ...f, options: options[f.name] } : f));
  }, [directory.byId, editingEmployee, programs, competencies, skills, levels]);

  useEffect(() => {
    const load = (url: string, map: (r: Record<string, unknown>) => Lookup, set: (l: Lookup[]) => void) =>
      fetch(url)
        .then((r) => (r.ok ? r.json() : { data: [] }))
        .then((j: { data?: Record<string, unknown>[] }) => set(Array.isArray(j.data) ? j.data.map(map) : []))
        .catch(() => set([]));
    void load('/api/skills?limit=500', (r) => ({ value: Number(r.id), label: String(r.name) }), setSkills);
    void load('/api/competencies?limit=500', (r) => ({ value: Number(r.id), label: String(r.name) }), setCompetencies);
    void load('/api/skill-levels?limit=500', (r) => ({ value: Number(r.id), label: `${r.levelNumber} · ${r.name}` }), setLevels);
  }, []);

  // Opened from the skill matrix or a profile (?employeeId=&skillId=&…): start a new need with those filled.
  // Done while rendering (not in an effect) so the form opens on the first paint.
  const query = searchParams.toString();
  const [handledQuery, setHandledQuery] = useState<string | null>(null);
  if (query !== handledQuery) {
    setHandledQuery(query);
    const preset: Record<string, number> = {};
    for (const [param, field] of PREFILL_PARAMS) {
      const n = Number(searchParams.get(param));
      if (n > 0) preset[field] = n;
    }
    if (Object.keys(preset).length) {
      setEditingId(null);
      setInitialValues({ source: 'SKILL_GAP', priority: 'MEDIUM', ...preset });
      setModalOpen(true);
    }
  }

  useEffect(() => {
    fetch('/api/training-programs')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: { id: number; name: string }[]) => setPrograms(Array.isArray(list) ? list.map((p) => ({ value: String(p.id), label: p.name })) : []))
      .catch(() => setPrograms([]));
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        // A period / employee filter needs every row, not one server page: load up to 1000 and page here.
        const params = new URLSearchParams({ page: String(narrowed ? 1 : page), limit: String(narrowed ? 1000 : pager.limit), ...(search ? { search } : {}), ...(statusFilter ? { status: statusFilter } : {}), ...(priorityFilter ? { priority: priorityFilter } : {}), ...(sourceFilter ? { source: sourceFilter } : {}), ...(programFilter ? { programId: programFilter } : {}), ...(yearFilter ? { tnaYear: yearFilter } : {}) });
        const res = await fetch(`/api/training-needs?${params}`);
        if (!res.ok) throw new Error('Failed to fetch');
        const json: ApiResponse = await res.json();
        if (!mounted) return;
        setRecords(json.data);
        setPagination(json.pagination);
      } catch (err) {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Unknown error');
      } finally {
        if (!mounted) return;
        setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [page, pager.limit, search, statusFilter, priorityFilter, sourceFilter, programFilter, yearFilter, refresh, narrowed]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({ source: 'SKILL_GAP', priority: 'MEDIUM' });
    setModalOpen(true);
  };

  const handleEdit = (row: TrainingNeed) => {
    setEditingId(row.id);
    setInitialValues({
      employeeId: row.employeeId,
      competencyId: row.competencyId ?? '',
      trainingProgramId: row.trainingProgramId ?? '',
      source: row.source,
      priority: row.priority,
      reason: row.reason ?? '',
      tnaYear: row.tnaYear ?? '',
      category: row.category ?? '',
      skillId: row.skillId ?? '',
      currentLevelId: row.currentLevelId ?? '',
      requiredLevelId: row.requiredLevelId ?? '',
      gapLevel: row.gapLevel ?? '',
      isMandatory: row.isMandatory ?? false,
      businessImpact: row.businessImpact ?? '',
      proposedMethod: row.proposedMethod ?? '',
      proposedTrainer: row.proposedTrainer ?? '',
      targetDate: row.targetDate ? String(row.targetDate).slice(0, 10) : '',
      estimatedCost: row.estimatedCost ?? '',
      managerRemarks: row.managerRemarks ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const payload = {
      ...values,
      competencyId: values.competencyId || null,
      trainingProgramId: values.trainingProgramId || null,
      reason: values.reason || null,
    };
    const url = editingId ? `/api/training-needs/${editingId}` : '/api/training-needs';
    const method = editingId ? 'PUT' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) {
      const err = await res.json();
      throw saveError(err, 'Save failed');
    }
    setRefresh((n) => n + 1);
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/training-needs/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const handleApprove = async (id: number, action: 'APPROVE' | 'REJECT' | 'RETURN' | 'RESUBMIT') => {
    const res = await fetch(`/api/training-needs/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Action failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const columns: Column<TrainingNeed>[] = [
    { key: 'employeeId', label: 'Employee', render: (row) => <span className="font-medium">{employeeLabel(row.employeeId)}</span>, sortValue: (row) => employeeLabel(row.employeeId) },
    { key: 'skillId', label: 'Skill / Gap', render: (row) => skillCell(row) || '—', sortValue: (row) => skillCell(row) },
    { key: 'trainingProgramId', label: 'Program', render: (row) => programLabel(row.trainingProgramId), sortValue: (row) => programLabel(row.trainingProgramId) },
    { key: 'source', label: 'Source' },
    { key: 'priority', label: 'Priority' },
    { key: 'reason', label: 'Reason', render: (row) => row.reason ?? '—' },
    {
      key: 'status',
      label: 'Status',
      render: (row) => (
        <div>
          <StatusBadge tone={STATUS_TONE[row.status] ?? 'warning'}>{row.status}</StatusBadge>
          <WaitingManagerNote row={waiting.get(row.id)} />
        </div>
      ),
    },
    {
      key: 'actions',
      label: 'Approve',
      render: (row) =>
        row.status === 'SUBMITTED' || row.status === 'DRAFT' || row.status === 'PENDING' ? (
          <div className="flex gap-1.5">
            <RowIconButton kind="approve" onClick={() => handleApprove(row.id, 'APPROVE')} />
            <Button size="xs" variant="secondary" onClick={() => handleApprove(row.id, 'RETURN')} style={{ color: 'var(--color-warning)' }}>Return</Button>
            <RowIconButton kind="reject" onClick={() => handleApprove(row.id, 'REJECT')} />
          </div>
        ) : row.status === 'RETURNED' ? (
          <Button size="xs" variant="primary" onClick={() => handleApprove(row.id, 'RESUBMIT')}>Resubmit</Button>
        ) : '—',
    },
  ];

  const shown = f.filtered;
  const pending = shown.filter((r) => r.status === 'DRAFT' || r.status === 'SUBMITTED' || r.status === 'PENDING').length;
  const approved = shown.filter((r) => r.status === 'APPROVED').length;
  const highPriority = shown.filter((r) => r.priority === 'HIGH').length;
  const scopeNote = narrowed ? 'Matching the filters' : 'Shown on this page';

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Need Analysis (TNA)"
        description="Raise and approve training needs captured from skill gaps, reviews and manager inputs."
        actions={
          <Button variant="primary" onClick={handleAdd}>
            + Raise Training Need
          </Button>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Total Needs" value={pagination.total} tone="info" subtitle={narrowed ? `${shown.length} match the period / filters` : undefined} />
        <KPICard label="Pending Approval" value={pending} tone="warning" subtitle={scopeNote} />
        <KPICard label="Approved" value={approved} tone="success" subtitle={scopeNote} />
        <KPICard label="High Priority" value={highPriority} tone="danger" subtitle={scopeNote} />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusPillTabs items={tabs.items} value={tabs.value} onChange={(v) => { tabs.setValue(v); setPage(1); }} className="" />
        <PeriodControl basis="Raised" allTime={allTime} setAllTime={setAllTime} period={period} setPeriod={setPeriod} />
      </div>
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        pagination={narrowed ? undefined : pagination}
        loading={loading}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        onEdit={handleEdit}
        onDelete={(row) => setDeleteId(row.id)}
        searchValue={search}
        searchPlaceholder="Search reason..."
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        filters={
          <>
            <div className="w-44">
              <SearchableSelect value={priorityFilter} options={[{ value: '', label: 'All Priorities' }, ...PRIORITY_OPTIONS]} onChange={(v) => { setPriorityFilter(String(v)); setPage(1); }} placeholder="All Priorities" />
            </div>
            <div className="w-52">
              <SearchableSelect value={sourceFilter} options={[{ value: '', label: 'All Sources' }, ...SOURCE_OPTIONS]} onChange={(v) => { setSourceFilter(String(v)); setPage(1); }} placeholder="All Sources" />
            </div>
            <div className="w-52">
              <SearchableSelect value={programFilter} options={[{ value: '', label: 'All Programs' }, ...programs]} onChange={(v) => { setProgramFilter(String(v)); setPage(1); }} placeholder="All Programs" />
            </div>
            <div className="w-36">
              <SearchableSelect value={yearFilter} options={[{ value: '', label: 'All Years' }, ...YEAR_OPTIONS]} onChange={(v) => { setYearFilter(String(v)); setPage(1); }} placeholder="All Years" />
            </div>
            {f.controls}
            {(search !== '' || priorityFilter !== '' || yearFilter !== '') && (
              <ResetFiltersButton count={[(search !== ''), (priorityFilter !== ''), (yearFilter !== '')].filter(Boolean).length} onClick={() => { setSearch(''); setPriorityFilter(''); setYearFilter(''); setPage(1); }} />
            )}
          </>
        }
        emptyMessage={narrowed && records.length > 0 ? 'No training needs match the period or filters.' : tabs.value ? `No ${tabs.value.replace(/_/g, ' ')} training needs.` : 'No training needs yet.'}
      />

      <FormModal
        title={editingId ? 'Edit Training Need' : 'Raise Training Need'}
        fields={formFields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete Training Need"
        message="Are you sure you want to delete this training need request?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
