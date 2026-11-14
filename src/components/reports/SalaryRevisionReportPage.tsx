/**
 * Shared salary-revision register — Reports > Payroll > Salary Revision,
 * Reports > Business > Increment, and Reports > Finance > Revised Salary
 * all read the same SalaryRevisionRequest rows (GET /api/payroll/revisions).
 */

'use client';

import { useState, useEffect, useMemo } from 'react';
import { Button, DataTable, PageHeader, PreviewButton, SectionCard, Spinner, StatusBadge, StatusPillTabs, statusTone, useToast, type Column } from '@/components/ui';
import { formatDate } from '@/lib/format-date';
import { csvTableBlob, exportCsv } from '@/lib/downloadUrl';
import { inr } from '@/lib/payrollSummaryTypes';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

interface RevisionRow {
  id: number;
  employee: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string };
  revisionType: string;
  revisionMethod: string;
  currentGross: number;
  incrementPercent: number | null;
  incrementAmount: number | null;
  revisedGross: number;
  effectiveFrom: string;
  status: string;
  createdAt: string;
  arrear: { id: number; status: string; netArrearTotal: number } | null;
}

const TYPE_LABELS: Record<string, string> = {
  ANNUAL_INCREMENT: 'Annual Increment',
  PROMOTION: 'Promotion',
  SPECIAL: 'Special',
  DIRECT: 'Direct (Salary tab)',
};

export default function SalaryRevisionReportPage({ eyebrow, title, description }: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  const toast = useToast();
  const [rows, setRows] = useState<RevisionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = usePersistedState('statusFilter', 'All');

  useEffect(() => {
    // includeDirect: raises saved straight on Employee → Salary never raise a
    // request, so without them this report silently missed real pay changes.
    fetch('/api/payroll/revisions?includeDirect=1')
      .then(async (r) => {
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error ?? 'Failed to load revisions');
        }
        return r.json();
      })
      .then((j) => setRows(j.data ?? []))
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to load revisions'))
      .finally(() => setLoading(false));
  }, [toast]);

  const filtered = useMemo(
    () => (statusFilter === 'All' ? rows : rows.filter((r) => r.status === statusFilter)),
    [rows, statusFilter]
  );

  // Dropdowns compose with the status pills; org dimensions come from the
  // employee directory (rows carry only the employee id).
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<RevisionRow>[]>(() => {
    const org = (r: RevisionRow) => directory.byId.get(r.employee.id);
    return [
      ...(directory.byId.size > 0
        ? ([
            { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
            { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
          ] as FilterDef<RevisionRow>[])
        : []),
      { key: 'revisionType', label: 'Revision Types', get: (r) => r.revisionType, format: (v) => TYPE_LABELS[v] ?? v },
      { key: 'effective', label: 'Effective Months', get: (r) => monthKey(r.effectiveFrom), format: formatMonthKey, sort: 'desc' },
    ];
  }, [directory]);
  const tableFilters = useTableFilters(filtered, filterDefs);
  const shown = tableFilters.filtered;

  const tabs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
    return [{ value: 'All', label: 'All', count: rows.length }, ...[...counts.entries()].map(([s, n]) => ({ value: s, label: s, count: n }))];
  }, [rows]);

  const columns: Column<RevisionRow>[] = useMemo(() => [
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee.firstName} ${r.employee.lastName}`.trim() },
    { key: 'code', label: EMP_ID_LABEL, render: (r) => <span className="font-mono text-xs">{empId(r.employee) || '—'}</span> },
    { key: 'revisionType', label: 'Type', render: (r) => TYPE_LABELS[r.revisionType] ?? r.revisionType },
    { key: 'currentGross', label: 'Old Gross', numeric: true, numericValue: (r) => r.currentGross, render: (r) => inr(r.currentGross) },
    { key: 'incrementPercent', label: 'Inc %', numeric: true, numericValue: (r) => r.incrementPercent ?? 0, render: (r) => (r.incrementPercent !== null ? `${r.incrementPercent}%` : '—') },
    { key: 'incrementAmount', label: 'Increment', numeric: true, numericValue: (r) => r.incrementAmount ?? 0, render: (r) => (r.incrementAmount !== null ? inr(r.incrementAmount) : '—') },
    { key: 'revisedGross', label: 'Revised Gross', numeric: true, numericValue: (r) => r.revisedGross, render: (r) => inr(r.revisedGross) },
    { key: 'effectiveFrom', label: 'Effective', render: (r) => formatDate(r.effectiveFrom) },
    {
      key: 'arrear', label: 'Arrear', numeric: true, numericValue: (r) => r.arrear?.netArrearTotal ?? 0,
      render: (r) => (r.arrear ? `${inr(r.arrear.netArrearTotal)} (${r.arrear.status})` : '—'),
    },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status.toLowerCase())}>{r.status}</StatusBadge> },
    { key: 'createdAt', label: 'Raised', render: (r) => formatDate(r.createdAt) },
  ], []);

  const exportHeaders = ['Employee', EMP_ID_LABEL, 'Type', 'Old Gross', 'Inc %', 'Increment', 'Revised Gross', 'Effective', 'Arrear', 'Status'];
  const exportRows = () => shown.map((r) => [`${r.employee.firstName} ${r.employee.lastName}`.trim(), empId(r.employee), TYPE_LABELS[r.revisionType] ?? r.revisionType, r.currentGross, r.incrementPercent ?? '', r.incrementAmount ?? '', r.revisedGross, formatDate(r.effectiveFrom), r.arrear ? r.arrear.netArrearTotal : '', r.status]);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={eyebrow} title={title} description={description} />

      <SectionCard title={title} actions={
          <>
            <PreviewButton source={async () => csvTableBlob(exportHeaders, exportRows())} disabled={!shown.length} title={title} fileName="salary_revisions.csv" />
            <Button variant="primary" size="sm" onClick={() => exportCsv('salary_revisions', exportHeaders, exportRows())}>
              Export CSV
            </Button>
          </>
        }>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <>
            {tabs.length > 1 && (
              <div className="mb-3">
                <StatusPillTabs items={tabs} value={statusFilter} onChange={setStatusFilter} />
              </div>
            )}
            <DataTable columns={columns} data={shown} filters={tableFilters.controls} emptyMessage="No salary revision requests yet." />
          </>
        )}
      </SectionCard>
    </div>
  );
}
