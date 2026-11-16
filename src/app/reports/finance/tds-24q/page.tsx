/**
 * Reports > Finance > TDS 24Q Statement — per-employee quarterly salary gross
 * and TDS across the financial year (KUN "04_TDS-24Q-FORMAT-QUARTERWISE").
 * PAN appears only for callers holding the KYC reveal permission.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { PeriodBadge, Alert, Button, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { exportMatch } from '@/lib/reportXlsx';
import { downloadUrl } from '@/lib/downloadUrl';
import { inr } from '@/lib/payrollSummaryTypes';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';

interface Row {
  id: number;
  employeeCode: string;
  employeeName: string;
  pan: string;
  Q1: number; Q2: number; Q3: number; Q4: number;
  tdsQ1: number; tdsQ2: number; tdsQ3: number; tdsQ4: number;
  totalGross: number;
  totalTds: number;
}

const CURRENT_FY = (() => {
  const d = new Date();
  return d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
})();

export default function Tds24qPage() {
  const toast = useToast();
  const arrangeExport = useReportExportOrder();
  const [fy, setFy] = usePersistedState('fy', CURRENT_FY);
  const [rows, setRows] = useState<Row[]>([]);
  const [panRevealed, setPanRevealed] = useState(true);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (year: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/payroll/tds-24q?financialYear=${year}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load statement');
      setRows(j.rows ?? []);
      setPanRevealed(j.panRevealed !== false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load(fy);
  }, [fy, load]);

  // Rows carry only the employee code, so org dimensions come from the directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Row>[]>(() => {
    if (directory.byCode.size === 0) return [];
    const org = (r: Row) => directory.byCode.get(r.employeeCode);
    return [
      { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
      { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
      { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
      { key: 'unit', label: 'Units', get: (r) => org(r)?.unit },
    ];
  }, [directory]);
  const tableFilters = useTableFilters(rows, filterDefs);

  const columns = useMemo<Column<Row>[]>(() => [
    { key: 'employeeCode', label: EMP_ID_LABEL, render: (r) => <span className="font-mono text-xs">{r.employeeCode}</span>, sortable: true },
    { key: 'employeeName', label: 'Employee' },
    { key: 'pan', label: 'PAN', render: (r) => <span className="font-mono text-xs">{r.pan || '—'}</span> },
    { key: 'Q1', label: 'Gross Q1', numeric: true, numericValue: (r) => r.Q1, render: (r) => inr(r.Q1) },
    { key: 'Q2', label: 'Gross Q2', numeric: true, numericValue: (r) => r.Q2, render: (r) => inr(r.Q2) },
    { key: 'Q3', label: 'Gross Q3', numeric: true, numericValue: (r) => r.Q3, render: (r) => inr(r.Q3) },
    { key: 'Q4', label: 'Gross Q4', numeric: true, numericValue: (r) => r.Q4, render: (r) => inr(r.Q4) },
    { key: 'totalGross', label: 'Total Gross', numeric: true, numericValue: (r) => r.totalGross, render: (r) => <span className="font-semibold">{inr(r.totalGross)}</span> },
    { key: 'tdsQ1', label: 'TDS Q1', numeric: true, numericValue: (r) => r.tdsQ1, render: (r) => inr(r.tdsQ1) },
    { key: 'tdsQ2', label: 'TDS Q2', numeric: true, numericValue: (r) => r.tdsQ2, render: (r) => inr(r.tdsQ2) },
    { key: 'tdsQ3', label: 'TDS Q3', numeric: true, numericValue: (r) => r.tdsQ3, render: (r) => inr(r.tdsQ3) },
    { key: 'tdsQ4', label: 'TDS Q4', numeric: true, numericValue: (r) => r.tdsQ4, render: (r) => inr(r.tdsQ4) },
    { key: 'totalTds', label: 'Total TDS', numeric: true, numericValue: (r) => r.totalTds, render: (r) => <span className="font-semibold">{inr(r.totalTds)}</span> },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Finance"
        title="TDS 24Q Statement"
        description="Per-employee quarterly salary gross and TDS deducted across the financial year — the 24Q quarterly workings."
        actions={
          <>
            <PeriodBadge kind="fy" />
            <div className="w-48">
              <SearchableSelect
                options={[CURRENT_FY, CURRENT_FY - 1].map((y) => ({ label: `FY ${y}–${(y + 1) % 100}`, value: y }))}
                value={fy}
                onChange={(v) => setFy(Number(v))}
              />
            </div>
            {(() => {
              const exportHref = arrangeExport.url(`/api/reports/payroll/tds-24q?financialYear=${fy}&format=csv`);
              return (
                <>
                  <PreviewButton source={xlsxPreviewSource(exportHref, { title: `TDS 24Q Statement — FY ${fy}–${(fy + 1) % 100}`, fileName: `tds-24q-${fy}.xlsx` , filters: tableFilters.active, match: exportMatch(rows, tableFilters.filtered) })} title={`TDS 24Q Statement — FY ${fy}–${(fy + 1) % 100}`} fileName={`tds-24q-${fy}.xlsx`} />
                  <ExportExcelButton source={exportHref} title={`TDS 24Q Statement — FY ${fy}–${(fy + 1) % 100}`} fileName={`tds-24q-${fy}.xlsx`} variant="primary" size="sm" filters={tableFilters.active} match={exportMatch(rows, tableFilters.filtered)} />
                  <Button variant="secondary" size="sm" onClick={() => downloadUrl(exportHref)}>CSV</Button>
                </>
              );
            })()}
          </>
        }
      />

      {!panRevealed && (
        <Alert tone="info">PAN is encrypted at rest — your account needs the KYC reveal permission for actual PAN numbers in this statement and its export.</Alert>
      )}

      <SectionCard title={`TDS 24Q — FY ${fy}–${(fy + 1) % 100}`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <DataTable clientPaging zebra columns={columns} data={tableFilters.filtered} filters={filterDefs.length > 0 ? tableFilters.controls : undefined} emptyMessage="No payroll lines with TDS in this financial year." />
        )}
      </SectionCard>
    </div>
  );
}
