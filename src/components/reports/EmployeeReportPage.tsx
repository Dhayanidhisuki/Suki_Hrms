/**
 * Shared employee report — Reports > Employee > {Summary, KYC, Birthday}.
 * Table over GET /api/reports/employee/[type] with type-specific columns.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { ReportBreakdownCard, ReportDonutCard, groupBreakdown, BREAKDOWN_GOOD, BREAKDOWN_WARN, BREAKDOWN_BAD, type BreakdownDimension, type BreakdownSegment } from '@/components/ui/ReportBreakdown';
import { Button, DataTable, KPICard, KPIGrid, PageHeader, PreviewButton, SectionCard, Spinner, StatusBadge, statusTone, useToast, type Column } from '@/components/ui';
import { formatDate } from '@/lib/format-date';
import { csvTableBlob, exportCsv } from '@/lib/downloadUrl';
import EmployeeDossier from '@/components/reports/EmployeeDossier';
import { useTableFilters, yearKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { EMP_ID_LABEL } from '@/lib/employeeId';

export type EmployeeReportType = 'summary' | 'kyc' | 'birthday';

const TITLES: Record<EmployeeReportType, { title: string; description: string }> = {
  summary: {
    title: 'Employee Summary',
    description: 'Directory register — code, designation, department, join date and status for every employee.',
  },
  kyc: {
    title: 'KYC Report',
    description: 'KYC document register — which statutory numbers are on file per employee and their verification state. PAN/Aadhaar are stored encrypted; this report shows only whether they are on file.',
  },
  birthday: {
    title: 'Birthday List',
    description: 'Employees with a date of birth on record, ordered by the next upcoming birthday.',
  },
};

const EMPLOYEE_SEGMENTS: BreakdownSegment[] = [
  { key: 'active', label: 'Active', color: BREAKDOWN_GOOD },
  { key: 'onLeave', label: 'On Leave', color: BREAKDOWN_WARN },
  { key: 'exited', label: 'Resigned / Terminated', color: BREAKDOWN_BAD },
];

type Row = Record<string, unknown> & { id: number };

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function EmployeeReportPage({ type }: { type: EmployeeReportType }) {
  const cfg = TITLES[type];
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/employee/${type}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load report');
      setRows(j.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load report');
    } finally {
      setLoading(false);
    }
  }, [type, toast]);

  useEffect(() => {
    // Defer the load (and its setLoading) out of the effect's synchronous
    // pass — react-hooks/set-state-in-effect.
    queueMicrotask(() => void load());
  }, [load]);

  // Summary rows carry their own org placement; birthday carries only the
  // department and KYC none, so those fall back to the employee directory
  // (looked up by employee code).
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Row>[]>(() => {
    const org = (r: Row) => directory.byCode.get(String(r.employeeCode ?? ''));
    const hasDirectory = directory.byCode.size > 0;
    if (type === 'summary') {
      return [
        { key: 'department', label: 'Departments', get: (r) => r.department as string },
        { key: 'designation', label: 'Designations', get: (r) => r.designation as string },
        { key: 'employeeType', label: 'Employee Types', get: (r) => r.employeeType as string },
        { key: 'unit', label: 'Units', get: (r) => r.unit as string },
        { key: 'joinYear', label: 'Join Years', get: (r) => yearKey(r.joinDate as string), sort: 'desc' },
        { key: 'status', label: 'Statuses', get: (r) => r.status as string },
      ];
    }
    if (type === 'birthday') {
      return [
        { key: 'birthMonth', label: 'Birth Months', get: (r) => String(r.dateOfBirth ?? '').slice(5, 7), format: (m) => MONTH_NAMES[Number(m) - 1] ?? m },
        { key: 'department', label: 'Departments', get: (r) => r.department as string },
        ...(hasDirectory
          ? ([
              { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
              { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
            ] as FilterDef<Row>[])
          : []),
      ];
    }
    return [
      ...(hasDirectory
        ? ([
            { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
            { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
          ] as FilterDef<Row>[])
        : []),
      { key: 'employeeStatus', label: 'Statuses', get: (r) => r.employeeStatus as string },
      { key: 'verificationStatus', label: 'Verification', get: (r) => r.verificationStatus as string },
    ];
  }, [type, directory]);
  const tableFilters = useTableFilters(rows, filterDefs);
  const shownRows = tableFilters.filtered;

  // Workforce Overview — summary report only. Every figure here is derived
  // from the same `rows` the table already loaded, so no extra API call.
  const overview = useMemo(() => {
    if (type !== 'summary' || rows.length === 0) return null;
    const count = (get: (r: Row) => string | null | undefined) => {
      const m = new Map<string, number>();
      for (const r of rows) {
        const key = (get(r) ?? '').trim() || 'Unassigned';
        m.set(key, (m.get(key) ?? 0) + 1);
      }
      return [...m.entries()].sort((a, b) => b[1] - a[1]);
    };
    const byType = count((r) => r.employeeType as string).map(([name, value]) => ({ name, value }));
    const byDept = count((r) => r.department as string).map(([name, value]) => ({ name, value }));
    const seg = (r: Row) => {
      const st = String(r.status).toLowerCase();
      return st === 'active' ? 'active' : st === 'on-leave' ? 'onLeave' : st === 'resigned' || st === 'terminated' ? 'exited' : null;
    };
    const dimensions: BreakdownDimension[] = [
      { key: 'department', label: 'Department', rows: groupBreakdown(rows, (r) => r.department as string, seg) },
      { key: 'designation', label: 'Designation', rows: groupBreakdown(rows, (r) => r.designation as string, seg) },
      { key: 'employeeType', label: 'Employee Type', rows: groupBreakdown(rows, (r) => r.employeeType as string, seg) },
      { key: 'unit', label: 'Unit', rows: groupBreakdown(rows, (r) => r.unit as string, seg) },
    ];
    const byUnit = count((r) => r.unit as string).map(([name, value]) => ({ name, value }));
    const activeCount = rows.filter((r) => String(r.status).toLowerCase() === 'active').length;
    const now = new Date();
    const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const newJoins = rows.filter((r) => r.joinDate && new Date(String(r.joinDate)).getTime() >= monthStart).length;
    return {
      total: rows.length,
      active: activeCount,
      departments: byDept.length,
      newJoins,
      byType,
      byDept,
      dimensions,
      byUnit,
    };
  }, [type, rows]);

  const columns = useMemo<Column<Row>[]>(() => {
    const name: Column<Row>[] = [
      { key: 'employeeCode', label: EMP_ID_LABEL, render: (r) => <span className="font-mono text-xs">{String(r.employeeCode ?? '—')}</span> },
      { key: 'employeeName', label: 'Employee' },
    ];
    if (type === 'summary') {
      return [
        ...name,
        { key: 'department', label: 'Department', render: (r) => (r.department as string) ?? '—' },
        { key: 'designation', label: 'Designation', render: (r) => (r.designation as string) ?? '—' },
        { key: 'employeeType', label: 'Type', render: (r) => (r.employeeType as string) ?? '—' },
        { key: 'unit', label: 'Branch / Unit', render: (r) => (r.unit as string) ?? '—' },
        { key: 'joinDate', label: 'Joined', render: (r) => (r.joinDate ? formatDate(String(r.joinDate)) : '—') },
        { key: 'officeEmail', label: 'Email', render: (r) => (r.officeEmail as string) ?? '—' },
        { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={statusTone(String(r.status))}>{String(r.status)}</StatusBadge> },
      ];
    }
    if (type === 'birthday') {
      return [
        ...name,
        { key: 'department', label: 'Department', render: (r) => (r.department as string) ?? '—' },
        { key: 'dateOfBirth', label: 'Date of Birth', render: (r) => formatDate(String(r.dateOfBirth)) },
        { key: 'nextBirthday', label: 'Next Birthday', render: (r) => formatDate(String(r.nextBirthday)) },
        {
          key: 'daysUntil', label: 'In', numeric: true, numericValue: (r) => Number(r.daysUntil),
          render: (r) => (Number(r.daysUntil) === 0 ? 'Today' : `${r.daysUntil} days`),
        },
      ];
    }
    // kyc
    const flag = (v: unknown) => (v ? '✓' : '—');
    return [
      ...name,
      { key: 'employeeStatus', label: 'Status', render: (r) => <StatusBadge tone={statusTone(String(r.employeeStatus))}>{String(r.employeeStatus)}</StatusBadge> },
      { key: 'hasPf', label: 'PF No.', render: (r) => flag(r.hasPf) },
      { key: 'uanNumber', label: 'UAN', render: (r) => (r.uanNumber as string) ?? '—' },
      { key: 'esiNumber', label: 'ESI No.', render: (r) => (r.esiNumber as string) ?? '—' },
      { key: 'hasPan', label: 'PAN', render: (r) => flag(r.hasPan) },
      { key: 'hasAadhaar', label: 'Aadhaar', render: (r) => flag(r.hasAadhaar) },
      { key: 'hasDrivingLicence', label: 'DL', render: (r) => flag(r.hasDrivingLicence) },
      {
        key: 'verificationStatus', label: 'Verification',
        render: (r) => <StatusBadge tone={statusTone(r.verificationStatus === 'verified' ? 'approved' : r.verificationStatus === 'rejected' ? 'rejected' : 'pending')}>{String(r.verificationStatus)}</StatusBadge>,
      },
      { key: 'verifiedDate', label: 'Verified On', render: (r) => (r.verifiedDate ? formatDate(String(r.verifiedDate)) : '—') },
    ];
  }, [type]);

  const exportHeaders = () => columns.map((c) => String(c.label));
  const exportRows = () => shownRows.map((r) => columns.map((c) => (r[c.key] === null || r[c.key] === undefined ? '' : String(r[c.key]))));

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Reports · Employee" title={cfg.title} description={cfg.description} />
      {overview && (
        <>
          <KPIGrid columns={4}>
            <KPICard label="Total Employees" value={overview.total} tone="accent" />
            <KPICard label="Active" value={overview.active} tone="success" badge={overview.total ? `${Math.round((overview.active / overview.total) * 100)}%` : undefined} />
            <KPICard label="Departments" value={overview.departments} tone="info" />
            <KPICard label="New Joins" value={overview.newJoins} tone="warning" subtitle="This month" />
          </KPIGrid>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <ReportDonutCard title="Employees by Type" subtitle="Employee type mix" data={overview.byType} centerSubtext="employees" />
            <ReportDonutCard title="Employees by Department" subtitle="Headcount per department" data={overview.byDept} centerSubtext="employees" />
            <ReportDonutCard title="Employees by Unit" subtitle="Branch / unit split" data={overview.byUnit} centerSubtext="employees" />
          </div>
          <ReportBreakdownCard
            title="Employees by Type"
            subtitle="Where each group stands by employment status, largest first"
            segments={EMPLOYEE_SEGMENTS}
            dimensions={overview.dimensions}
            footLabel="Active %"
          />
        </>
      )}
      <SectionCard title={cfg.title} actions={
          <>
            <PreviewButton
              source={async () => csvTableBlob(exportHeaders(), exportRows())} disabled={!shownRows.length}
              title={cfg.title}
              fileName={`employee_${type}.csv`}
            />
            <Button
              variant="primary" size="sm"
              onClick={() => exportCsv(`employee_${type}`, exportHeaders(), exportRows())}
            >
              Export CSV
            </Button>
          </>
        }>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <DataTable columns={columns} data={shownRows} filters={tableFilters.controls} emptyMessage="No employee data for this report." />
        )}
      </SectionCard>
      {type === 'summary' && (
        <EmployeeDossier
          employees={rows.map((r) => ({ id: r.id, label: `${String(r.employeeName)} (${String(r.employeeCode)})` }))}
        />
      )}
    </div>
  );
}
