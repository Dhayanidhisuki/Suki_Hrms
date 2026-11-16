/**
 * Goal Assignment Coverage.
 *
 * For one performance cycle: who has been assigned goals, who has accepted,
 * and — the reason the report exists — who has nothing at all. Driven from
 * the employee population rather than from goal sets, so an employee with no
 * record still appears as a row.
 *
 * Read-only. Nothing here advances a workflow.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, DataTable, ExportExcelButton, KPICard, KPIGrid, PageHeader, PreviewButton, SearchableSelect, SectionCard, StatusBadge, Spinner, xlsxPreviewSource, type BadgeTone, type Column } from '@/components/ui';
import type { Cell } from '@/lib/reportXlsx';
import { ReportChartCard, ReportDonutChart } from '@/components/ui/ReportCharts';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';

interface Row {
  // DataTable keys rows by `id`; coverage is per employee, and an employee
  // with no goal set has no goalSetId to key on.
  id: number;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  designation: string | null;
  department: string | null;
  joinDate: string | null;
  reportingManager: string | null;
  goalSetId: number | null;
  status: string;
  fromTemplate: boolean;
  kraCount: number;
  kpiCount: number;
  submittedAt: string | null;
  acceptedAt: string | null;
  returnedAt: string | null;
  employeeRemark: string | null;
  pendingDays: number | null;
}

interface Summary {
  eligible: number;
  withGoals: number;
  notAssigned: number;
  accepted: number;
  assignedPct: number;
  acceptedPct: number;
  byStatus: Record<string, number>;
  joinedAfterCycle: number;
  shown: number;
}

interface Cycle {
  id: number;
  code: string;
  name: string;
  startDate?: string;
  endDate?: string;
  goalSettingEnd?: string;
  status?: string;
}

interface Department { id: number; name: string }

const EMPTY_SUMMARY: Summary = {
  eligible: 0, withGoals: 0, notAssigned: 0, accepted: 0,
  assignedPct: 0, acceptedPct: 0, byStatus: {}, joinedAfterCycle: 0, shown: 0,
};

const STATUSES = ['NOT_ASSIGNED', 'DRAFT', 'PENDING_ACCEPTANCE', 'ACCEPTED', 'RETURNED', 'COMPLETED'];

const STATUS_TONE: Record<string, BadgeTone> = {
  NOT_ASSIGNED: 'danger',
  DRAFT: 'neutral',
  PENDING_ACCEPTANCE: 'warning',
  ACCEPTED: 'success',
  RETURNED: 'danger',
  COMPLETED: 'info',
};

const titleCase = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const day = (s: string | null) => s?.slice(0, 10) ?? '';

/** Excel header → on-screen column, where the names differ (for the export order). */
const GOAL_EXPORT_ALIASES: Record<string, string> = {
  'Employee Name': 'Employee',
  'Reporting Manager': 'Manager',
  KRAs: 'KRAs / KPIs',
  KPIs: 'KRAs / KPIs',
  'Assigned On': 'Assigned',
  'Days Pending': 'Waiting',
};

