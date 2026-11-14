/**
 * Reports > Payroll > Arrears — read-only register of every SalaryArrear the
 * system has calculated: which revision raised it, the period it spans, the
 * gross/PF/ESI/net splits, and whether it's been applied to payroll.
 * Data comes from GET /api/payroll/arrears (payroll.revision.view).
 */

'use client';

import { useState, useEffect, useMemo } from 'react';
import { Button, DataTable, PageHeader, PreviewButton, SectionCard, Spinner, StatusBadge, StatusPillTabs, statusTone, useToast, type Column } from '@/components/ui';
import { formatDate } from '@/lib/format-date';
import { csvTableBlob, exportCsv, downloadUrl } from '@/lib/downloadUrl';
import Icon from '@/components/layout/NavIcons';
import { inr } from '@/lib/payrollSummaryTypes';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

interface ArrearRow {
  id: number;
  employee: { id: number; oldEmployeeCode: string | null; firstName: string; lastName: string };
  salaryRevisionRequest: { id: number; revisionType: string } | null;
  oldGross: number;
  revisedGross: number;
  arrearFromYear: number;
  arrearFromMonth: number;
  arrearToYear: number;
  arrearToMonth: number;
  grossArrearTotal: number;
  pfArrearTotal: number;
  esiArrearTotal: number;
  netArrearTotal: number;
  status: string;
  calculatedAt: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ym = (y: number, m: number) => `${MONTHS[m - 1]} ${y}`;

export default function ArrearsReportPage() {
  const toast = useToast();
  const [rows, setRows] = useState<ArrearRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = usePersistedState('statusFilter', 'All');

  useEffect(() => {
    fetch('/api/payroll/arrears')
      .then(async (r) => {
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error ?? 'Failed to load arrears');
        }
        return r.json();
      })
      .then((j) => setRows(j.data ?? []))
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to load arrears'))
      .finally(() => setLoading(false));
  }, [toast]);

  const filtered = useMemo(
    () => (statusFilter === 'All' ? rows : rows.filter((r) => r.status === statusFilter)),
    [rows, statusFilter]
  );

  // Dropdowns compose with the status pills; org dimensions come from the
  // employee directory (rows carry only the employee id).
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<ArrearRow>[]>(() => {
    const org = (r: ArrearRow) => directory.byId.get(r.employee.id);
    return [
      ...(directory.byId.size > 0
        ? ([
            { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
            { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
          ] as FilterDef<ArrearRow>[])
        : []),
      { key: 'source', label: 'Sources', get: (r) => r.salaryRevisionRequest?.revisionType },
    ];
  }, [directory]);
  const tableFilters = useTableFilters(filtered, filterDefs);
  const shown = tableFilters.filtered;

  const totals = useMemo(() => shown.reduce(
    // Decimal columns arrive as JSON strings — `0 + "8000"` concatenated into
    // ₹80,00,08,000. Number() every term so the footer is a real sum.
    (t, r) => ({
      gross: t.gross + Number(r.grossArrearTotal ?? 0),
      pf: t.pf + Number(r.pfArrearTotal ?? 0),
      esi: t.esi + Number(r.esiArrearTotal ?? 0),
      net: t.net + Number(r.netArrearTotal ?? 0),
    }),
    { gross: 0, pf: 0, esi: 0, net: 0 }
  ), [shown]);

  const tabs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
    return [{ value: 'All', label: 'All', count: rows.length }, ...[...counts.entries()].map(([s, n]) => ({ value: s, label: s, count: n }))];
  }, [rows]);

  const columns: Column<ArrearRow>[] = useMemo(() => [
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee.firstName} ${r.employee.lastName}`.trim() },
    { key: 'code', label: EMP_ID_LABEL, render: (r) => <span className="font-mono text-xs">{empId(r.employee) || '—'}</span> },
    { key: 'revision', label: 'Source', render: (r) => r.salaryRevisionRequest?.revisionType ?? '—' },
    { key: 'period', label: 'Arrear Period', render: (r) => `${ym(r.arrearFromYear, r.arrearFromMonth)} → ${ym(r.arrearToYear, r.arrearToMonth)}` },
    { key: 'oldGross', label: 'Old Gross', numeric: true, numericValue: (r) => r.oldGross, render: (r) => inr(r.oldGross) },
    { key: 'revisedGross', label: 'Revised Gross', numeric: true, numericValue: (r) => r.revisedGross, render: (r) => inr(r.revisedGross) },
    { key: 'grossArrearTotal', label: 'Gross Arrear', numeric: true, numericValue: (r) => r.grossArrearTotal, render: (r) => inr(r.grossArrearTotal) },
    { key: 'pfArrearTotal', label: 'PF', numeric: true, numericValue: (r) => r.pfArrearTotal, render: (r) => inr(r.pfArrearTotal) },
    { key: 'esiArrearTotal', label: 'ESI', numeric: true, numericValue: (r) => r.esiArrearTotal, render: (r) => inr(r.esiArrearTotal) },
    { key: 'netArrearTotal', label: 'Net Arrear', numeric: true, numericValue: (r) => r.netArrearTotal, render: (r) => inr(r.netArrearTotal) },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status.toLowerCase())}>{r.status}</StatusBadge> },
    { key: 'calculatedAt', label: 'Calculated', render: (r) => formatDate(r.calculatedAt) },
  ], []);

  const exportHeaders = ['Employee', EMP_ID_LABEL, 'Source', 'From', 'To', 'Old Gross', 'Revised Gross', 'Gross Arrear', 'PF', 'ESI', 'Net Arrear', 'Status', 'Calculated'];
  const exportRows = () => shown.map((r) => [`${r.employee.firstName} ${r.employee.lastName}`.trim(), empId(r.employee), r.salaryRevisionRequest?.revisionType ?? '', ym(r.arrearFromYear, r.arrearFromMonth), ym(r.arrearToYear, r.arrearToMonth), r.oldGross, r.revisedGross, r.grossArrearTotal, r.pfArrearTotal, r.esiArrearTotal, r.netArrearTotal, r.status, formatDate(r.calculatedAt)]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Payroll"
        title="Arrears Report"
        description="Every arrear calculated from salary revisions — period covered, gross/PF/ESI/net splits, and whether it's been applied to payroll."
      />

      <SectionCard title="Salary Arrears" actions={
          <div className="flex gap-2">
            <PreviewButton source="/api/payroll/arrears?format=csv" title="Arrear Sheet (KUN)" fileName="arrear-sheet.csv" />
            <Button variant="secondary" size="sm" onClick={() => downloadUrl('/api/payroll/arrears?format=csv')} leftIcon={<Icon name="export" size={14} />}>
              Arrear Sheet (KUN)
            </Button>
            <PreviewButton source={async () => csvTableBlob(exportHeaders, exportRows())} disabled={!shown.length} title="Arrears Report" fileName="arrears.csv" />
            <Button variant="primary" size="sm" onClick={() => exportCsv('arrears', exportHeaders, exportRows())}>
              Export CSV
            </Button>
          </div>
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
            <DataTable clientPaging zebra columns={columns} data={shown} filters={tableFilters.controls} emptyMessage="No arrears calculated yet — they appear here once a salary revision covers past months." />
            {shown.length > 0 && (
              <div className="mt-3 flex flex-wrap justify-end gap-6 border-t pt-3 text-sm font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                <span>Gross: {inr(totals.gross)}</span>
                <span>PF: {inr(totals.pf)}</span>
                <span>ESI: {inr(totals.esi)}</span>
                <span>Net: {inr(totals.net)}</span>
              </div>
            )}
          </>
        )}
      </SectionCard>
    </div>
  );
}
