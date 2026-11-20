/**
 * Employee Master — list page.
 * Server-side pagination, filtering and sorting; the URL is the single
 * source of truth for the selection (search/filters/page/sort all live in
 * query params, same pattern as Attendance Overview) so opening a profile
 * and pressing Back restores exactly what was on screen.
 */

'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Button,
  DataTable,
  KPICard,
  KPIGrid,
  PageHeader,
  SearchableSelect,
  SectionCard,
  StatusBadge,
  StatusPillTabs,
  useToast,
  PreviewButton,
  type BadgeTone,
  type Column,
  type StatusPillItem,
} from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import EmployeeAvatar from '@/components/employees/EmployeeAvatar';
import { EMP_ID_LABEL, REFERENCE_ID_LABEL, empId } from '@/lib/employeeId';
import { useModuleStats } from '@/hooks/useModuleStats';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { displayName } from '@/lib/displayName';
import { usePageSize } from '@/hooks/usePageSize';

interface ExpirySummary {
  total: number;
  expired: number;
  expiringSoon: number;
  valid: number;
  noExpiry: number;
}

interface EmployeeListItem {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  middleName: string | null;
  lastName: string;
  profilePhotoPath: string | null;
  status: string;
  isActive: boolean;
  company: { id: number; name: string } | null;
  jobInfos: Array<{
    department: { name: string };
    designation: { name: string };
    employeeType: { name: string };
    unit: { name: string } | null;
  }>;
  reportingManager: { firstName: string; lastName: string; employeeCode: string; isActive?: boolean; status?: string } | null;
  secondReportingManager: { firstName: string; lastName: string; employeeCode: string; isActive?: boolean; status?: string } | null;
  documentExpirySummary: ExpirySummary;
  createdAt: string;
}

