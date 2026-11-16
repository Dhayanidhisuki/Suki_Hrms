/**
 * Shared financial-year statutory pivot — Reports > Finance > ESI & PF
 * Comparison (FY) and Quarterly TDS. Sums every payroll run in Apr→Mar of
 * the chosen financial year per employee (GET /api/reports/statutory/[type]?financialYear=).
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { PeriodBadge, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { exportMatch } from '@/lib/reportXlsx';
import { inr } from '@/lib/payrollSummaryTypes';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';

interface FyRow {
  id: number;
  code: string;
  name: string;
  gross: number;
  pfE: number;
  pfEr: number;
  esiE: number;
  esiEr: number;
  tdsQ: number[];
}

const CURRENT_FY = (() => {
  const d = new Date();
  return d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
})();

export default function StatutoryFyPage({ kind }: { kind: 'esi-pf' | 'tds-quarterly' }) {
  const toast = useToast();
  // The CSV follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  const [fy, setFy] = usePersistedState<number>('fy', CURRENT_FY);
  const [rows, setRows] = useState<FyRow[]>([]);
  const [runCount, setRunCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const type = kind === 'esi-pf' ? 'esi-pf' : 'tds';
  const title = kind === 'esi-pf' ? 'ESI & PF Comparison (FY)' : 'Quarterly TDS Report';
  const description = kind === 'esi-pf'
    ? 'Employee-wise ESI and PF (employee + employer shares) summed across the financial year.'
    : 'Employee-wise TDS split by financial quarter (Apr–Jun → Jan–Mar).';

  const fyOptions = useMemo(
    () => Array.from({ length: 6 }, (_, i) => ({ label: `FY ${CURRENT_FY - i}–${(CURRENT_FY - i + 1) % 100}`, value: CURRENT_FY - i })),
    []
  );

  const load = useCallback(async (year: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/statutory/${type}?financialYear=${year}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load report');
      setRows(j.rows ?? []);
      setRunCount(j.runs ?? 0);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load report');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [type, toast]);

  useEffect(() => {
    void load(fy);
  }, [fy, load]);

  // Rows carry only the employee code, so org dimensions come from the directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<FyRow>[]>(() => {
    if (directory.byCode.size === 0) return [];
    const org = (r: FyRow) => directory.byCode.get(r.code);
    return [
      { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
      { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
      { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
      { key: 'unit', label: 'Units', get: (r) => org(r)?.unit },
    ];
  }, [directory]);
  const tableFilters = useTableFilters(rows, filterDefs);

  const columns = useMemo<Column<FyRow>[]>(() => {
    const base: Column<FyRow>[] = [
      { key: 'code', label: EMP_ID_LABEL, sortable: true, render: (r) => <span className="font-mono text-xs">{r.code}</span> },
      { key: 'name', label: 'Employee' },
    ];
    if (kind === 'esi-pf') {
      return [
        ...base,
        { key: 'gross', label: 'Gross', numeric: true, numericValue: (r) => r.gross, render: (r) => inr(r.gross) },
        { key: 'pfE', label: 'PF (Employee)', numeric: true, numericValue: (r) => r.pfE, render: (r) => inr(r.pfE) },
        { key: 'pfEr', label: 'PF (Employer)', numeric: true, numericValue: (r) => r.pfEr, render: (r) => inr(r.pfEr) },
        { key: 'esiE', label: 'ESI (Employee)', numeric: true, numericValue: (r) => r.esiE, render: (r) => inr(r.esiE) },
        { key: 'esiEr', label: 'ESI (Employer)', numeric: true, numericValue: (r) => r.esiEr, render: (r) => inr(r.esiEr) },
        { key: 'total', label: 'Total', numeric: true, numericValue: (r) => r.pfE + r.pfEr + r.esiE + r.esiEr, render: (r) => inr(r.pfE + r.pfEr + r.esiE + r.esiEr) },
      ];
    }
    return [
      ...base,
      { key: 'q1', label: 'Q1 (Apr–Jun)', numeric: true, numericValue: (r) => r.tdsQ[0], render: (r) => inr(r.tdsQ[0]) },
      { key: 'q2', label: 'Q2 (Jul–Sep)', numeric: true, numericValue: (r) => r.tdsQ[1], render: (r) => inr(r.tdsQ[1]) },
      { key: 'q3', label: 'Q3 (Oct–Dec)', numeric: true, numericValue: (r) => r.tdsQ[2], render: (r) => inr(r.tdsQ[2]) },
      { key: 'q4', label: 'Q4 (Jan–Mar)', numeric: true, numericValue: (r) => r.tdsQ[3], render: (r) => inr(r.tdsQ[3]) },
      { key: 'total', label: 'Total', numeric: true, numericValue: (r) => r.tdsQ.reduce((a, b) => a + b, 0), render: (r) => inr(r.tdsQ.reduce((a, b) => a + b, 0)) },
    ];
  }, [kind]);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Reports · Finance" title={title} description={description} actions={<PeriodBadge kind="fy" />} />

      <SectionCard title="Financial Year">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-48">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Financial Year</div>
            <SearchableSelect options={fyOptions} value={fy} onChange={(v) => setFy(Number(v))} />
          </div>
          <PreviewButton source={xlsxPreviewSource(arrangeExport.url(`/api/reports/statutory/${type}?financialYear=${fy}&format=csv`), { title: `${title} — FY ${fy}–${(fy + 1) % 100}`, fileName: `${type}-fy${fy}.xlsx` , filters: tableFilters.active, match: exportMatch(rows, tableFilters.filtered) })} title={`${title} — FY ${fy}–${(fy + 1) % 100}`} fileName={`${type}-fy${fy}.xlsx`} />
          <ExportExcelButton source={arrangeExport.url(`/api/reports/statutory/${type}?financialYear=${fy}&format=csv`)} title={`${title} — FY ${fy}–${(fy + 1) % 100}`} fileName={`${type}-fy${fy}.xlsx`} variant="secondary" size="sm" filters={tableFilters.active} match={exportMatch(rows, tableFilters.filtered)} />
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{runCount} processed run(s) in FY</span>
        </div>
      </SectionCard>

      <SectionCard title={`${title} — FY ${fy}–${(fy + 1) % 100}`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <DataTable columns={columns} data={tableFilters.filtered} filters={filterDefs.length > 0 ? tableFilters.controls : undefined} emptyMessage="No payroll lines in this financial year." />
        )}
      </SectionCard>
    </div>
  );
}
