'use client';

import { useState, useEffect, useMemo } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import { InfoTip, saveError, Alert, Button, DataTable, FormModal, ConfirmDialog, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard, StatusBadge } from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useModuleStats } from '@/hooks/useModuleStats';
import type { Column, FieldDef } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';

interface Competency {
  id: number;
  code: string | null;
  name: string;
  category: string;
  type: string | null;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ApiResponse {
  data: Competency[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface Requirement {
  id: number;
  competencyId: number;
  departmentId: number | null;
  designationId: number | null;
  gradeId: number | null;
  jobRole: string | null;
  requiredLevelId: number;
  isActive: boolean;
  competency?: { id: number; name: string };
  requiredLevel?: { id: number; levelNumber: number; name: string };
}

interface NamedMaster { id: number; name: string }

interface SkillRequirementRow {
  id: number;
  skillId: number;
  departmentId: number | null;
  designationId: number | null;
  gradeId: number | null;
  jobRole: string | null;
  requiredLevelId: number;
  isActive: boolean;
  skill?: { id: number; code: string | null; name: string };
  requiredLevel?: { id: number; levelNumber: number; name: string };
}

type FormVals = Record<string, string | number | boolean | undefined>;
/** Blank / "All" select → null, so the rule applies to everyone on that axis. */
const idOrNull = (v: unknown) => (v === undefined || v === '' || v === null || Number(v) === 0 ? null : Number(v));

// Add: type a code or leave it blank for the next CMP### in sequence.
// Edit: the code is shown read-only.
const addCodeField: FieldDef = codeField();
const autoCodeField: FieldDef = { name: 'code', label: 'Code', type: 'text', disabled: true, helpText: 'Generated automatically' };

const fields: FieldDef[] = [
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. React' },
  { name: 'category', label: 'Category', type: 'text', required: true, placeholder: 'e.g. Technical, Behavioral' },
  { name: 'type', label: 'Type', type: 'text', placeholder: 'e.g. Skill, Competency' },
  { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Optional description' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

export default function CompetencyPage() {
  const [records, setRecords] = useState<Competency[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = usePersistedState('search', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [refresh, setRefresh] = useState(0);

  const { stats, refetch: refetchStats } = useModuleStats('competencies');

  // `category` is accepted by GET /api/competencies, so it filters server-side; options come from the full list.
  const [categoryFilter, setCategoryFilter] = usePersistedState('categoryFilter', '');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [initialValues, setInitialValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteId, setDeleteId] = useState<number | null>(null);

  // Role Requirements (BRD "required skill/competency" — drives Skill Matrix gaps)
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [allCompetencies, setAllCompetencies] = useState<Competency[]>([]);
  const [skillLevels, setSkillLevels] = useState<{ id: number; levelNumber: number; name: string }[]>([]);
  const [departments, setDepartments] = useState<NamedMaster[]>([]);
  const [designations, setDesignations] = useState<NamedMaster[]>([]);
  const [grades, setGrades] = useState<NamedMaster[]>([]);
  const [reqModal, setReqModal] = useState(false);
  const [editReqId, setEditReqId] = useState<number | null>(null);
  const [reqValues, setReqValues] = useState<Record<string, string | number | boolean | undefined>>({});
  const [deleteReqId, setDeleteReqId] = useState<number | null>(null);

  // Skill requirements (SkillRequirement — the skill side of the Skill Matrix gaps)
  const [skillReqs, setSkillReqs] = useState<SkillRequirementRow[]>([]);
  const [skills, setSkills] = useState<{ id: number; name: string; code: string | null }[]>([]);
  const [skillReqModal, setSkillReqModal] = useState(false);
  const [editSkillReqId, setEditSkillReqId] = useState<number | null>(null);
  const [skillReqValues, setSkillReqValues] = useState<FormVals>({});
  const [deleteSkillReqId, setDeleteSkillReqId] = useState<number | null>(null);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ page: String(page), limit: String(pager.limit), ...(search ? { search } : {}), ...(categoryFilter ? { category: categoryFilter } : {}) });
        const [res, rRes, lRes, dRes, gRes, grRes, allCRes, srRes, sRes] = await Promise.all([
          fetch(`/api/competencies?${params}`),
          fetch('/api/competency-requirements?limit=200'),
          fetch('/api/skill-levels?limit=50'),
          fetch('/api/masters/departments?limit=500'),
          fetch('/api/masters/designations?limit=500'),
          fetch('/api/masters/grades?limit=500'),
          fetch('/api/competencies?limit=500'),
          fetch('/api/skill-requirements'),
          fetch('/api/skills'),
        ]);
        if (!res.ok) throw new Error('Failed to fetch');
        const json: ApiResponse = await res.json();
        const [rJson, lJson, dJson, gJson, grJson, allCJson] = await Promise.all([rRes.json(), lRes.json(), dRes.json(), gRes.json(), grRes.json(), allCRes.json()]);
        const srJson = srRes.ok ? await srRes.json() : { data: [] };
        const sJson = sRes.ok ? await sRes.json() : { data: [] };
        if (!mounted) return;
        setRecords(json.data);
        setPagination(json.pagination);
        setRequirements(Array.isArray(rJson) ? rJson : rJson.data ?? []);
        setAllCompetencies(Array.isArray(allCJson) ? allCJson : allCJson.data ?? []);
        setSkillLevels(Array.isArray(lJson) ? lJson : lJson.data ?? []);
        setDepartments(Array.isArray(dJson) ? dJson : dJson.data ?? []);
        setDesignations(Array.isArray(gJson) ? gJson : gJson.data ?? []);
        setGrades(Array.isArray(grJson) ? grJson : grJson.data ?? []);
        setSkillReqs(Array.isArray(srJson) ? srJson : srJson.data ?? []);
        setSkills(Array.isArray(sJson) ? sJson : sJson.data ?? []);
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
  }, [page, pager.limit, search, categoryFilter, refresh]);

  const handleAdd = () => {
    setEditingId(null);
    setInitialValues({ isActive: true });
    setModalOpen(true);
  };

  const handleEdit = (row: Competency) => {
    setEditingId(row.id);
    setInitialValues({
      code: row.code ?? '',
      name: row.name,
      category: row.category,
      type: row.type ?? '',
      description: row.description ?? '',
      isActive: row.isActive,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    const payload = {
      ...values,
      type: values.type || null,
      description: values.description || null,
    };

    const url = editingId ? `/api/competencies/${editingId}` : '/api/competencies';
    const method = editingId ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.json();
      throw saveError(err, 'Save failed');
    }

    setRefresh((n) => n + 1);
    refetchStats();
  };

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/competencies/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json();
      setError(err.error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
    refetchStats();
  };

  const reqFields: FieldDef[] = [
    { name: 'competencyId', label: 'Competency', type: 'select', required: true, options: allCompetencies.map((c) => ({ label: c.name, value: c.id })) },
    { name: 'departmentId', label: 'Department (blank = all)', type: 'select', options: departments.map((d) => ({ label: d.name, value: d.id })), info: 'Leave empty to apply to every department.' },
    { name: 'designationId', label: 'Designation (blank = all)', type: 'select', options: designations.map((d) => ({ label: d.name, value: d.id })), info: 'Leave empty to apply to every designation. A designation rule wins over a department-only rule.' },
    { name: 'gradeId', label: 'Grade (blank = all)', type: 'select', options: grades.map((g) => ({ label: g.name, value: g.id })), info: 'Optional. Leave empty unless the level differs by grade.' },
    // Job Role is no longer offered; an old rule that has one shows it read-only (and keeps it).
    { name: 'jobRole', label: 'Job title (old rule)', type: 'text', disabled: true, showIf: (v) => !!v.jobRole, helpText: 'Set on an older rule. Kept as it is.' },
    { name: 'requiredLevelId', label: 'Required Level', type: 'select', required: true, options: skillLevels.map((l) => ({ label: `${l.levelNumber} · ${l.name}`, value: l.id })), info: 'The lowest level this job needs. Anyone below it shows as a gap.' },
  ];

  const submitRequirement = async (values: Record<string, string | number | boolean>) => {
    const url = editReqId ? `/api/competency-requirements/${editReqId}` : '/api/competency-requirements';
    const res = await fetch(url, {
      method: editReqId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const deleteRequirement = async (id: number) => {
    const res = await fetch(`/api/competency-requirements/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      setError((await res.json()).error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const categoryOptions = useMemo(
    () => [...new Set(allCompetencies.map((c) => c.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)).map((c) => ({ value: c, label: c })),
    [allCompetencies],
  );

  const reqFilterDefs = useMemo<FilterDef<Requirement>[]>(
    () => [
      { key: 'department', label: 'Departments', get: (r) => departments.find((d) => d.id === r.departmentId)?.name, width: 'w-48' },
      { key: 'designation', label: 'Designations', get: (r) => designations.find((d) => d.id === r.designationId)?.name, width: 'w-48' },
      { key: 'grade', label: 'Grades', get: (r) => grades.find((g) => g.id === r.gradeId)?.name, width: 'w-40' },
    ],
    [departments, designations, grades],
  );
  const reqFilters = useTableFilters(requirements, reqFilterDefs);

  const reqColumns: Column<Requirement>[] = [
    { key: 'competencyId', label: 'Competency', render: (r) => r.competency?.name ?? allCompetencies.find((c) => c.id === r.competencyId)?.name ?? `#${r.competencyId}` },
    { key: 'departmentId', label: 'Department', render: (r) => departments.find((d) => d.id === r.departmentId)?.name ?? 'All' },
    { key: 'designationId', label: 'Designation', render: (r) => designations.find((d) => d.id === r.designationId)?.name ?? 'All' },
    { key: 'gradeId', label: 'Grade', render: (r) => grades.find((g) => g.id === r.gradeId)?.name ?? 'All' },
    ...(requirements.some((r) => r.jobRole) ? [{ key: 'jobRole', label: 'Job title (old)', render: (r: Requirement) => r.jobRole || '—' }] : []),
    { key: 'requiredLevelId', label: 'Required Level', render: (r) => r.requiredLevel ? `${r.requiredLevel.levelNumber} · ${r.requiredLevel.name}` : '—' },
  ];

  // ── Skill requirements ──
  const levelLabel = (l?: { levelNumber: number; name: string }) => (l ? `${l.levelNumber} · ${l.name}` : '—');
  const skillReqFields: FieldDef[] = [
    { name: 'skillId', label: 'Skill', type: 'select', required: true, options: skills.map((s) => ({ label: s.name, value: s.id })), info: 'The skill this job needs, from the Skills master.' },
    { name: 'requiredLevelId', label: 'Required level', type: 'select', required: true, options: skillLevels.map((l) => ({ label: `${l.levelNumber} · ${l.name}`, value: l.id })), info: 'The lowest level this job needs. Anyone below it shows as a gap on the Skill Matrix.' },
    { name: 'departmentId', label: 'Department', type: 'select', options: [{ label: 'All departments', value: 0 }, ...departments.map((d) => ({ label: d.name, value: d.id }))], info: 'Pick a department, or leave "All departments".' },
    { name: 'designationId', label: 'Designation', type: 'select', options: [{ label: 'All designations', value: 0 }, ...designations.map((d) => ({ label: d.name, value: d.id }))], info: 'Pick a designation for a sharper rule. A designation rule wins over a department-only rule for the same skill.' },
    { name: 'gradeId', label: 'Grade (optional)', type: 'select', options: [{ label: 'All grades', value: 0 }, ...grades.map((g) => ({ label: g.name, value: g.id }))], info: 'Only if the level differs by grade. Usually leave "All grades".' },
    { name: 'jobRole', label: 'Job title (old rule)', type: 'text', disabled: true, showIf: (v) => !!v.jobRole, helpText: 'Set on an older rule. Kept as it is.' },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true, info: 'Untick to pause this rule without deleting it.' },
  ];

  const submitSkillRequirement = async (values: Record<string, string | number | boolean>) => {
    const payload = {
      skillId: Number(values.skillId),
      requiredLevelId: Number(values.requiredLevelId),
      departmentId: idOrNull(values.departmentId),
      designationId: idOrNull(values.designationId),
      gradeId: idOrNull(values.gradeId),
      isActive: values.isActive !== false,
      // Job Role is not offered any more: new rules get none; an edit leaves an old one untouched.
      ...(editSkillReqId ? {} : { jobRole: null }),
    };
    const url = editSkillReqId ? `/api/skill-requirements/${editSkillReqId}` : '/api/skill-requirements';
    const res = await fetch(url, {
      method: editSkillReqId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Save failed');
    setRefresh((n) => n + 1);
  };

  const deleteSkillRequirement = async (id: number) => {
    const res = await fetch(`/api/skill-requirements/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? 'Delete failed');
      return;
    }
    setRefresh((n) => n + 1);
  };

  const skillReqFilterDefs = useMemo<FilterDef<SkillRequirementRow>[]>(
    () => [
      { key: 'skill', label: 'Skills', get: (r) => r.skill?.name, width: 'w-44' },
      { key: 'department', label: 'Departments', get: (r) => departments.find((d) => d.id === r.departmentId)?.name, width: 'w-48' },
      { key: 'designation', label: 'Designations', get: (r) => designations.find((d) => d.id === r.designationId)?.name, width: 'w-48' },
    ],
    [departments, designations],
  );
  const skillReqFilters = useTableFilters(skillReqs, skillReqFilterDefs);

  const skillReqColumns: Column<SkillRequirementRow>[] = [
    { key: 'skillId', label: 'Skill', className: 'font-medium', render: (r) => r.skill?.name ?? skills.find((s) => s.id === r.skillId)?.name ?? `#${r.skillId}` },
    { key: 'departmentId', label: 'Department', render: (r) => departments.find((d) => d.id === r.departmentId)?.name ?? 'All' },
    { key: 'designationId', label: 'Designation', render: (r) => designations.find((d) => d.id === r.designationId)?.name ?? 'All' },
    ...(skillReqs.some((r) => r.gradeId) ? [{ key: 'gradeId', label: 'Grade', render: (r: SkillRequirementRow) => grades.find((g) => g.id === r.gradeId)?.name ?? 'All' }] : []),
    ...(skillReqs.some((r) => r.jobRole) ? [{ key: 'jobRole', label: 'Job title (old)', render: (r: SkillRequirementRow) => r.jobRole || '—' }] : []),
    { key: 'requiredLevelId', label: 'Required level', render: (r) => levelLabel(r.requiredLevel ?? skillLevels.find((l) => l.id === r.requiredLevelId)) },
    {
      key: 'isActive',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={r.isActive ? 'success' : 'neutral'} dot>
          {r.isActive ? 'Active' : 'Paused'}
        </StatusBadge>
      ),
    },
  ];

  const columns: Column<Competency>[] = [
    { key: 'code', label: 'Code', render: (row) => row.code ?? '—' },
    { key: 'name', label: 'Name', sortable: true, className: 'font-medium' },
    { key: 'category', label: 'Category' },
    { key: 'type', label: 'Type', render: (row) => row.type ?? '—' },
    { key: 'description', label: 'Description', render: (row) => row.description ?? '—' },
    {
      key: 'isActive',
      label: 'Status',
      render: (row) => (
        <StatusBadge tone={row.isActive ? 'success' : 'danger'} dot>
          {row.isActive ? 'Active' : 'Inactive'}
        </StatusBadge>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Competencies & Role Requirements"
        description="Competencies, plus the skill and competency requirements per job that drive Skill Matrix gaps."
        actions={
          <Button variant="primary" onClick={handleAdd}>
            + Add Competency
          </Button>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Total Competencies" value={stats.total} tone="info" />
        <KPICard label="Active" value={stats.active ?? 0} tone="success" />
        <KPICard label="Inactive" value={stats.inactive ?? 0} tone="danger" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}

      <SectionCard title="Competencies" count={loading ? undefined : pagination.total} flush>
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
          onEdit={handleEdit}
          onDelete={(row) => setDeleteId(row.id)}
          searchPlaceholder="Search by name, code or category..."
          filters={
            <div className="w-48">
              <SearchableSelect
                value={categoryFilter}
                options={[{ value: '', label: 'All Categories' }, ...categoryOptions]}
                onChange={(v) => { setCategoryFilter(String(v)); setPage(1); }}
                placeholder="All Categories"
              />
            </div>
          }
        />
      </SectionCard>

      <SectionCard
        title={<span>Skill requirements<InfoTip text="The most specific rule wins: a Designation rule beats a Department rule, and a Grade rule beats both. Leave Department, Designation and Grade as All for a rule that applies to everyone." /></span>}
        description="Which department / designation needs which skill level. Anyone below it shows as a gap on the Skill Matrix."
        count={loading ? undefined : skillReqFilters.filtered.length}
        flush
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => { setEditSkillReqId(null); setSkillReqValues({ isActive: true, departmentId: 0, designationId: 0, gradeId: 0 }); setSkillReqModal(true); }}
          >
            + Skill requirement
          </Button>
        }
      >
        <DataTable
          variant="card"
          columns={skillReqColumns}
          data={skillReqFilters.filtered}
          loading={loading}
          filters={skillReqFilters.controls}
          emptyMessage="No skill requirements yet. Add one to say which department or designation needs which skill level."
          onEdit={(r) => {
            setEditSkillReqId(r.id);
            setSkillReqValues({
              skillId: r.skillId,
              requiredLevelId: r.requiredLevelId,
              departmentId: r.departmentId ?? 0,
              designationId: r.designationId ?? 0,
              gradeId: r.gradeId ?? 0,
              jobRole: r.jobRole ?? undefined,
              isActive: r.isActive,
            });
            setSkillReqModal(true);
          }}
          onDelete={(r) => setDeleteSkillReqId(r.id)}
        />
      </SectionCard>

      <SectionCard
        title="Competency requirements"
        description="Which department / designation needs which competency level. Anyone below it shows as a gap on the Skill Matrix."
        count={loading ? undefined : reqFilters.filtered.length}
        flush
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => { setEditReqId(null); setReqValues({}); setReqModal(true); }}
          >
            + Competency requirement
          </Button>
        }
      >
        <DataTable
          variant="card"
          columns={reqColumns}
          data={reqFilters.filtered}
          loading={loading}
          filters={reqFilters.controls}
          emptyMessage="No requirements yet — the Skill Matrix will be empty until you define which roles need which competencies."
          onEdit={(r) => {
            setEditReqId(r.id);
            setReqValues({
              competencyId: r.competencyId,
              departmentId: r.departmentId ?? undefined,
              designationId: r.designationId ?? undefined,
              gradeId: r.gradeId ?? undefined,
              jobRole: r.jobRole ?? undefined,
              requiredLevelId: r.requiredLevelId,
            });
            setReqModal(true);
          }}
          onDelete={(r) => setDeleteReqId(r.id)}
        />
      </SectionCard>

      <FormModal
        title={editingId ? 'Edit Competency' : 'Add Competency'}
        fields={editingId ? [autoCodeField, ...fields] : [addCodeField, ...fields]}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel={editingId ? 'Update' : 'Create'}
      />

      <ConfirmDialog
        title="Delete Competency"
        message="Are you sure you want to soft-delete this competency?"
        isOpen={deleteId !== null}
        onConfirm={() => deleteId && handleDelete(deleteId)}
        onClose={() => setDeleteId(null)}
      />

      <FormModal
        title={editReqId ? 'Edit Requirement' : 'Add Role Requirement'}
        fields={reqFields}
        initialValues={reqValues}
        isOpen={reqModal}
        onClose={() => setReqModal(false)}
        onSubmit={submitRequirement}
        submitLabel={editReqId ? 'Update' : 'Create'}
      />

      <ConfirmDialog
        title="Delete Requirement"
        message="Remove this role requirement?"
        isOpen={deleteReqId !== null}
        onConfirm={() => deleteReqId && deleteRequirement(deleteReqId)}
        onClose={() => setDeleteReqId(null)}
      />

      <FormModal
        title={editSkillReqId ? 'Edit skill requirement' : 'Add skill requirement'}
        fields={skillReqFields}
        initialValues={skillReqValues}
        isOpen={skillReqModal}
        onClose={() => setSkillReqModal(false)}
        onSubmit={submitSkillRequirement}
        submitLabel={editSkillReqId ? 'Update' : 'Create'}
        layout="two-column"
      />

      <ConfirmDialog
        title="Delete skill requirement"
        message="Remove this skill requirement? Employees will no longer show a gap for it."
        isOpen={deleteSkillReqId !== null}
        onConfirm={() => deleteSkillReqId && deleteSkillRequirement(deleteSkillReqId)}
        onClose={() => setDeleteSkillReqId(null)}
      />
    </div>
  );
}
