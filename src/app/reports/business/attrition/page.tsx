'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { PeriodBadge, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';

interface MonthRow {
  id: number;
  label: string;
  headStart: number;
  headEnd: number;
  joined: number;
  exited: number;
  attritionPct: number;
}

const CURRENT_FY = (() => {
  const d = new Date();
  return d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
})();

export default function AttritionReportPage() {
  const toast = useToast();
  const [fy, setFy] = usePersistedState('fy', CURRENT_FY);
  const [months, setMonths] = useState<MonthRow[]>([]);
  const [totals, setTotals] = useState<{ joined: number; exited: number } | null>(null);
  const [loading, setLoading] = useState(false);

  const fyOptions = useMemo(
    () => Array.from({ length: 6 }, (_, i) => ({ label: `FY ${CURRENT_FY - i}–${(CURRENT_FY - i + 1) % 100}`, value: CURRENT_FY - i })),
    []
  );

  const load = useCallback(async (year: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/business/attrition?financialYear=${year}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load report');
      setMonths(j.months ?? []);
      setTotals(j.totals ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load report');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load(fy);
  }, [fy, load]);

  const columns: Column<MonthRow>[] = useMemo(() => [
    { key: 'label', label: 'Month' },
    { key: 'headStart', label: 'Headcount (Start)', numeric: true, numericValue: (r) => r.headStart },
    { key: 'joined', label: 'Joined', numeric: true, numericValue: (r) => r.joined },
    { key: 'exited', label: 'Exited', numeric: true, numericValue: (r) => r.exited },
    { key: 'headEnd', label: 'Headcount (End)', numeric: true, numericValue: (r) => r.headEnd },
    {
      key: 'attritionPct', label: 'Attrition %', numeric: true, numericValue: (r) => r.attritionPct,
      render: (r) => (
        <span style={{ color: r.attritionPct > 3 ? 'var(--color-danger-text)' : 'var(--text-primary)', fontWeight: r.attritionPct > 3 ? 600 : 400 }}>
          {r.attritionPct}%
        </span>
      ),
    },
  ], []);

  // Export follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  const exportHeaders = ['Month', 'Headcount (Start)', 'Joined', 'Exited', 'Headcount (End)', 'Attrition %'];
  const exportRows = () => months.map((m) => [m.label, m.headStart, m.joined, m.exited, m.headEnd, m.attritionPct]);
  const exportFile = () => {
    const t = arrangeExport.table(exportHeaders, exportRows());
    return [t.headers, t.rows] as const;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Business"
        title="Attrition Report"
        description="Monthly joins, exits and attrition rate across the financial year."
        actions={<PeriodBadge kind="fy" />}
      />

      <SectionCard title="Financial Year" actions={
          <>
            <PreviewButton source={xlsxPreviewSource(exportFile, { title: `Attrition — FY ${fy}–${(fy + 1) % 100}`, fileName: `attrition_fy${fy}.xlsx` })} disabled={!months.length} title={`Attrition — FY ${fy}–${(fy + 1) % 100}`} fileName={`attrition_fy${fy}.xlsx`} />
            <ExportExcelButton source={exportFile} title={`Attrition — FY ${fy}–${(fy + 1) % 100}`} fileName={`attrition_fy${fy}.xlsx`} variant="primary" size="sm" />
          </>
        }>
        <div className="w-48">
          <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Financial Year</div>
          <SearchableSelect options={fyOptions} value={fy} onChange={(v) => setFy(Number(v))} />
        </div>
      </SectionCard>

      <SectionCard title={`Attrition — FY ${fy}–${(fy + 1) % 100}`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <>
            <DataTable zebra columns={columns} data={months} emptyMessage="No employee data for this year." />
            {totals && (
              <div className="mt-3 flex flex-wrap justify-end gap-6 border-t pt-3 text-sm font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                <span>Joined: {totals.joined}</span>
                <span>Exited: {totals.exited}</span>
              </div>
            )}
          </>
        )}
      </SectionCard>
    </div>
  );
}
