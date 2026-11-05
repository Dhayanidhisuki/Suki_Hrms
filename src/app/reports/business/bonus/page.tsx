/**
 * Reports > Business > Bonus — accounting-year bonus register over the
 * BonusRecord rows the bonus batch calculation produced
 * (GET /api/bonus/records?acYear=, payroll.bonus.view).
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Button, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, StatusBadge, statusTone, useToast, type Column } from '@/components/ui';
import { csvTableBlob, exportCsv, downloadUrl } from '@/lib/downloadUrl';
import Icon from '@/components/layout/NavIcons';
import { inr } from '@/lib/payrollSummaryTypes';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';

interface BonusRow {
  id: number;
  employee: { oldEmployeeCode: string | null; firstName: string; lastName: string };
  acYear: number;
  currentGross: number;
  currentBasic: number;
  bonusAmount: number;
  eligibilityStatus: string;
  eligibilityReason: string | null;
  calculationType: string;
  status: string;
}

const CURRENT_YEAR = new Date().getUTCFullYear();

export default function BonusReportPage() {
  const toast = useToast();
  const [acYear, setAcYear] = useState(CURRENT_YEAR);
  const [rows, setRows] = useState<BonusRow[]>([]);
  const [loading, setLoading] = useState(false);

  const yearOptions = useMemo(
    () => Array.from({ length: 5 }, (_, i) => ({ label: `${CURRENT_YEAR - i}`, value: CURRENT_YEAR - i })),
    []
  );

  const load = useCallback(async (year: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/bonus/records?acYear=${year}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load bonus records');
      setRows(j.data ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load bonus records');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // Defer the load out of the effect's synchronous pass
    // (react-hooks/set-state-in-effect).
    queueMicrotask(() => void load(acYear));
  }, [acYear, load]);

  // Rows carry only the employee code, so org dimensions come from the directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<BonusRow>[]>(() => {
    const org = (r: BonusRow) => directory.byCode.get(r.employee.oldEmployeeCode ?? '');
    return [
      ...(directory.byCode.size > 0
        ? ([
            { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
            { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
          ] as FilterDef<BonusRow>[])
        : []),
      { key: 'eligibility', label: 'Eligibility', get: (r) => r.eligibilityStatus, format: (v) => v.replace(/_/g, ' ') },
      { key: 'status', label: 'Statuses', get: (r) => r.status },
    ];
  }, [directory]);
  const tableFilters = useTableFilters(rows, filterDefs);
  const shownRows = tableFilters.filtered;

  const columns: Column<BonusRow>[] = useMemo(() => [
    { key: 'code', label: EMP_ID_LABEL, render: (r) => <span className="font-mono text-xs">{empId(r.employee) || '—'}</span> },
    { key: 'employee', label: 'Employee', render: (r) => `${r.employee.firstName} ${r.employee.lastName}`.trim() },
    { key: 'gross', label: 'Gross', numeric: true, numericValue: (r) => r.currentGross, render: (r) => inr(r.currentGross) },
    { key: 'basic', label: 'Basic', numeric: true, numericValue: (r) => r.currentBasic, render: (r) => inr(r.currentBasic) },
    { key: 'bonusAmount', label: 'Bonus', numeric: true, numericValue: (r) => r.bonusAmount, render: (r) => inr(r.bonusAmount) },
    { key: 'eligibilityStatus', label: 'Eligibility', render: (r) => r.eligibilityStatus.replace(/_/g, ' '), warn: (r) => r.eligibilityStatus !== 'ELIGIBLE' },
    { key: 'calculationType', label: 'Basis', render: (r) => r.calculationType.replace(/_/g, ' ') },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status.toLowerCase())}>{r.status}</StatusBadge> },
  ], []);

  const total = useMemo(() => shownRows.reduce((s, r) => s + (r.eligibilityStatus === 'ELIGIBLE' ? r.bonusAmount : 0), 0), [shownRows]);

  const exportHeaders = [EMP_ID_LABEL, 'Employee', 'Gross', 'Basic', 'Bonus', 'Eligibility', 'Basis', 'Status'];
  const exportRows = () => shownRows.map((r) => [empId(r.employee), `${r.employee.firstName} ${r.employee.lastName}`.trim(), r.currentGross, r.currentBasic, r.bonusAmount, r.eligibilityStatus, r.calculationType, r.status]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Business"
        title="Bonus Report"
        description="Accounting-year bonus register — eligibility, basis and amount per employee."
      />

      <SectionCard title="Accounting Year" actions={
          <div className="flex gap-2">
            <PreviewButton source={`/api/bonus/records?acYear=${acYear}&format=csv`} title={`Earned Basic Sheet — AY ${acYear}`} fileName={`earned-basic-ay${acYear}.csv`} />
            <Button variant="secondary" size="sm" onClick={() => downloadUrl(`/api/bonus/records?acYear=${acYear}&format=csv`)} leftIcon={<Icon name="export" size={14} />}>
              Earned Basic Sheet (KUN)
            </Button>
            <PreviewButton source={async () => csvTableBlob(exportHeaders, exportRows())} disabled={!shownRows.length} title={`Bonus Report — AY ${acYear}`} fileName={`bonus_ay${acYear}.csv`} />
            <Button variant="primary" size="sm" onClick={() => exportCsv(`bonus_ay${acYear}`, exportHeaders, exportRows())}>
              Export CSV
            </Button>
          </div>
        }>
        <div className="w-48">
          <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Accounting Year</div>
          <SearchableSelect options={yearOptions} value={acYear} onChange={(v) => setAcYear(Number(v))} />
        </div>
      </SectionCard>

      <SectionCard title={`Bonus — AY ${acYear}`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <>
            <DataTable clientPaging zebra columns={columns} data={shownRows} filters={tableFilters.controls} emptyMessage="No bonus records for this accounting year — run the bonus batch under Payroll > Processing > Bonus." />
            {rows.length > 0 && (
              <div className="mt-3 flex justify-end gap-6 border-t pt-3 text-sm font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                <span>Eligible bonus total: {inr(total)}</span>
              </div>
            )}
          </>
        )}
      </SectionCard>
    </div>
  );
}