interface ApiResponse {
  data: EmployeeListItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface Option {
  id: number;
  name: string;
}

const PAGE_SIZE = 15;

// Server-paged list — the status is filtered by the API, so the pills carry no counts.
const STATUS_PILLS: StatusPillItem[] = [
  { label: 'All', value: '' },
  { label: 'Active', value: 'active', tone: 'success' },
  { label: 'On Leave', value: 'on-leave', tone: 'warning' },
  { label: 'Terminated', value: 'terminated', tone: 'danger' },
  { label: 'Resigned', value: 'resigned', tone: 'danger' },
];

const STATUS_TONE: Record<string, BadgeTone> = {
  active: 'success',
  'on-leave': 'warning',
  terminated: 'danger',
  resigned: 'danger',
};

/** Sort fields exposed as clickable column headers — must match the API's
 * allowlist in GET /api/employees (department/designation/unit excluded,
 * see that route's comment for why). */
type SortKey = 'oldEmployeeCode' | 'employeeCode' | 'name' | 'status';

/** A deactivated, terminated or resigned employee cannot be a reporting manager, so they are not shown as one. */
function activeManager(m: { isActive?: boolean; status?: string } | null): boolean {
  return !!m && m.isActive !== false && !['terminated', 'resigned'].includes(m.status ?? '');
}

function EmployeeListPageInner() {
  const toast = useToast();
  const router = useRouter();
  const params = useSearchParams();
  // Dashboard drill-down links carry unit / department / shift; the cards then
  // count the same narrowed set the list shows.
  const statsScope = new URLSearchParams();
  for (const k of ['unitId', 'departmentId', 'shiftId']) {
    const v = params.get(k);
    if (v) statsScope.set(k, v);
  }
  const { stats } = useModuleStats(statsScope.size ? `employees?${statsScope}` : 'employees');

  // The URL is the single source of truth (same pattern as Attendance
  // Overview) — no separate state/URL-sync effect, so every value below is
  // derived straight from the current query string on each render.
  const page = Number(params.get('page')) || 1;
  const pager = usePageSize(PAGE_SIZE);
  const departmentId = params.get('departmentId') ?? '';
  const designationId = params.get('designationId') ?? '';
  const employeeTypeId = params.get('employeeTypeId') ?? '';
  const unitId = params.get('unitId') ?? '';
  // Web-attendance site (Masters › Sites, mapped in Job Profile).
  const siteId = params.get('siteId') ?? '';
  // Set by dashboard drill-down links only (no picker on this page).
  const shiftId = params.get('shiftId') ?? '';
  const status = params.get('status') ?? '';
  const search = params.get('search') ?? '';
  const sortBy = params.get('sortBy') ?? '';
  const sortDir = params.get('sortDir') === 'desc' ? 'desc' : 'asc';

  const updateParams = useCallback(
    (patch: Record<string, string | number | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === '') next.delete(key);
        else next.set(key, String(value));
      }
      router.replace(`/employees?${next.toString()}`, { scroll: false });
    },
    [params, router]
  );

  // Search box types faster than we want to hit the API — debounce locally,
  // only pushing to the URL (and therefore fetching) once typing pauses.
  const [searchInput, setSearchInput] = useState(search);
  useEffect(() => setSearchInput(search), [search]);
  useEffect(() => {
    if (searchInput === search) return;
    const t = setTimeout(() => updateParams({ search: searchInput, page: 1 }), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const [employees, setEmployees] = useState<EmployeeListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 0 });

  const [departments, setDepartments] = useState<Option[]>([]);
  const [designations, setDesignations] = useState<Option[]>([]);
  const [employeeTypes, setEmployeeTypes] = useState<Option[]>([]);
  const [units, setUnits] = useState<Option[]>([]);
  const [sites, setSites] = useState<Option[]>([]);

  // Filter option lists — loaded once (department-independent ones).
  useEffect(() => {
    const load = async (table: string, set: (o: Option[]) => void) => {
      try {
        const res = await fetch(`/api/org-options?table=${table}`);
        if (res.ok) set(await res.json());
      } catch {
        /* dropdown simply stays empty */
      }
    };
    load('Department', setDepartments);
    load('EmployeeType', setEmployeeTypes);
    load('Unit', setUnits);
    // Sites come from Masters › Sites (same list the Job Profile picker uses).
    fetch('/api/masters/sites?limit=500&status=active')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: Option[] }) => setSites([...(j.data ?? [])].sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => setSites([]));
  }, []);

  // Designation is dependent on Department (fetched from JobInfo, since
  // Designation has no departmentId of its own) — but shows every
  // designation when no department is selected, so HR can still filter by
  // designation alone.
  useEffect(() => {
    const qs = departmentId ? `&departmentId=${departmentId}` : '';
    fetch(`/api/org-options?table=Designation${qs}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((o: Option[]) => setDesignations(o))
      .catch(() => setDesignations([]));
  }, [departmentId]);

  const fetchSeqRef = useState(() => ({ current: 0 }))[0];

  const fetchEmployees = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (search) p.set('search', search);
      if (departmentId) p.set('departmentId', departmentId);
      if (designationId) p.set('designationId', designationId);
      if (employeeTypeId) p.set('employeeTypeId', employeeTypeId);
      if (unitId) p.set('unitId', unitId);
      if (siteId) p.set('siteId', siteId);
      if (shiftId) p.set('shiftId', shiftId);
      if (status) p.set('status', status);
      if (sortBy) {
        p.set('sortBy', sortBy);
        p.set('sortDir', sortDir);
      }
      p.set('page', String(page));
      p.set('limit', String(pager.limit));
      const res = await fetch(`/api/employees?${p}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to fetch employees');
      if (seq !== fetchSeqRef.current) return;
      const data: ApiResponse = json;
      setEmployees(data.data);
      setPagination(data.pagination);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [search, departmentId, designationId, employeeTypeId, unitId, siteId, shiftId, status, sortBy, sortDir, page, pager.limit, toast, fetchSeqRef]);

  useEffect(() => {
    fetchEmployees();
  }, [fetchEmployees]);

  const deptOptions = useMemo(() => departments.map((d) => ({ label: d.name, value: d.id })), [departments]);
  const designationOptions = useMemo(() => designations.map((d) => ({ label: d.name, value: d.id })), [designations]);
  const typeOptions = useMemo(() => employeeTypes.map((t) => ({ label: t.name, value: t.id })), [employeeTypes]);
  const unitOptions = useMemo(() => units.map((u) => ({ label: u.name, value: u.id })), [units]);
  const siteOptions = useMemo(() => sites.map((s) => ({ label: s.name, value: s.id })), [sites]);

  const exportQuery = useMemo(() => {
    const p = new URLSearchParams();
    if (search) p.set('search', search);
    if (departmentId) p.set('departmentId', departmentId);
    if (designationId) p.set('designationId', designationId);
    if (employeeTypeId) p.set('employeeTypeId', employeeTypeId);
    if (unitId) p.set('unitId', unitId);
    if (siteId) p.set('siteId', siteId);
    if (status) p.set('status', status);
    return p.toString();
  }, [search, departmentId, designationId, employeeTypeId, unitId, siteId, status]);
  const exportHref = `/api/employees/export${exportQuery ? `?${exportQuery}` : ''}`;

  // Download in place — fetch the workbook and save it through a temporary
  // link, so no blank tab opens and an API error surfaces as a toast instead
  // of a JSON page.
  const [exporting, setExporting] = useState(false);
  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await fetch(exportHref);
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error ?? 'Export failed');
      }
      const blob = await res.blob();
      const filename =
        res.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ??
        `employee-master-${new Date().toISOString().slice(0, 10)}.xlsx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari cancels the download if revoked at once
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<EmployeeListItem>[] = [
    // Emp ID (the company's biometric code) leads; the system-generated
    // Reference ID (EMP001, EMP002, …) follows.
    {
      key: 'oldEmployeeCode',
      label: EMP_ID_LABEL,
      className: 'font-medium',
      stickyWidth: 120,
      sortable: true,
      render: (row) => empId(row) || '—',
    },
    { key: 'employeeCode', label: REFERENCE_ID_LABEL, sortable: true },
    {
      key: 'name',
      label: 'Name',
      sortable: true,
      render: (row) => (
        <span className="inline-flex items-center gap-3">
          <EmployeeAvatar firstName={row.firstName} lastName={row.lastName} photoPath={row.profilePhotoPath} size={32} />
          <span className="flex flex-col gap-0.5 min-w-0">
            <Link href={`/employees/${row.id}`} className="font-medium hover:underline truncate" style={{ color: 'var(--primary)' }}>
              {displayName(row)}
            </Link>
            {!row.isActive && (
              <StatusBadge tone="danger" size="xs">
                Inactive
              </StatusBadge>
            )}
          </span>
        </span>
      ),
    },
    { key: 'unit', label: 'Branch / Unit', render: (row) => row.jobInfos[0]?.unit?.name ?? row.company?.name ?? '—' },
    { key: 'department', label: 'Department', render: (row) => row.jobInfos[0]?.department.name ?? '—' },
    { key: 'designation', label: 'Designation', render: (row) => row.jobInfos[0]?.designation.name ?? '—' },
    { key: 'employeeType', label: 'Type', render: (row) => row.jobInfos[0]?.employeeType.name ?? '—' },
    {
      key: 'reportingManager',
      label: 'Reporting Manager',
      render: (row) => (activeManager(row.reportingManager) ? displayName(row.reportingManager!) : '—'),
    },
    {
      key: 'secondReportingManager',
      label: 'Second Manager',
      render: (row) => (activeManager(row.secondReportingManager) ? displayName(row.secondReportingManager!) : '—'),
    },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      render: (row) => (
        <StatusBadge tone={row.isActive ? (STATUS_TONE[row.status] ?? 'neutral') : 'danger'} dot>
          {row.isActive ? row.status : 'inactive'}
        </StatusBadge>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Employees · Profile"
        title="Employee Master"
        description={`${pagination.total} employee${pagination.total !== 1 ? 's' : ''}`}
        actions={
          <>
            <PreviewButton size="md" source={exportHref} title="Employee Master export" fileName={`employee-master-${new Date().toISOString().slice(0, 10)}.xlsx`} />
            <Button variant="secondary" onClick={handleExport} loading={exporting} leftIcon={<Icon name="export" size={16} />}>
              {exporting ? 'Exporting…' : 'Export Excel'}
            </Button>
            <Link href="/employees/bulk-upload">
              <Button variant="secondary">Bulk Upload</Button>
            </Link>
            <Link href="/employees/new">
              <Button variant="primary">+ Add Employee</Button>
            </Link>
          </>
        }
      />

      <KPIGrid columns={3}>
        <KPICard label="Total Employees" value={stats.total} tone="info" />
        <KPICard label="Active" value={stats.active ?? 0} tone="success" />
        <KPICard label="Inactive" value={stats.inactive ?? 0} tone="danger" />
      </KPIGrid>

      <SectionCard title="Employees" count={loading ? undefined : pagination.total} flush>
        <div className="px-4 pt-3">
          <StatusPillTabs
            items={STATUS_PILLS}
            value={status}
            onChange={(v) => updateParams({ status: v || null, page: 1 })}
            className="mb-0"
            idPrefix="employee-status"
          />
        </div>
        <DataTable
          variant="card"
          columns={columns}
          data={employees}
          pagination={pagination}
          loading={loading}
          searchValue={searchInput}
          searchPlaceholder="Search by code or name..."
          onSearchChange={setSearchInput}
          sortState={sortBy ? { key: sortBy, dir: sortDir } : null}
          onSortChange={(next) => updateParams({ sortBy: (next?.key as SortKey) ?? null, sortDir: next?.dir ?? null, page: 1 })}
          filters={
            <>
              <div className="min-w-[160px]">
                <SearchableSelect
                  value={departmentId ? Number(departmentId) : ''}
                  options={deptOptions}
                  placeholder="Department"
                  onChange={(v) => updateParams({ departmentId: v || null, page: 1 })}
                />
              </div>
              <div className="min-w-[160px]">
                <SearchableSelect
                  value={designationId ? Number(designationId) : ''}
                  options={designationOptions}
                  placeholder="Designation"
                  onChange={(v) => updateParams({ designationId: v || null, page: 1 })}
                />
              </div>
              <div className="min-w-[150px]">
                <SearchableSelect
                  value={unitId ? Number(unitId) : ''}
                  options={unitOptions}
                  placeholder="Branch / Unit"
                  onChange={(v) => updateParams({ unitId: v || null, page: 1 })}
                />
              </div>
              <div className="min-w-[180px]">
                <SearchableSelect
                  value={siteId ? Number(siteId) : ''}
                  options={siteOptions}
                  placeholder="Site / Location"
                  onChange={(v) => updateParams({ siteId: v || null, page: 1 })}
                />
              </div>
              <div className="min-w-[140px]">
                <SearchableSelect
                  value={employeeTypeId ? Number(employeeTypeId) : ''}
                  options={typeOptions}
                  placeholder="Type"
                  onChange={(v) => updateParams({ employeeTypeId: v || null, page: 1 })}
                />
              </div>
              {[departmentId, designationId, unitId, siteId, employeeTypeId, status, search].filter(Boolean).length > 0 && (
                <ResetFiltersButton
                  count={[departmentId, designationId, unitId, siteId, employeeTypeId, status, search].filter(Boolean).length}
                  onClick={() => {
                    setSearchInput('');
                    updateParams({ departmentId: null, designationId: null, unitId: null, siteId: null, employeeTypeId: null, status: null, search: null, shiftId: null, page: 1 });
                  }}
                />
              )}
            </>
          }
          onPageChange={(p) => updateParams({ page: p })}
          pageSize={pager.pageSize}
          onPageSizeChange={(n) => {
            pager.setPageSize(n);
            updateParams({ page: 1 });
          }}
          renderRowActions={(row) => (
            <span className="inline-flex items-center gap-1">
              <Link
                href={`/employees/${row.id}`}
                title="View employee"
                aria-label="View employee"
                className="rounded-md p-1.5 transition hover:opacity-70"
                style={{ color: 'var(--text-muted)' }}
              >
                <Icon name="view" size={16} />
              </Link>
            </span>
          )}
          emptyMessage='No employees found. Click "Add Employee" to create one.'
        />
      </SectionCard>
    </div>
  );
}

export default function EmployeeListPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={null}>
      <EmployeeListPageInner />
    </Suspense>
  );
}
