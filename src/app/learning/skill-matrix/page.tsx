'use client';

import { useState, useEffect, useMemo } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { saveError, Alert, Button, Checkbox, DataTable, FormModal, InfoTip, KPICard, KPIGrid, PageHeader, PreviewButton, SearchableSelect, SectionCard, StatusBadge, StatusFilterTabs, useConfirm } from '@/components/ui';
import type { BadgeTone, Column, FieldDef } from '@/components/ui';
import { exportCsv } from '@/lib/exportCsv';
import { exportXlsx, xlsxBlob } from '@/lib/exportXlsx';
import { printTable } from '@/lib/printTable';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';

interface SkillLevel {
  id: number;
  levelNumber: number;
  name: string;
  color: string | null;
}

interface MatrixRow {
  id: number;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  departmentName: string;
  designationName: string;
  gradeName: string;
  itemType?: 'COMPETENCY' | 'SKILL';
  competencyId: number;
  competencyCode: string | null;
  competencyName: string;
  category: string;
  requiredLevelId?: number;
  requiredLevelNumber: number;
  requiredLevelName: string;
  requiredColor: string | null;
  currentLevelId: number | null;
  currentLevelNumber: number;
  currentLevelName: string;
  currentColor: string | null;
  targetLevelId: number | null;
  targetLevelName: string | null;
  gap: number;
  gapStatus: 'met' | 'open' | 'critical';
}

interface MatrixResponse {
  data: MatrixRow[];
}

// Location refetches from the server; these slice the loaded rows (the API returns
// every row, unpaged). Department / Designation come from the row itself so they work
// even when the employee directory can't be read; Employee Type needs the directory.
// Skill levels are a current snapshot with no rated-on date, so no period filter.
const MATRIX_FILTERS: FilterDef<MatrixRow>[] = [
  { key: 'department', label: 'Departments', get: (r) => r.departmentName, width: 'w-48' },
  { key: 'designation', label: 'Designations', get: (r) => r.designationName, width: 'w-48' },
];
const ITEM_FILTERS: FilterDef<MatrixRow>[] = [
  { key: 'category', label: 'Categories', get: (r) => r.category },
  { key: 'itemType', label: 'Types', get: (r) => r.itemType },
];

const views = [
  { label: 'Employee-wise', value: 'employee' },
  { label: 'Department-wise', value: 'department' },
  { label: 'Role-wise', value: 'role' },
  { label: 'Skill-wise', value: 'skill' },
];

// Gap tabs filter client-side (counts come from the fetched rows); the other
// filters still go to the API.
const GAP_STATUSES = ['critical', 'open', 'met'];
const GAP_PILL_TONES = { critical: 'danger', open: 'warning', met: 'success' } as const;
const getGapStatus = (r: MatrixRow) => r.gapStatus;

const GAP_TONE: Record<'met' | 'open' | 'critical', BadgeTone> = {
  met: 'success',
  open: 'warning',
  critical: 'danger',
};