export default function GoalCoverageReportPage() {
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [cycleId, setCycleId] = useState('');
  const [departmentId, setDepartmentId] = usePersistedState('departmentId', '');
  const [status, setStatus] = usePersistedState('status', '');
  const [q, setQ] = usePersistedState('q', '');

  const [cycle, setCycle] = useState<Cycle | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filter sources. The cycle drives everything, so default to the first
  // Active one — a coverage report with no cycle selected shows nothing and
  // looks broken.
  const loadFilters = useCallback(async () => {
    try {
      const [cyclesRes, deptRes] = await Promise.all([
        fetch('/api/masters/performance-cycles'),
        fetch('/api/masters/departments?limit=500'),
      ]);
      const cyclesBody = cyclesRes.ok ? await cyclesRes.json() : {};
      const deptBody = deptRes.ok ? await deptRes.json() : {};
      const cycleList: Cycle[] = cyclesBody.data ?? [];
      setCycles(cycleList);
      setDepartments(deptBody.data ?? []);
      const preferred = cycleList.find((c) => c.status === 'ACTIVE') ?? cycleList[0];
      if (preferred) setCycleId(String(preferred.id));
    } catch {
      setError('Could not load cycles and departments.');
    }
  }, []);

  // Same fetch-in-effect shape every list screen in this app uses.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadFilters(); }, [loadFilters]);

  const fetchData = useCallback(async () => {
    if (!cycleId) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        cycleId,
        ...(departmentId ? { departmentId } : {}),
        ...(status ? { status } : {}),
        ...(q ? { q } : {}),
      });
      const res = await fetch(`/api/reports/performance/goal-coverage?${params}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to load coverage');
      const body = await res.json();
      setCycle(body.cycle ?? null);
      setRows(((body.data ?? []) as Omit<Row, 'id'>[]).map((r) => ({ ...r, id: r.employeeId })));
      setSummary(body.summary ?? EMPTY_SUMMARY);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
      setRows([]);
      setSummary(EMPTY_SUMMARY);
    } finally {
      setLoading(false);
    }
  }, [cycleId, departmentId, status, q]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void fetchData(); }, [fetchData]);

  // Cycle / department / status / search above refetch. The missing dimensions
  // slice the loaded rows: designation and manager from the row, employee type
  // from the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Row>[]>(() => [
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    ...(directory.byId.size > 0
      ? ([{ key: 'employeeType', label: 'Employee Types', get: (r) => directory.byId.get(r.employeeId)?.employeeType }] as FilterDef<Row>[])
      : []),
    { key: 'manager', label: 'Managers', get: (r) => r.reportingManager },
  ], [directory]);
  const tableFilters = useTableFilters(rows, filterDefs);
  const shownRows = tableFilters.filtered;

  // Export follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  // Headers + rows for both Export Excel and its Preview (the shared formatted workbook).
  const buildSheet = useCallback((): readonly [string[], Cell[][]] => {
    const headers = [
      EMP_ID_LABEL, 'Employee Name', 'Designation', 'Department', 'Join Date', 'Reporting Manager',
      'Status', 'From Template', 'KRAs', 'KPIs', 'Assigned On', 'Accepted On', 'Returned On',
      'Days Pending', 'Employee Remark',
    ];
    const sheetRows: Cell[][] = shownRows.map((r) => [
      r.employeeCode,
      r.employeeName,
      r.designation ?? '',
      r.department ?? '',
      day(r.joinDate),
      r.reportingManager ?? '',
      titleCase(r.status),
      r.goalSetId ? (r.fromTemplate ? 'Yes' : 'No') : '',
      r.goalSetId ? r.kraCount : '',
      r.goalSetId ? r.kpiCount : '',
      day(r.submittedAt),
      day(r.acceptedAt),
      day(r.returnedAt),
      r.pendingDays ?? '',
      r.employeeRemark ?? '',
    ]);
    const { headers: arranged, rows: arrangedRows } = arrangeExport.table(headers, sheetRows, { aliases: GOAL_EXPORT_ALIASES });
    return [arranged, arrangedRows] as const;
  }, [shownRows, arrangeExport]);
  const excelName = `goal-coverage-${cycle?.code ?? cycleId}.xlsx`;

  const byStatusChartData = useMemo(
    () => Object.entries(summary.byStatus).map(([name, value]) => ({ name: titleCase(name), value })),
    [summary]
  );

  const columns: Column<Row>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <div className="leading-tight">
          <div className="font-medium">{r.employeeCode ? `${r.employeeCode} — ${r.employeeName}` : r.employeeName}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {[r.designation, r.department].filter(Boolean).join(' · ') || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'reportingManager',
      label: 'Manager',
      render: (r) => <span className="text-xs">{r.reportingManager ?? '—'}</span>,
    },
    {
      key: 'goals',
      label: 'KRAs / KPIs',
      render: (r) => (
        <span className="text-xs tabular-nums">
          {r.goalSetId ? `${r.kraCount} / ${r.kpiCount}` : '—'}
        </span>
      ),
    },
    {
      key: 'assignedOn',
      label: 'Assigned',
      render: (r) => <span className="text-xs tabular-nums">{day(r.submittedAt) || '—'}</span>,
    },
    {
      key: 'pendingDays',
      label: 'Waiting',
      render: (r) =>
        r.pendingDays == null ? (
          <span className="text-xs">—</span>
        ) : (
          <span
            className="text-xs tabular-nums"
            style={{ color: r.pendingDays > 14 ? 'var(--color-danger)' : 'var(--text-muted)' }}
          >
            {r.pendingDays}d
          </span>
        ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'} dot>
          {titleCase(r.status)}
        </StatusBadge>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Performance Reports"
        title="Goal Assignment Coverage"
        description="Who has goals for a cycle, who has accepted, and who has nothing yet. Counted against the employees eligible for that cycle."
        actions={
          <>
            <PreviewButton
              size="md"
              disabled={shownRows.length === 0}
              source={xlsxPreviewSource(buildSheet, { title: 'Goal Coverage', fileName: excelName, filters: tableFilters.active })}
              title="Goal Coverage"
              fileName={excelName}
            />
            <ExportExcelButton source={buildSheet} title="Goal Coverage" fileName={excelName} filters={tableFilters.active} variant="primary" size="md" disabled={shownRows.length === 0} />
          </>
        }
      />

      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      <SectionCard title="Filters">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex w-64 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Cycle</label>
            <SearchableSelect
              value={cycleId}
              options={cycles.map((c) => ({ value: c.id, label: `${c.code} — ${c.name}` }))}
              onChange={(v) => setCycleId(String(v))}
              placeholder="Select a cycle"
            />
          </div>
          <div className="flex w-52 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Department</label>
            <SearchableSelect
              value={departmentId}
              options={departments.map((d) => ({ value: d.id, label: d.name }))}
              onChange={(v) => setDepartmentId(String(v))}
              placeholder="All departments"
            />
          </div>
          <div className="flex w-52 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Status</label>
            <SearchableSelect
              value={status}
              options={STATUSES.map((s) => ({ value: s, label: titleCase(s) }))}
              onChange={(v) => setStatus(String(v))}
              placeholder="All statuses"
            />
          </div>
          <div className="flex w-48 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Employee</label>
            <input
              className="form-control"
              placeholder="Code or name"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          {/* Its own item after Employee, so showing it never shifts the field row. */}
          {(departmentId !== '' || status !== '' || q !== '') && (
            <div className="flex h-10 items-center">
              <ResetFiltersButton count={[(departmentId !== ''), (status !== ''), (q !== '')].filter(Boolean).length} onClick={() => { setDepartmentId(''); setStatus(''); setQ(''); }} />
            </div>
          )}
        </div>
      </SectionCard>

      {!cycleId ? (
        <SectionCard title="Coverage">
          <p className="p-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            Select a performance cycle to measure coverage against.
          </p>
        </SectionCard>
      ) : (
        <>
          <KPIGrid columns={4}>
            <KPICard label="Eligible employees" value={summary.eligible} tone="info" subtitle={cycle ? `${cycle.code} — ${cycle.name}` : undefined} />
            <KPICard label="Assigned" value={`${summary.assignedPct}%`} tone={summary.assignedPct >= 100 ? 'success' : 'warning'} subtitle={`${summary.withGoals} of ${summary.eligible}`} />
            <KPICard label="Accepted" value={`${summary.acceptedPct}%`} tone={summary.acceptedPct >= 100 ? 'success' : 'warning'} subtitle={`${summary.accepted} of ${summary.eligible}`} />
            <KPICard label="Not assigned" value={summary.notAssigned} tone={summary.notAssigned > 0 ? 'danger' : 'success'} subtitle={summary.notAssigned > 0 ? 'No goal set for this cycle' : 'Everyone has goals'} />
          </KPIGrid>

          {byStatusChartData.length > 0 && (
            <ReportChartCard title="Goal Status Breakdown">
              <ReportDonutChart data={byStatusChartData} centerSubtext="employees" />
            </ReportChartCard>
          )}

          <SectionCard title="Coverage" count={loading ? undefined : tableFilters.activeCount > 0 ? shownRows.length : summary.shown} flush>
            {loading ? (
              <div className="flex justify-center p-8"><Spinner /></div>
            ) : (
              <>
                <DataTable
                  variant="card"
                  columns={columns}
                  data={shownRows}
                  filters={tableFilters.controls}
                  loading={loading}
                  emptyMessage="No employees match these filters."
                />
                <div
                  className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t px-4 py-3 text-xs"
                  style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
                >
                  {STATUSES.map((s) => (
                    <span key={s}>
                      {titleCase(s)}{' '}
                      <span className="font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {summary.byStatus[s] ?? 0}
                      </span>
                    </span>
                  ))}
                  {summary.joinedAfterCycle > 0 && (
                    <span className="ml-auto">
                      {summary.joinedAfterCycle} employee{summary.joinedAfterCycle === 1 ? '' : 's'} excluded — joined after the cycle ended
                    </span>
                  )}
                </div>
              </>
            )}
          </SectionCard>
        </>
      )}
    </div>
  );
}
