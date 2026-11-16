/**
 * Reports > Finance > ATM List (KUN "06_ATM-List") — the incentive payout
 * statement for a payroll run: code, account, name, amount and IFSC for
 * every employee with a non-zero incentive.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { MonthlyRunPeriod, Alert, Button, DataTable, KPICard, KPIGrid, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { exportMatch } from '@/lib/reportXlsx';
import { downloadUrl } from '@/lib/downloadUrl';
import { inr } from '@/lib/payrollSummaryTypes';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';

interface Run { id: number; year: number; month: number; status: string }

interface AtmRow {
  id: number;
  employeeCode: string;
  employeeName: string;
  accountNumber: string | null;
  ifscCode: string | null;
  bankName: string | null;
  amount: number;
  missingBank: boolean;
}

export default function AtmListPage() {
  const toast = useToast();
  const [runs, setRuns] = useState<Run[]>([]);
  const arrangeExport = useReportExportOrder();
  const [runId, setRunId] = useState<number | ''>('');
  const [rows, setRows] = useState<AtmRow[]>([]);
  const [total, setTotal] = useState(0);
  const [missing, setMissing] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch('/api/payroll/runs')
      .then(async (r) => {
        if (!r.ok) throw new Error('Failed to load runs');
        return r.json();
      })
      .then((j) => setRuns((j.data ?? j).filter((r: Run) => ['CALCULATED', 'APPROVED', 'LOCKED', 'POSTED'].includes(r.status))))
      .catch(() => toast.error('Failed to load payroll runs'));
  }, [toast]);

  const load = useCallback(async (id: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/payroll/atm-list?runId=${id}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load ATM list');
      setRows(j.rows ?? []);
      setTotal(j.total ?? 0);
      setMissing(j.missingBankCount ?? 0);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (runId) void load(Number(runId));
  }, [runId, load]);

  // Bank from the row; org dimensions from the employee directory (rows carry only a code).
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<AtmRow>[]>(() => {
    const org = (r: AtmRow) => directory.byCode.get(r.employeeCode);
    return [
      { key: 'bank', label: 'Banks', get: (r) => r.bankName },
      ...(directory.byCode.size > 0
        ? ([
            { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
            { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
            { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
          ] as FilterDef<AtmRow>[])
        : []),
      {
        key: 'bankDetails',
        label: 'Bank Details',
        options: [
          { value: 'missing', label: 'Missing bank details', test: (r) => r.missingBank },
          { value: 'complete', label: 'Complete', test: (r) => !r.missingBank },
        ],
      },
    ];
  }, [directory]);
  const tableFilters = useTableFilters(rows, filterDefs);

  const columns = useMemo<Column<AtmRow>[]>(() => [
    { key: 'employeeCode', label: EMP_ID_LABEL, render: (r) => <span className="font-mono text-xs">{r.employeeCode}</span>, sortable: true },
    { key: 'accountNumber', label: 'Account No.', render: (r) => <span className="font-mono text-xs">{r.accountNumber ?? '—'}</span> },
    { key: 'employeeName', label: 'Employee Name' },
    { key: 'bankName', label: 'Bank', render: (r) => r.bankName ?? '—' },
    { key: 'amount', label: 'Amount', numeric: true, numericValue: (r) => r.amount, render: (r) => inr(r.amount) },
    { key: 'ifscCode', label: 'IFSC', render: (r) => <span className="font-mono text-xs">{r.ifscCode ?? '—'}</span> },
    { key: 'flag', label: '', render: (r) => (r.missingBank ? <span className="text-xs font-semibold" style={{ color: 'var(--color-danger-text)' }}>Missing bank details</span> : null) },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Finance"
        title="ATM List"
        description="Incentive payout statement for a payroll run — employee code, account, name, incentive amount and IFSC."
        actions={
          <>
            <div className="w-56">
              <SearchableSelect
                options={runs.map((r) => ({ value: r.id, label: `${r.year}-${String(r.month).padStart(2, '0')} (${r.status})` }))}
                value={runId}
                onChange={(v) => setRunId(v === '' ? '' : Number(v))}
                placeholder="Select a run…"
              />
            </div>
            <MonthlyRunPeriod run={runs.find((r) => r.id === Number(runId))} />
            {runId && (() => {
              const exportHref = arrangeExport.url(`/api/reports/payroll/atm-list?runId=${runId}&format=csv`);
              return (
                <>
                  <PreviewButton source={xlsxPreviewSource(exportHref, { title: 'ATM List', fileName: `atm-list-${runId}.xlsx` , filters: tableFilters.active, match: exportMatch(rows, tableFilters.filtered) })} title="ATM List" fileName={`atm-list-${runId}.xlsx`} />
                  <ExportExcelButton source={exportHref} title={'ATM List'} fileName={`atm-list-${runId}.xlsx`} variant="primary" size="sm" filters={tableFilters.active} match={exportMatch(rows, tableFilters.filtered)} />
                  <Button variant="secondary" size="sm" onClick={() => downloadUrl(exportHref)}>CSV</Button>
                </>
              );
            })()}
          </>
        }
      />

      {missing > 0 && (
        <Alert tone="warning">{missing} employee(s) with incentive have no bank account on file — they cannot be paid through the bank file.</Alert>
      )}

      {runId && (
        <>
          <KPIGrid columns={2}>
            <KPICard label="Payout Entries" value={rows.length} tone="info" />
            <KPICard label="Total Incentive" value={inr(total)} tone="accent" />
          </KPIGrid>

          <SectionCard title="Incentive Payout List">
            {loading ? (
              <div className="flex justify-center py-10"><Spinner /></div>
            ) : (
              <DataTable clientPaging zebra columns={columns} data={tableFilters.filtered} filters={tableFilters.controls} emptyMessage="No incentive amounts in this run — the ATM list covers OT, OT incentive and PMS incentive." />
            )}
          </SectionCard>
        </>
      )}
    </div>
  );
}