export default function SkillMatrixPage() {
  const [records, setRecords] = useState<MatrixRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = usePersistedState('view', 'employee');
  const [search, setSearch] = usePersistedState('search', '');
  const [locationId, setLocationId] = usePersistedState('locationId', '');
  const [myTeam, setMyTeam] = useState(false);
  const [locations, setLocations] = useState<{ id: number; name: string }[]>([]);
  const [skillLevels, setSkillLevels] = useState<SkillLevel[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<MatrixRow | null>(null);

  const dir = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<MatrixRow>[]>(
    () => [...MATRIX_FILTERS, ...employeeOrgFilters<MatrixRow>(dir, (r) => dir.byId.get(r.employeeId), ['employeeType']), ...ITEM_FILTERS],
    [dir],
  );
  // Filters first, then the gap tabs — so the KPIs and tab counts follow the filters.
  const f = useTableFilters(records, filterDefs, { showReset: false });
  const tabs = useStatusTabs(f.filtered, getGapStatus, { statuses: GAP_STATUSES, tones: GAP_PILL_TONES });
  const kpis = useMemo(() => {
    const rows = f.filtered;
    return {
      employeesAssessed: new Set(rows.filter((r) => r.currentLevelId !== null).map((r) => r.employeeId)).size,
      skillsTracked: rows.length,
      openGaps: rows.filter((r) => r.gapStatus !== 'met').length,
      criticalGaps: rows.filter((r) => r.gapStatus === 'critical').length,
    };
  }, [f.filtered]);
  const { confirm } = useConfirm();
  const [needsNotice, setNeedsNotice] = useState<string | null>(null);
  const [raising, setRaising] = useState(false);
  // Gap rows currently on screen (after tabs + filters) — exactly what the button acts on.
  const openGapRows = tabs.filtered.filter((r) => r.gap > 0 && r.requiredLevelId != null);

  // Skill gap → training need (SKILL_GAP / COMPETENCY_GAP), one per employee + item, skipping open ones.
  const raiseNeeds = async () => {
    if (openGapRows.length === 0) return;
    const ok = await confirm({
      title: 'Create training needs',
      message: `Raise a training need for each of the ${openGapRows.length} gap${openGapRows.length === 1 ? '' : 's'} shown (filters applied)? Employees who already have an open need for that skill are skipped. The needs go for approval under Training Needs.`,
      confirmLabel: 'Create training needs',
    });
    if (!ok) return;
    setRaising(true);
    setError(null);
    try {
      const res = await fetch('/api/learning-automation/gap-needs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: openGapRows.map((r) => ({
            employeeId: r.employeeId,
            itemType: r.itemType ?? 'COMPETENCY',
            itemId: r.competencyId,
            currentLevelId: r.currentLevelId,
            requiredLevelId: r.requiredLevelId,
            gap: r.gap,
          })),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not create training needs');
      setNeedsNotice(`${body.created} training need(s) created (${body.withProgram} with a matching training program). ${body.skippedOpen} skipped — already had an open need. Approve them under Learning → Operations → Training Needs.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create training needs');
    } finally {
      setRaising(false);
    }
  };

  useEffect(() => {
    const loadLevels = async () => {
      try {
        const res = await fetch('/api/skill-levels?limit=100&isActive=true');
        if (res.ok) {
          const json = await res.json();
          setSkillLevels(json.data);
        }
      } catch {
        // ignore
      }
      // Filter option sources (BRD §31 — dept/role/location views).
      const pull = async (url: string, set: (v: { id: number; name: string }[]) => void) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const json = await res.json();
          const rows = (Array.isArray(json) ? json : json.data ?? []).map((r: { id: number; name?: string; departmentName?: string; designationName?: string; locationName?: string }) => ({
            id: r.id,
            name: r.name ?? r.departmentName ?? r.designationName ?? r.locationName ?? `#${r.id}`,
          }));
          set(rows);
        } catch { /* ignore */ }
      };
      void pull('/api/masters/locations?limit=200', setLocations);
    };
    void loadLevels();
  }, []);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ view });
        if (search) params.set('search', search);
        if (locationId) params.set('locationId', locationId);
        if (myTeam) params.set('myTeam', '1');
        const res = await fetch(`/api/skill-matrix?${params}`);
        if (!res.ok) throw new Error('Failed to fetch');
        const json: MatrixResponse = await res.json();
        if (!mounted) return;
        setRecords(json.data);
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
  }, [view, search, locationId, myTeam]);

  const handleEdit = (row: MatrixRow) => {
    setEditingRow(row);
    setModalOpen(true);
  };

  const handleSubmit = async (values: Record<string, string | number | boolean>) => {
    if (!editingRow) return;
    const payload = {
      employeeId: editingRow.employeeId,
      competencyId: editingRow.competencyId,
      itemType: editingRow.itemType ?? 'COMPETENCY',
      currentLevelId: Number(values.currentLevelId),
      targetLevelId: values.targetLevelId ? Number(values.targetLevelId) : null,
    };

    const res = await fetch('/api/skill-matrix', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.json();
      throw saveError(err, 'Save failed');
    }

    // optimistic reload
    const idx = records.findIndex(
      (r) =>
        r.employeeId === editingRow.employeeId &&
        r.competencyId === editingRow.competencyId &&
        (r.itemType ?? 'COMPETENCY') === (editingRow.itemType ?? 'COMPETENCY')
    );
    if (idx >= 0) {
      const current = skillLevels.find((l) => l.id === payload.currentLevelId);
      const target = skillLevels.find((l) => l.id === (payload.targetLevelId as number | null));
      const updated = [...records];
      updated[idx] = {
        ...updated[idx],
        currentLevelId: payload.currentLevelId,
        currentLevelNumber: current?.levelNumber ?? 0,
        currentLevelName: current?.name ?? '—',
        currentColor: current?.color ?? null,
        targetLevelId: (payload.targetLevelId as number | null) ?? null,
        targetLevelName: target?.name ?? null,
        gap: updated[idx].requiredLevelNumber - (current?.levelNumber ?? 0),
        gapStatus: (updated[idx].requiredLevelNumber - (current?.levelNumber ?? 0)) <= 0 ? 'met' : (updated[idx].requiredLevelNumber - (current?.levelNumber ?? 0)) === 1 ? 'open' : 'critical',
      };
      setRecords(updated);
    }
    setModalOpen(false);
  };

  const levelBadge = (name: string, color: string | null) => (
    <StatusBadge color={color ?? undefined}>{name}</StatusBadge>
  );

  const gapBadge = (gap: number, status: 'met' | 'open' | 'critical') => (
    <StatusBadge tone={GAP_TONE[status]}>
      {gap > 0 ? `-${gap}` : gap}
    </StatusBadge>
  );

  const columns: Column<MatrixRow>[] = [
    { key: 'employeeCode', label: EMP_ID_LABEL },
    { key: 'employeeName', label: 'Employee', sortable: true, className: 'font-medium' },
    { key: 'departmentName', label: 'Department' },
    { key: 'competencyName', label: 'Skill / Competency', sortable: true },
    { key: 'itemType', label: 'Type', render: (row) => <span className="capitalize">{(row.itemType ?? 'COMPETENCY').toLowerCase()}</span> },
    { key: 'category', label: 'Category' },
    { key: 'requiredLevelName', label: 'Required', render: (row) => levelBadge(row.requiredLevelName, row.requiredColor) },
    { key: 'currentLevelName', label: 'Current', render: (row) => levelBadge(row.currentLevelName, row.currentColor) },
    { key: 'targetLevelName', label: 'Target', render: (row) => (row.targetLevelName ? levelBadge(row.targetLevelName, null) : '—') },
    { key: 'gap', label: 'Gap', render: (row) => gapBadge(row.gap, row.gapStatus) },
    {
      key: 'gapStatus',
      label: 'Status',
      render: (row) => (
        <StatusBadge tone={GAP_TONE[row.gapStatus]} dot className="capitalize">
          {row.gapStatus}
        </StatusBadge>
      ),
    },
  ];

  const fields: FieldDef[] = [
    {
      name: 'currentLevelId',
      label: 'Current Level',
      type: 'select',
      required: true,
      options: skillLevels.map((l) => ({ label: `${l.levelNumber} — ${l.name}`, value: l.id })),
      info: 'The level the employee works at today, as seen by the supervisor. Example: Level 2 for a welder who works alone on simple joints. Changing it restarts the level\'s validity period.',
    },
    {
      name: 'targetLevelId',
      label: 'Target Level',
      type: 'select',
      options: [{ label: '— None —', value: 0 }, ...skillLevels.map((l) => ({ label: `${l.levelNumber} — ${l.name}`, value: l.id }))],
      info: 'A personal goal level for this employee, for development talks. The gap is still worked out from the level the job needs. Leave None if not needed.',
    },
  ];

  const initialValues = editingRow
    ? {
        currentLevelId: editingRow.currentLevelId ?? skillLevels[0]?.id ?? 0,
        targetLevelId: editingRow.targetLevelId ?? 0,
      }
    : {};

  // Export / preview / print what is on screen: the filters and gap tab applied.
  const exportRows = () => tabs.filtered.map((r) => ({
    [EMP_ID_LABEL]: r.employeeCode, Employee: r.employeeName, Department: r.departmentName, Role: r.designationName,
    Grade: r.gradeName, Type: r.itemType ?? 'COMPETENCY', Item: r.competencyName, Category: r.category,
    Required: r.requiredLevelName, Current: r.currentLevelName, Target: r.targetLevelName ?? '',
    Gap: r.gap, Status: r.gapStatus,
  }));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning · Skill Matrix"
        title="Skill Gap List"
        description={<>Required vs current proficiency per employee and skill — open gaps drive training nominations.<InfoTip text="The required level comes from the role requirements for each job. Gap = required − current: 1 level short is open, 2 or more is critical. Raise training needs for the gaps shown and they go for approval under Training Needs." /></>}
        actions={
          <>
            <Button variant="primary" disabled={raising || openGapRows.length === 0} onClick={() => void raiseNeeds()}>
              {raising ? 'Creating…' : `Create training needs (${openGapRows.length})`}
            </Button>
            <PreviewButton
              source={async () => xlsxBlob(exportRows(), 'Skill Matrix')} disabled={!tabs.filtered.length}
              title="Skill Matrix"
              fileName="skill-matrix.xlsx"
              size="md"
            />
            <Button
              variant="secondary"
              onClick={() => exportCsv('skill-matrix.csv', exportRows())}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              onClick={() => exportXlsx('skill-matrix.xlsx', exportRows(), 'Skill Matrix')}
            >
              Export Excel
            </Button>
            <Button
              variant="secondary"
              onClick={() => printTable('Skill Matrix', [
                { label: EMP_ID_LABEL, value: (r: { employeeCode: string }) => r.employeeCode },
                { label: 'Employee', value: (r: { employeeName: string }) => r.employeeName },
                { label: 'Department', value: (r: { departmentName: string | null }) => r.departmentName },
                { label: 'Item', value: (r: { competencyName: string }) => r.competencyName },
                { label: 'Required', value: (r: { requiredLevelName: string | null }) => r.requiredLevelName },
                { label: 'Current', value: (r: { currentLevelName: string | null }) => r.currentLevelName },
                { label: 'Gap', value: (r: { gap: number }) => r.gap },
                { label: 'Status', value: (r: { gapStatus: string }) => r.gapStatus },
              ], records)}
              title="Print or save as PDF via the browser print dialog"
            >
              Print / PDF
            </Button>
          </>
        }
      />

      <KPIGrid columns={4}>
        <KPICard label="Employees Assessed" value={kpis.employeesAssessed} tone="info" />
        <KPICard label="Skills Tracked" value={kpis.skillsTracked} tone="info" />
        <KPICard label="Open Gaps" value={kpis.openGaps} tone="warning" />
        <KPICard label="Critical Gaps" value={kpis.criticalGaps} tone="danger" />
      </KPIGrid>

      {error && <Alert tone="danger">{error}</Alert>}
      {needsNotice && <Alert tone="success" onDismiss={() => setNeedsNotice(null)}>{needsNotice}</Alert>}

      <StatusFilterTabs tabs={tabs} />
      <SectionCard title="Skill Gaps" count={loading ? undefined : tabs.filtered.length} flush>
        <DataTable
          variant="card"
          columns={columns}
          data={tabs.filtered}
          // Key rows by what they are (kind + employee + item) rather than the API's
          // computed id, so the table never depends on how that number is built.
          rowKey={(r) => `${r.itemType ?? 'COMPETENCY'}-${r.employeeId}-${r.competencyId}`}
          loading={loading}
          emptyMessage={tabs.value ? `No ${tabs.value} skill gaps.` : undefined}
          onEdit={handleEdit}
          searchValue={search}
          searchPlaceholder="Search employee or skill..."
          onSearchChange={setSearch}
          filters={
            <>
              <div className="w-40">
                <SearchableSelect
                  value={view}
                  options={views}
                  onChange={(v) => { if (v !== '') setView(String(v)); }}
                  placeholder="View"
                />
              </div>
              <div className="w-44">
                <SearchableSelect
                  value={locationId}
                  options={locations.map((l) => ({ label: l.name, value: l.id }))}
                  onChange={(v) => setLocationId(String(v))}
                  placeholder="All Locations"
                />
              </div>
              {f.controls}
              <Checkbox
                checked={myTeam}
                onChange={(c) => setMyTeam(c)}
                label="My Team"
              />
              {(search !== '' || locationId !== '' || f.activeCount > 0) && (
                <ResetFiltersButton count={[(search !== ''), (locationId !== '')].filter(Boolean).length + f.activeCount} onClick={() => { setSearch(''); setLocationId(''); f.reset(); }} />
              )}
            </>
          }
        />
      </SectionCard>

      <FormModal
        title={editingRow ? `Update Level — ${editingRow.employeeName} · ${editingRow.competencyName}` : 'Update Level'}
        fields={fields}
        initialValues={initialValues}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitLabel="Save"
      />
    </div>
  );
}
